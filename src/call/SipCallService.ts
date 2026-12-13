/**
 * The real CallService: SIP over WebSocket to Asterisk with JsSIP, audio with
 * react-native-webrtc. Replaces FakeCallService with no screen changes (CLAUDE.md
 * hard rule 3). Only this layer may import SIP or WebRTC packages.
 *
 * Built in steps, each tested on a phone before the next:
 *   C1a (this version)  registration only
 *   C1b                 outgoing calls, mute, speaker, audio routing
 *   C1c                 incoming calls, answer, decline with 603
 *
 * State rules come from transitions.ts, the same rules the fake uses.
 */
import * as JsSIP from 'jssip';
import type { RTCSessionEvent } from 'jssip/lib/UA';
import { registerGlobals } from 'react-native-webrtc';

import { createLogger } from '../lib/logger';
import type { CallService, SnapshotListener } from './CallService';
import type { SipConfig } from './sipConfig';
import { canTransitionRegistration } from './transitions';
import type { CallSnapshot, RegistrationState } from './types';

const log = createLogger('SipCallService');

const USER_AGENT = `SonjogCall (JsSIP ${JsSIP.version})`;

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

export class SipCallService implements CallService {
  private snapshot: CallSnapshot = INITIAL_SNAPSHOT;
  private readonly listeners = new Set<SnapshotListener>();
  /** The current user agent, or `null` when unregistered. Events from an older one are ignored. */
  private ua: JsSIP.UA | null = null;

  constructor(private readonly config: SipConfig) {
    installWebrtcGlobals();
    // CLAUDE.md hard rule 10: the SIP trace is the only evidence when a call fails.
    if (__DEV__) JsSIP.debug.enable('JsSIP:*');
    else JsSIP.debug.disable();
    log.debug('created', {
      server: config.server,
      uri: this.uri(),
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
    // A fresh user agent for every attempt, so nothing from a failed one carries over.
    this.stopUa();
    if (!this.setRegistration('registering')) return;

    let ua: JsSIP.UA;
    try {
      ua = new JsSIP.UA({
        sockets: [new JsSIP.WebSocketInterface(this.config.server)],
        uri: this.uri(),
        authorization_user: this.config.extension,
        password: this.config.password,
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
  };

  unregister = (): void => {
    if (this.snapshot.registrationState === 'unregistered') {
      this.ignored('unregister', 'already unregistered');
      return;
    }
    // Set the state first: events the old user agent fires while stopping are then ignored.
    this.setRegistration('unregistered');
    this.stopUa();
  };

  // ── CallService: calls (C1b and C1c) ──────────────────────────────────────

  dial = (number: string): void => this.ignored('dial', `calls arrive in step C1b (number ${number})`);
  answer = (): void => this.ignored('answer', 'incoming calls arrive in step C1c');
  decline = (): void => this.ignored('decline', 'incoming calls arrive in step C1c');
  hangUp = (): void => this.ignored('hangUp', 'calls arrive in step C1b');
  clearEndedCall = (): void => this.ignored('clearEndedCall', 'calls arrive in step C1b');
  setMuted = (muted: boolean): void => this.ignored('setMuted', `calls arrive in step C1b (${muted})`);
  setSpeaker = (speaker: boolean): void =>
    this.ignored('setSpeaker', `calls arrive in step C1b (${speaker})`);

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
      if (current()) log.debug('websocket connected');
    });

    ua.on('disconnected', (e) => {
      if (!current()) return;
      log.debug('websocket disconnected', { error: e.error, code: e.code, reason: e.reason });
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
      if (cause === JsSIP.C.causes.AUTHENTICATION_ERROR || cause === JsSIP.C.causes.REJECTED) {
        log.debug('stopping: the PBX rejected these credentials');
        this.stopUa();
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
      if (String(e.originator) === 'remote') {
        // Incoming calls are built in step C1c. Reject clearly rather than leave the caller ringing.
        log.debug('IGNORED incoming call: arrives in step C1c', {
          from: e.session.remote_identity.uri.user,
        });
        e.session.terminate({ status_code: 486, reason_phrase: 'Busy Here' });
      }
    });
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  private uri(): string {
    return `sip:${this.config.extension}@${this.config.domain}`;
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
