/**
 * The real CallService: SIP over WebSocket to Asterisk with JsSIP, audio with
 * react-native-webrtc. Replaces FakeCallService with no screen changes (CLAUDE.md
 * hard rule 3). Only this layer may import SIP or WebRTC packages.
 *
 * Built in steps, each tested on a phone before the next:
 *   C1a  registration
 *   C1b  outgoing calls, mute, speaker, audio routing
 *   C1c  incoming calls, answer, decline with 603   (this version)
 *
 * Incoming calls here reach a running, registered app only. Waking a closed app with a
 * push is step 5.
 *
 * State rules come from transitions.ts, the same rules the fake uses.
 */
import * as JsSIP from 'jssip';
import type {
  EndEvent,
  IncomingEvent,
  OutgoingEvent,
  RTCSession,
  RTCSessionEventMap,
} from 'jssip/lib/RTCSession';
import type { IncomingRequest } from 'jssip/lib/SIPMessage';
import type { RTCSessionEvent } from 'jssip/lib/UA';
import { AppState } from 'react-native';
import InCallManager from 'react-native-incall-manager';
import { registerGlobals } from 'react-native-webrtc';

import { createLogger } from '../lib/logger';
import { ensureMicrophonePermission } from '../lib/permissions';
import type { CallService, SnapshotListener } from './CallService';
import type { SipConfig } from './sipConfig';
import {
  canAnswer,
  canDecline,
  canDial,
  canReceiveIncoming,
  canSetMuted,
  canSetSpeaker,
  canTransitionCall,
  canTransitionRegistration,
  endReasonFromSip,
  hangUpReason,
  type SipCallEnd,
} from './transitions';
import type { ActiveCall, CallEndReason, CallSnapshot, EndedCall, RegistrationState } from './types';

const log = createLogger('SipCallService');

const USER_AGENT = `SonjogCall (JsSIP ${JsSIP.version})`;

/** JsSIP causes that mean the connection or the media path was lost, not that someone chose to end the call. */
const CONNECTION_LOST_CAUSES: ReadonlySet<string> = new Set([
  JsSIP.C.causes.CONNECTION_ERROR,
  JsSIP.C.causes.REQUEST_TIMEOUT,
  JsSIP.C.causes.RTP_TIMEOUT,
]);

/**
 * How long a connected call may stay without an audio path while it tries to get one
 * back. The CloudPBX's RTPEngine ends a silent call after about 16 s anyway.
 */
const MEDIA_RECOVERY_TIMEOUT_MS = 20_000;

/** ICE "disconnected" often recovers by itself within a moment; restart only if it has not. */
const ICE_DISCONNECTED_GRACE_MS = 2_000;

/** A re-INVITE with no answer by then is treated as lost, so the next chance may send another. */
const ICE_RESTART_ANSWER_WAIT_MS = 8_000;

/** The parts of a react-native-webrtc peer connection used here. JsSIP types it loosely. */
interface PeerConnectionLike {
  readonly iceConnectionState: string;
  addEventListener(type: 'iceconnectionstatechange', listener: () => void): void;
}

const INITIAL_SNAPSHOT: CallSnapshot = {
  registrationState: 'unregistered',
  callState: 'idle',
  call: null,
  isMuted: false,
  isSpeaker: false,
};

/**
 * JsSIP expects the browser's WebRTC globals (RTCPeerConnection, navigator.mediaDevices).
 * react-native-webrtc provides them; this installs them once, before any UA exists.
 */
let webrtcGlobalsInstalled = false;
function installWebrtcGlobals(): void {
  if (webrtcGlobalsInstalled) return;
  registerGlobals();
  webrtcGlobalsInstalled = true;
}

/**
 * Speaker on, or automatic routing: Bluetooth headset, then wired headset, then earpiece.
 *
 * Speaker off must not be `false`: react-native-incall-manager turns `false` into
 * "force the earpiece", which overrides a connected Bluetooth headset. Its JS maps any
 * non-boolean to 0, "follow the default route". Its types allow only boolean, hence the cast.
 */
function routeCallAudio(speaker: boolean): void {
  const automatic = null as unknown as boolean;
  InCallManager.setForceSpeakerphoneOn(speaker ? true : automatic);
}

/** Same SIP account on the same server: only STUN/TURN may differ, which needs no re-REGISTER. */
function sameAccount(a: SipConfig, b: SipConfig): boolean {
  return a.server === b.server && a.domain === b.domain && a.extension === b.extension && a.password === b.password;
}

export class SipCallService implements CallService {
  private snapshot: CallSnapshot = INITIAL_SNAPSHOT;
  private readonly listeners = new Set<SnapshotListener>();
  /** The current user agent, or `null` when unregistered. Events from an older one are ignored. */
  private ua: JsSIP.UA | null = null;
  /** The JsSIP session of the current call, or `null` when there is none (or it is still being set up). */
  private session: RTCSession | null = null;
  private callCounter = 0;
  /**
   * FCM token for push wake-up (RFC 8599). Sent as `pn-*` parameters inside the
   * REGISTER Contact URI, where the CloudPBX's Kamailio reads it to wake a closed app.
   */
  private pushToken: string | null = null;
  /**
   * A call the user already answered on the lock screen, waiting for its INVITE.
   * Set by the system-call bridge; the matching INVITE is answered without ringing.
   */
  private systemAnswer: { serverCallId: string; callerId: string; expiresAt: number } | null = null;
  /** A pushed call ringing in the system UI right now, not yet answered. Set by the bridge. */
  private systemRinging: { serverCallId: string; callerId: string } | null = null;
  /**
   * A connected call whose audio path broke, usually because the phone changed network
   * (Wi-Fi ↔ mobile data) and so its IP address. See beginMediaRecovery().
   */
  private mediaRecovery: {
    readonly callId: string;
    readonly timer: ReturnType<typeof setTimeout>;
    /** A re-INVITE is out and its answer not yet in. */
    restarting: boolean;
  } | null = null;
  /** SIP Call-ID of the INVITE for the current incoming call, to match it with its push. */
  private incomingCallId: string | null = null;
  /** The SIP account and servers, or `null` until the session (or `.env.local` in debug) provides them. */
  private config: SipConfig | null;
  /**
   * Registration was asked for (by a screen, or by a lock-screen answer). Kept while
   * there are no credentials, so registering starts the moment they arrive: on a
   * push-woken cold start the stored session may still be loading when Answer is tapped.
   */
  private wantRegistered = false;
  /** New credentials arrived during a call; the user agent is replaced once it ends. */
  private restartAfterCall = false;
  /**
   * Awaited just before a call's media starts (dial, answer), so the call layer can
   * refresh nearly expired TURN credentials first. Must not reject; should be quick.
   */
  private beforeCall: (() => Promise<void>) | null = null;
  /**
   * Asked before an incoming call is answered, wherever Answer was tapped (in the app or
   * in the system UI). False refuses the call. Used for the Bangladesh-only rule.
   */
  private answerGate: (() => Promise<boolean>) | null = null;
  /** Told when the PBX rejects the SIP credentials, so the call layer can check for new ones. */
  private onCredentialsRejected: (() => void) | null = null;
  /** Random user and host for our Contact URI, kept for the life of the service. */
  private readonly contactUser = JsSIP.Utils.createRandomToken(8);
  private readonly contactHost = `${JsSIP.Utils.createRandomToken(12)}.invalid`;

  constructor(config: SipConfig | null = null) {
    this.config = config;
    installWebrtcGlobals();
    // CLAUDE.md hard rule 10: the SIP trace is the only evidence when a call fails.
    if (__DEV__) JsSIP.debug.enable('JsSIP:*');
    else JsSIP.debug.disable();
    log.debug('created', {
      server: config?.server ?? null,
      uri: config !== null ? this.uri(config) : null,
      userAgent: USER_AGENT,
      // Never log the password.
    });
  }

  // ── CallService: state ────────────────────────────────────────────────────

  getSnapshot = (): CallSnapshot => this.snapshot;

  subscribe = (listener: SnapshotListener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  // ── CallService: registration ─────────────────────────────────────────────

  register = (): void => {
    const from = this.snapshot.registrationState;
    if (from === 'registered' || from === 'registering' || from === 'retrying') {
      this.ignored('register', `already ${from}`);
      return;
    }
    this.wantRegistered = true;
    if (this.config === null) {
      log.debug('register: waiting for SIP credentials');
      return;
    }
    // A fresh user agent for every attempt, so nothing from a failed one carries over.
    this.stopUa();
    if (!this.setRegistration('registering')) return;
    this.startUa();
  };

  /**
   * Sets the push token sent with REGISTER. Not part of CallService: only the call
   * layer's wiring (src/call/index.ts) calls it, never a screen.
   *
   * A new token needs a new REGISTER. When the line is free the user agent is replaced
   * at once; during a call the token waits for the next registration, because
   * replacing the user agent would end the call.
   */
  setPushToken = (token: string | null): void => {
    if (token === this.pushToken) return;
    this.pushToken = token;
    const state = this.snapshot.registrationState;
    if (this.ua === null || state === 'unregistered' || state === 'failed') {
      log.debug('push token stored; sent with the next REGISTER', { hasToken: token !== null });
      return;
    }
    if (hangUpReason(this.snapshot) !== null) {
      log.debug('push token changed during a call; sent with the next REGISTER');
      return;
    }
    log.debug('push token changed: re-registering', { hasToken: token !== null });
    this.stopUa();
    this.startUa();
  };

  /**
   * Sets the SIP account and servers: from the signed-in session, or from `.env.local` in
   * a debug build. `null` means signed out. Not part of CallService: only the call
   * layer's wiring (src/call/index.ts) calls it, never a screen.
   *
   * - Same account, new STUN/TURN: kept for the next call; no re-REGISTER needed.
   * - First credentials: registers if registration was already asked for.
   * - Another account: re-registers now, or after the current call ends.
   * - `null`: ends any call and unregisters (sign-out ends the call first, CLAUDE.md).
   */
  setConfig = (config: SipConfig | null): void => {
    const previous = this.config;
    if (config === null) {
      if (previous === null) return;
      log.debug('SIP credentials removed');
      this.config = null;
      this.restartAfterCall = false;
      // Signing in again should register again without a screen having to ask.
      const wanted = this.wantRegistered;
      if (this.snapshot.registrationState !== 'unregistered') this.unregister();
      else this.stopUa();
      this.wantRegistered = wanted;
      return;
    }

    this.config = config;
    if (previous !== null && sameAccount(previous, config)) {
      log.debug('SIP settings updated, same account', { iceServers: config.iceServers.length });
      return;
    }
    log.debug('SIP credentials set', { server: config.server, uri: this.uri(config) });
    if (this.snapshot.registrationState === 'unregistered') {
      if (this.wantRegistered) this.register();
      return;
    }
    if (hangUpReason(this.snapshot) !== null) {
      // Replacing the user agent now would end the call.
      log.debug('new credentials during a call; re-registering after it ends');
      this.restartAfterCall = true;
      return;
    }
    this.restartUa();
  };

  /** Sets the gate asked before answering (see `answerGate`). Only src/call/index.ts calls it. */
  setAnswerGate = (gate: (() => Promise<boolean>) | null): void => {
    this.answerGate = gate;
  };

  /** Sets the hook run before each call (see `beforeCall`). Only src/call/index.ts calls it. */
  setBeforeCall = (hook: (() => Promise<void>) | null): void => {
    this.beforeCall = hook;
  };

  /** Sets the listener for rejected credentials. Only src/call/index.ts calls it. */
  setOnCredentialsRejected = (listener: (() => void) | null): void => {
    this.onCredentialsRejected = listener;
  };

  /**
   * The user answered a pushed call in the system UI. Registers if needed, so the PBX
   * releases the held INVITE, and answers that INVITE as soon as it arrives.
   * Not part of CallService: only the system-call bridge calls it, never a screen.
   */
  expectSystemAnswer = (serverCallId: string, callerId: string, waitMs: number): void => {
    this.systemRinging = null;
    // Its INVITE may already be here, ringing only in the system UI: answer it now.
    const s = this.snapshot;
    if (s.callState === 'ringing' && s.call.ringsInSystemUi === true && this.session !== null) {
      const call: ActiveCall = { ...s.call, answeredInSystemUi: true };
      this.commit({ ...this.flags(), callState: 'ringing', call }, { answered: true, inviteAlreadyHere: true });
      void this.answerCall(this.session, call.id);
      return;
    }
    this.systemAnswer = { serverCallId, callerId, expiresAt: Date.now() + waitMs };
    log.debug('answered in system UI; waiting for the INVITE', { serverCallId, callerId });
    const state = this.snapshot.registrationState;
    if (state === 'unregistered' || state === 'failed') {
      this.wantRegistered = true;
      if (this.config === null) {
        log.debug('waiting for SIP credentials before registering');
        return;
      }
      if (state === 'failed') this.stopUa();
      this.setRegistration('registering');
      this.startUa();
    }
  };

  /**
   * Tells the service which pushed call is ringing in the system UI (or `null` when none),
   * so its INVITE, if the app is opened meanwhile, does not open a second ringing screen.
   * Not part of CallService: only the system-call bridge calls it.
   */
  setSystemRinging = (info: { serverCallId: string; callerId: string } | null): void => {
    this.systemRinging = info;
  };

  /**
   * True when a push is for the incoming call already ringing in the app's own screen.
   * The CloudPBX pushes even when the app is registered, so with the app running the
   * INVITE often arrives first and its push a moment later.
   * Not part of CallService: only the system-call bridge calls it.
   */
  isRingingInApp = (serverCallId: string, callerId: string): boolean => {
    const s = this.snapshot;
    if (s.callState !== 'ringing' || s.call.direction !== 'incoming') return false;
    if (s.call.ringsInSystemUi === true || s.call.answeredInSystemUi === true) return false;
    return this.incomingCallId === serverCallId || s.call.number === callerId;
  };

  /**
   * Hands the ringing incoming call to the system UI, which rings it from then on: the
   * app's incoming-call screen closes, and Answer or Decline in the system UI act on it.
   * Used when the app is off screen. Not part of CallService: only the bridge calls it.
   */
  moveRingingToSystemUi = (): void => {
    const s = this.snapshot;
    if (s.callState !== 'ringing' || s.call.ringsInSystemUi === true) return;
    const call: ActiveCall = { ...s.call, ringsInSystemUi: true };
    this.commit({ ...this.flags(), callState: 'ringing', call }, { movedToSystemUi: true });
  };

  /** Forgets a system answer whose INVITE never came, or whose call ended in the system UI. */
  cancelSystemAnswer = (): void => {
    if (this.systemAnswer === null) return;
    log.debug('system answer cancelled', { serverCallId: this.systemAnswer.serverCallId });
    this.systemAnswer = null;
  };

  /**
   * Returns true, and forgets the pending answer, when this INVITE is the call the user
   * answered in the system UI. Matches on Call-ID; the caller's number is the fallback,
   * logged, in case the PBX changes the Call-ID between the push and the INVITE.
   */
  private takeSystemAnswer(inviteCallId: string | undefined, number: string): boolean {
    const pending = this.systemAnswer;
    if (pending === null) return false;
    if (Date.now() > pending.expiresAt) {
      log.debug('system answer expired before the INVITE arrived');
      this.systemAnswer = null;
      return false;
    }
    const sameCallId = inviteCallId === pending.serverCallId;
    const sameCaller = number === pending.callerId;
    log.debug('INVITE vs answered push', {
      inviteCallId,
      pushCallId: pending.serverCallId,
      sameCallId,
      inviteFrom: number,
      pushCaller: pending.callerId,
    });
    if (!sameCallId && !sameCaller) return false;
    if (!sameCallId) log.debug('matched by caller number, not Call-ID');
    this.systemAnswer = null;
    return true;
  }

  /** Creates and starts a user agent for the current state. Fails into `failed`. */
  private startUa(): void {
    const config = this.config;
    if (config === null) {
      // Callers check first; reaching this is a bug, so say so instead of failing silently.
      log.debug('startUa without SIP credentials; not starting');
      return;
    }
    let ua: JsSIP.UA;
    try {
      ua = new JsSIP.UA({
        sockets: [new JsSIP.WebSocketInterface(config.server)],
        uri: this.uri(config),
        contact_uri: this.contactUri(),
        authorization_user: config.extension,
        password: config.password,
        register: true,
        // Asterisk's test endpoints do not use session timers; the browser test ran without them.
        session_timers: false,
        user_agent: USER_AGENT,
      });
    } catch (error) {
      // Thrown for a malformed configuration, e.g. an invalid URI.
      this.setRegistration('failed', { cause: String(error) });
      return;
    }
    this.ua = ua;
    this.attachUaHandlers(ua);
    ua.start();
  }

  unregister = (): void => {
    this.wantRegistered = false;
    if (this.snapshot.registrationState === 'unregistered') {
      this.ignored('unregister', 'already unregistered');
      return;
    }
    // Explicit sign-out ends the active call first, then unregisters (CLAUDE.md, call behaviour).
    // A lost connection does not end a call; only this deliberate action does.
    if (hangUpReason(this.snapshot) !== null) this.hangUp();
    // Set the state first: events the old user agent fires while stopping are then ignored.
    this.setRegistration('unregistered');
    this.stopUa();
  };

  // ── CallService: calls ────────────────────────────────────────────────────

  dial = (rawNumber: string): void => {
    // Number normalisation is an open question to Sonjog (CLAUDE.md); the number is used as typed.
    const number = rawNumber.trim();
    if (number === '') {
      this.ignored('dial', 'empty number');
      return;
    }
    const ua = this.ua;
    if (!canDial(this.snapshot) || ua === null) {
      this.ignored('dial', 'not registered, or a call is in progress');
      return;
    }
    this.clearEndedIfPresent();
    const call = this.newCall(number, 'outgoing');
    this.commit({ ...this.flags(), callState: 'calling', call }, { number });
    this.startCallAudio();
    void this.placeCall(ua, call.id, number);
  };

  answer = (): void => {
    const s = this.snapshot;
    const session = this.session;
    if (!canAnswer(s) || session === null || s.call === null) {
      this.ignored('answer', 'no ringing incoming call');
      return;
    }
    void this.answerCall(session, s.call.id);
  };

  decline = (): void => {
    if (!canDecline(this.snapshot)) {
      this.ignored('decline', 'no ringing incoming call');
      return;
    }
    // hangUp() on a ringing incoming call ends it as `declined` and answers 603.
    this.hangUp();
  };

  hangUp = (): void => {
    const reason = hangUpReason(this.snapshot);
    if (reason === null) {
      this.ignored('hangUp', 'no call in progress');
      return;
    }
    const session = this.session;
    this.endCall(reason, { by: 'local user' });
    if (session !== null && !session.isEnded()) {
      // A rejected incoming call must say "declined" (603). JsSIP's default would be 480,
      // which means "asleep" and would start a wake-up (tools/local-pbx/README.md).
      session.terminate(reason === 'declined' ? { status_code: 603, reason_phrase: 'Decline' } : undefined);
    }
  };

  clearEndedCall = (): void => {
    if (this.snapshot.callState !== 'ended') {
      this.ignored('clearEndedCall', 'no ended call');
      return;
    }
    this.commit({ ...this.flags(), callState: 'idle', call: null });
  };

  setMuted = (muted: boolean): void => {
    if (!canSetMuted(this.snapshot) || this.session === null) {
      this.ignored('setMuted', 'call not connected');
      return;
    }
    if (this.snapshot.isMuted === muted) return;
    if (muted) this.session.mute({ audio: true });
    else this.session.unmute({ audio: true });
    this.snapshot = { ...this.snapshot, isMuted: muted };
    log.debug(`muted → ${muted}`);
    this.emit();
  };

  setSpeaker = (speaker: boolean): void => {
    if (!canSetSpeaker(this.snapshot)) {
      this.ignored('setSpeaker', 'no call in progress');
      return;
    }
    if (this.snapshot.isSpeaker === speaker) return;
    routeCallAudio(speaker);
    this.snapshot = { ...this.snapshot, isSpeaker: speaker };
    log.debug(`speaker → ${speaker}`);
    this.emit();
  };

  // ── Outgoing call ─────────────────────────────────────────────────────────

  private async placeCall(ua: JsSIP.UA, callId: string, number: string): Promise<void> {
    const microphoneAllowed = await this.ensureMicrophone();
    // The user may have hung up while the permission dialog was open.
    if (!this.isCurrentCall(callId)) return;
    if (!microphoneAllowed) {
      this.endCall('failed', { cause: 'microphone permission denied' });
      return;
    }
    await this.runBeforeCall();
    if (!this.isCurrentCall(callId)) return;

    const config = this.config;
    if (config === null) {
      this.endCall('failed', { cause: 'no SIP credentials' });
      return;
    }
    const target = `sip:${number}@${config.domain}`;
    log.debug('INVITE', { target, iceServers: config.iceServers.length });
    try {
      this.session = ua.call(target, {
        mediaConstraints: { audio: true, video: false },
        pcConfig: { iceServers: config.iceServers as RTCIceServer[] },
        eventHandlers: this.sessionHandlers(callId),
      });
    } catch (error) {
      this.endCall('failed', { cause: String(error) });
    }
  }

  // ── Incoming call ─────────────────────────────────────────────────────────

  private onIncomingSession(session: RTCSession, request: IncomingRequest): void {
    const number = session.remote_identity.uri.user ?? '';
    // No call waiting in the first release (CLAUDE.md): a second call gets "busy".
    if (!canReceiveIncoming(this.snapshot)) {
      log.debug('incoming call while busy: answering 486', { from: number });
      session.terminate({ status_code: 486, reason_phrase: 'Busy Here' });
      return;
    }
    this.clearEndedIfPresent();
    const inviteCallId = request.call_id;
    this.incomingCallId = inviteCallId ?? null;
    const answered = this.takeSystemAnswer(inviteCallId, number);
    const ringing = this.systemRinging;
    const pushed =
      !answered && ringing !== null && (inviteCallId === ringing.serverCallId || number === ringing.callerId);
    // One ringing screen per call: the app's own when the app is on screen, otherwise
    // the system UI. With the app on screen, the bridge dismisses the system UI.
    const appOnScreen = AppState.currentState === 'active';
    const ringsInSystemUi = pushed && !appOnScreen;
    if (pushed) {
      log.debug('INVITE for a call ringing in the system UI', {
        inviteCallId,
        pushCallId: ringing?.serverCallId,
        sameCallId: inviteCallId === ringing?.serverCallId,
        appOnScreen,
      });
    }
    const base = this.newCall(number, 'incoming');
    const call: ActiveCall = answered
      ? { ...base, answeredInSystemUi: true }
      : ringsInSystemUi
        ? { ...base, ringsInSystemUi: true }
        : base;
    this.session = session;
    const handlers = this.sessionHandlers(call.id);
    for (const [event, handler] of Object.entries(handlers)) {
      session.on(event as keyof RTCSessionEventMap, handler as never);
    }
    // Normally the dial pad sees this and opens the incoming-call screen, which rings.
    // Already answered on the lock screen: no ringing, answer at once.
    this.commit({ ...this.flags(), callState: 'ringing', call }, { number, direction: 'incoming', answered, ringsInSystemUi });
    if (answered) void this.answerCall(session, call.id);
  }

  private async answerCall(session: RTCSession, callId: string): Promise<void> {
    const microphoneAllowed = await this.ensureMicrophone();
    // The caller may have given up while the permission dialog was open.
    if (!this.isCurrentCall(callId)) return;
    if (!microphoneAllowed) {
      this.endCall('failed', { cause: 'microphone permission denied' });
      if (!session.isEnded()) session.terminate({ status_code: 500, reason_phrase: 'Microphone Unavailable' });
      return;
    }
    const answerAllowed = await this.runAnswerGate();
    // The caller may have given up while the location was checked.
    if (!this.isCurrentCall(callId)) return;
    if (!answerAllowed) {
      this.endCall('failed', { cause: 'answer refused by the location check' });
      if (!session.isEnded()) session.terminate({ status_code: 480, reason_phrase: 'Location Required' });
      return;
    }
    await this.runBeforeCall();
    // The caller may have given up while new TURN credentials were fetched.
    if (!this.isCurrentCall(callId)) return;
    this.startCallAudio();
    try {
      session.answer({
        mediaConstraints: { audio: true, video: false },
        pcConfig: { iceServers: (this.config?.iceServers ?? []) as RTCIceServer[] },
      });
    } catch (error) {
      this.endCall('failed', { cause: String(error) });
      if (!session.isEnded()) session.terminate();
    }
  }

  /** Session events for one call. Events after that call has ended are ignored. */
  private sessionHandlers(callId: string): Partial<RTCSessionEventMap> {
    const current = (): boolean => this.isCurrentCall(callId);
    return {
      progress: (e: IncomingEvent | OutgoingEvent) => {
        if (!current()) return;
        // Outgoing: the 180/183 we received. Incoming: JsSIP's own 180, with `response` null.
        const response = (e as { response?: { status_code?: number } | null }).response;
        const code = response?.status_code;
        log.debug('progress', { code });
        if (this.snapshot.callState === 'calling') {
          this.commit({ ...this.flags(), callState: 'ringing', call: this.activeCall() });
          // Asterisk sends 180 without audio, so the ringing tone is played here.
          InCallManager.startRingback('_DTMF_');
        }
      },
      accepted: () => {
        if (!current()) return;
        InCallManager.stopRingback();
        const call = this.activeCall();
        this.commit({ ...this.flags(), callState: 'connected', call: { ...call, connectedAt: Date.now() } });
      },
      confirmed: () => {
        if (current()) log.debug('confirmed (ACK)');
      },
      peerconnection: (e) => {
        const pc = e.peerconnection as unknown as PeerConnectionLike;
        pc.addEventListener('iceconnectionstatechange', () => {
          if (!current()) return;
          const state = pc.iceConnectionState;
          log.debug(`ICE ${state}`);
          if (state === 'connected' || state === 'completed') {
            this.endMediaRecovery('audio path is up');
          } else if (state === 'disconnected') {
            // Often recovers by itself; if not, get a new path.
            setTimeout(() => {
              if (current() && pc.iceConnectionState === 'disconnected') {
                this.beginMediaRecovery(callId, 'ICE still disconnected');
              }
            }, ICE_DISCONNECTED_GRACE_MS);
          } else if (state === 'failed') {
            // A connected call tries to recover; one that never connected has nothing to recover.
            if (this.snapshot.callState === 'connected') this.beginMediaRecovery(callId, 'ICE failed');
            else this.endFromNetwork('ICE failed');
          }
        });
      },
      failed: (e) => this.onSessionEnd(callId, e, false),
      ended: (e) => this.onSessionEnd(callId, e, true),
    };
  }

  private onSessionEnd(callId: string, e: EndEvent, wasConnected: boolean): void {
    if (!this.isCurrentCall(callId)) return;
    const originator = String(e.originator) as SipCallEnd['originator'];
    const message = e.message as { status_code?: number; getHeader?: (name: string) => string } | null;
    const statusCode = originator === 'remote' ? (message?.status_code ?? null) : null;
    // e.g. "Q.850;cause=19;text=..." on the PBX's CANCEL when its ring timeout fires.
    const reasonHeader = originator === 'remote' ? (message?.getHeader?.('Reason') ?? '') : '';
    const q850 = /Q\.850;\s*cause=(\d+)/i.exec(reasonHeader);
    const end: SipCallEnd = {
      direction: this.snapshot.call?.direction ?? 'outgoing',
      originator,
      statusCode,
      q850Cause: q850 !== null ? Number(q850[1]) : null,
      wasConnected,
      connectionLost: CONNECTION_LOST_CAUSES.has(e.cause),
    };
    this.endCall(endReasonFromSip(end), { cause: e.cause, ...end });
  }

  // ── Audio path recovery (network change during a call) ─────────────────────

  /**
   * The audio path of a connected call broke. When the phone changes network its IP
   * address changes, and the old path cannot come back. Asks for a new one with an ICE
   * restart (a re-INVITE with fresh candidates) as soon as the WebSocket is up again,
   * and ends the call as `networkLost` if no path is back within
   * MEDIA_RECOVERY_TIMEOUT_MS.
   */
  private beginMediaRecovery(callId: string, why: string): void {
    if (this.snapshot.callState !== 'connected' || !this.isCurrentCall(callId)) return;
    if (this.mediaRecovery === null) {
      log.debug('audio path lost; recovering', { why });
      const timer = setTimeout(() => {
        if (this.mediaRecovery?.callId !== callId) return;
        this.mediaRecovery = null;
        this.endFromNetwork('audio path did not recover');
      }, MEDIA_RECOVERY_TIMEOUT_MS);
      this.mediaRecovery = { callId, timer, restarting: false };
    }
    this.tryIceRestart();
  }

  /** Sends the ICE-restart re-INVITE if a recovery is pending and the line can carry it. */
  private tryIceRestart(): void {
    const recovery = this.mediaRecovery;
    const session = this.session;
    if (recovery === null || session === null || recovery.restarting) return;
    if (this.ua?.isConnected() !== true) {
      log.debug('ICE restart waits for the WebSocket');
      return;
    }
    if (!session.isReadyToReOffer()) {
      log.debug('ICE restart: the session cannot re-offer yet');
      return;
    }
    recovery.restarting = true;
    log.debug('ICE restart: sending re-INVITE');
    const answerTimer = setTimeout(() => {
      if (this.mediaRecovery === recovery && recovery.restarting) {
        log.debug('ICE restart: no answer; may try again');
        recovery.restarting = false;
      }
    }, ICE_RESTART_ANSWER_WAIT_MS);
    const sent = session.renegotiate({ rtcOfferConstraints: { iceRestart: true } }, () => {
      clearTimeout(answerTimer);
      if (this.mediaRecovery === recovery) recovery.restarting = false;
      log.debug('ICE restart: answer received');
    });
    if (!sent) {
      clearTimeout(answerTimer);
      recovery.restarting = false;
      log.debug('ICE restart: JsSIP refused to renegotiate');
    }
  }

  private endMediaRecovery(why: string): void {
    const recovery = this.mediaRecovery;
    if (recovery === null) return;
    clearTimeout(recovery.timer);
    this.mediaRecovery = null;
    log.debug('audio path recovered', { why });
  }

  /** The media path or the connection failed: end the call from this side. */
  private endFromNetwork(cause: string): void {
    const s = this.snapshot;
    if (s.callState === 'idle' || s.callState === 'ended') return;
    const session = this.session;
    const end: SipCallEnd = {
      direction: s.call.direction,
      originator: 'system',
      statusCode: null,
      q850Cause: null,
      wasConnected: s.callState === 'connected',
      connectionLost: true,
    };
    this.endCall(endReasonFromSip(end), { cause });
    if (session !== null && !session.isEnded()) session.terminate();
  }

  private ensureMicrophone(): Promise<boolean> {
    // Normally already granted: the dial pad asks when it first opens.
    return ensureMicrophonePermission();
  }

  // ── Call audio ────────────────────────────────────────────────────────────

  /** Voice-call audio mode: Bluetooth or earpiece by default, screen off near the ear. */
  private startCallAudio(): void {
    InCallManager.start({ media: 'audio' });
    routeCallAudio(this.snapshot.isSpeaker);
  }

  private stopCallAudio(): void {
    InCallManager.stopRingback();
    InCallManager.stop();
  }

  // ── JsSIP events ──────────────────────────────────────────────────────────

  private attachUaHandlers(ua: JsSIP.UA): void {
    const current = (): boolean => this.ua === ua;

    ua.on('connecting', (e) => {
      if (!current()) return;
      log.debug('websocket connecting', { attempt: e.attempts });
      // A reconnect after a drop or a failure: JsSIP retries on its own and re-registers.
      if (e.attempts > 1) this.setRegistration('retrying', { attempt: e.attempts });
    });

    ua.on('connected', () => {
      if (!current()) return;
      log.debug('websocket connected');
      // Back after a drop during a call: now the ICE-restart re-INVITE can go out.
      this.tryIceRestart();
    });

    ua.on('disconnected', (e) => {
      if (!current()) return;
      log.debug('websocket disconnected', { error: e.error, code: e.code, reason: e.reason });
      // During a call this usually means the network changed, and the audio path with it.
      const s = this.snapshot;
      if (s.callState === 'connected') this.beginMediaRecovery(s.call.id, 'websocket lost');
      const state = this.snapshot.registrationState;
      if (state === 'registering') this.setRegistration('failed', { cause: 'websocket disconnected' });
      else if (state === 'registered') this.setRegistration('retrying', { cause: 'websocket disconnected' });
    });

    ua.on('registered', (e) => {
      if (!current()) return;
      // After a failure JsSIP may succeed on its own retry; `failed → registered` passes through `retrying`.
      if (this.snapshot.registrationState === 'failed') this.setRegistration('retrying');
      this.setRegistration('registered', { expires: e.expires });
    });

    ua.on('registrationFailed', (e) => {
      if (!current()) return;
      const cause = e.cause ?? 'unknown';
      const statusCode = e.response?.status_code;
      this.setRegistration('failed', { cause, statusCode });
      // Retrying with a rejected password only fills the PBX log with failures.
      // Connection problems are left to JsSIP's own reconnect.
      // JsSIP answers the first 401 challenge itself; AUTHENTICATION_ERROR means the
      // answer was rejected too (the "second 401" in CLAUDE.md's CloudPBX rules).
      if (cause === JsSIP.C.causes.AUTHENTICATION_ERROR || cause === JsSIP.C.causes.REJECTED) {
        log.debug('stopping: the PBX rejected these credentials');
        this.stopUa();
        // The call layer may fetch new credentials once; setConfig() then retries once.
        this.onCredentialsRejected?.();
      }
    });

    ua.on('unregistered', (e) => {
      if (!current()) return;
      // We still want the binding, so it was lost: usually the WebSocket closed.
      // JsSIP re-registers by itself when it reconnects (`register: true`).
      log.debug('binding lost', { cause: e.cause });
      if (this.snapshot.registrationState === 'registered') this.setRegistration('retrying');
    });

    ua.on('newRTCSession', (e: RTCSessionEvent) => {
      if (!current()) return;
      // `originator` is a declared enum with no runtime value, so compare its string.
      if (String(e.originator) === 'remote') this.onIncomingSession(e.session, e.request as IncomingRequest);
    });
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  private isCurrentCall(callId: string): boolean {
    const s = this.snapshot;
    return s.call !== null && s.call.id === callId && s.callState !== 'ended';
  }

  private activeCall(): ActiveCall {
    const s = this.snapshot;
    if (s.callState !== 'calling' && s.callState !== 'ringing' && s.callState !== 'connected') {
      throw new Error(`No active call in state ${s.callState}`);
    }
    return s.call;
  }

  private newCall(number: string, direction: ActiveCall['direction']): ActiveCall {
    this.callCounter += 1;
    return {
      id: `sip-${this.callCounter}`,
      number,
      direction,
      createdAt: Date.now(),
      connectedAt: null,
      endReason: null,
    };
  }

  private endCall(reason: CallEndReason, data?: Record<string, unknown>): void {
    const s = this.snapshot;
    if (s.callState === 'idle' || s.callState === 'ended') return;
    this.session = null;
    if (this.mediaRecovery !== null) {
      clearTimeout(this.mediaRecovery.timer);
      this.mediaRecovery = null;
    }
    this.stopCallAudio();
    const call: EndedCall = { ...s.call, endReason: reason, endedAt: Date.now() };
    // Mute and speaker belong to a call; they reset when it ends.
    this.commit(
      { registrationState: s.registrationState, isMuted: false, isSpeaker: false, callState: 'ended', call },
      { reason, ...data },
    );
    this.schedulePendingRestart();
  }

  /** A new call may start from `ended`; step through `idle` first so the move is legal. */
  private clearEndedIfPresent(): void {
    if (this.snapshot.callState === 'ended') this.clearEndedCall();
  }

  private flags(): Pick<CallSnapshot, 'registrationState' | 'isMuted' | 'isSpeaker'> {
    const { registrationState, isMuted, isSpeaker } = this.snapshot;
    return { registrationState, isMuted, isSpeaker };
  }

  /** Applies a call-state change if transitions.ts allows it, then logs and notifies. */
  private commit(next: CallSnapshot, data?: Record<string, unknown>): void {
    const from = this.snapshot.callState;
    if (from !== next.callState && !canTransitionCall(from, next.callState)) {
      log.debug(`REJECTED call ${from} → ${next.callState}`, data);
      return;
    }
    const callId = next.call?.id ?? this.snapshot.call?.id;
    this.snapshot = next;
    log.debug(`call ${from} → ${next.callState}`, { callId, ...data });
    this.emit();
  }

  private uri(config: SipConfig): string {
    return `sip:${config.extension}@${config.domain}`;
  }

  /**
   * Our Contact URI. With a push token it carries the RFC 8599 parameters inside the
   * URI, as the CloudPBX guide shows: `pn-provider=fcm;pn-prid=<token>`. `pn-param` is
   * left out: the guide says Kamailio ignores it.
   */
  private contactUri(): string {
    const base = `sip:${this.contactUser}@${this.contactHost};transport=ws`;
    if (this.pushToken === null) return base;
    return `${base};pn-provider=fcm;pn-prid=${this.pushToken}`;
  }

  /**
   * Replaces the user agent with one for the current credentials. From `registered`
   * the state goes to `retrying` first, so both success and failure are legal moves.
   */
  private restartUa(): void {
    const state = this.snapshot.registrationState;
    this.stopUa();
    if (state === 'failed' && !this.setRegistration('registering')) return;
    if (state === 'registered' && !this.setRegistration('retrying')) return;
    this.startUa();
  }

  /** Runs the before-call hook. A failing hook never stops the call. */
  /** True when there is no gate. A gate that throws refuses the call. */
  private async runAnswerGate(): Promise<boolean> {
    const gate = this.answerGate;
    if (gate === null) return true;
    try {
      return await gate();
    } catch (error) {
      log.debug('answer gate failed', { error: String(error) });
      return false;
    }
  }

  private async runBeforeCall(): Promise<void> {
    const hook = this.beforeCall;
    if (hook === null) return;
    try {
      await hook();
    } catch (error) {
      log.debug('before-call hook failed; calling anyway', { error: String(error) });
    }
  }

  /** Called after a call ends: applies credentials that arrived during it. */
  private schedulePendingRestart(): void {
    if (!this.restartAfterCall) return;
    // Give the BYE (or 603) time to leave on the old user agent first.
    setTimeout(() => {
      if (!this.restartAfterCall || hangUpReason(this.snapshot) !== null) return;
      this.restartAfterCall = false;
      log.debug('call over; re-registering with the new credentials');
      if (this.snapshot.registrationState !== 'unregistered') this.restartUa();
    }, 3_000);
  }

  /** Stops and forgets the current user agent. Its later events are ignored. */
  private stopUa(): void {
    const ua = this.ua;
    if (ua === null) return;
    this.ua = null;
    ua.removeAllListeners();
    ua.stop();
  }

  private setRegistration(to: RegistrationState, data?: Record<string, unknown>): boolean {
    const from = this.snapshot.registrationState;
    if (from === to) return true;
    if (!canTransitionRegistration(from, to)) {
      log.debug(`REJECTED registration ${from} → ${to}`, data);
      return false;
    }
    this.snapshot = { ...this.snapshot, registrationState: to };
    log.debug(`registration ${from} → ${to}`, data);
    this.emit();
    return true;
  }

  private ignored(action: string, why: string): void {
    log.debug(`IGNORED ${action}: ${why}`, {
      registrationState: this.snapshot.registrationState,
      callState: this.snapshot.callState,
    });
  }

  private emit(): void {
    this.listeners.forEach((listener) => listener());
  }
}
