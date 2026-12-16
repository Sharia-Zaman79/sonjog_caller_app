/**
 * Connects the system's call UI (expo-callkit-telecom) to SipCallService.
 *
 * When a push wakes a closed app, the library shows the incoming call on the lock
 * screen natively, before any JavaScript runs. This bridge handles what happens next:
 *
 *   Answer tapped  → register, wait for the INVITE the PBX is holding, answer it,
 *                    and tell the system once audio is up.
 *   Call ends      → in either place, end it in the other too.
 *   INVITE in the app while the push rings → one ringing screen only: the app's own
 *                    if the app is on screen (the system UI is dismissed), otherwise
 *                    the system UI, whose Answer or Decline acts on that INVITE
 *                    (Decline sends 603). Either may arrive first: the CloudPBX also
 *                    pushes when the app is registered.
 *
 * Started once from src/call/index.ts, outside React, because the answer event can
 * arrive on a cold start with no screen mounted (CLAUDE.md hard rule 8). The library
 * queues that event until this listener exists.
 *
 * Decline before the INVITE has reached the app goes to Sonjog's decline API instead
 * (modules/call-decline). With the app not running at all, that module's broadcast
 * receiver sends the same request natively.
 */
import {
  addCallAnsweredListener,
  addCallEndedListener,
  addCallSessionRemovedListener,
  addIncomingCallReportedListener,
  endCall,
  failIncomingCallConnected,
  fulfillIncomingCallConnected,
  getActiveCallSession,
  reportCallEnded,
} from 'expo-callkit-telecom';
import { AppState } from 'react-native';

import { declineCallViaBackend } from '../../modules/call-decline';
import { createLogger } from '../lib/logger';
import type { SipCallService } from './SipCallService';

const log = createLogger('SystemCallBridge');

/**
 * How long to wait for the INVITE after Answer. The CloudPBX holds a woken call for
 * 25 s (tsilo, CLAUDE.md "Ring timing"); a little more covers a slow registration.
 */
const INVITE_WAIT_MS = 30_000;

/** The system call the user answered, and the SIP call it became. */
interface Link {
  readonly systemId: string;
  readonly requestId: string;
  sipCallId: string | null;
  fulfilled: boolean;
  timer: ReturnType<typeof setTimeout> | null;
}

let started = false;

export function startSystemCallBridge(sip: SipCallService): void {
  if (started) return;
  started = true;
  let link: Link | null = null;
  /** The pushed call ringing in the system UI, not answered yet. */
  let ringingSystemId: string | null = null;
  let ringingInfo: { serverCallId: string; callerId: string } | null = null;

  const setRinging = (systemId: string | null, info: { serverCallId: string; callerId: string } | null): void => {
    ringingSystemId = systemId;
    ringingInfo = info;
    sip.setSystemRinging(info);
  };

  /**
   * One ringing screen per call. When the system UI rings for a call that is also
   * ringing in the app (its INVITE came first, or the app is on screen), keep the app's
   * own screen if the app is on screen, otherwise hand the call to the system UI.
   */
  const keepOneRingingScreen = (): void => {
    const id = ringingSystemId;
    const info = ringingInfo;
    if (id === null || info === null || !sip.isRingingInApp(info.serverCallId, info.callerId)) return;
    if (AppState.currentState === 'active') {
      log.debug('app on screen; dismissing the system UI for this call', { id });
      setRinging(null, null);
      // A reported end does not fire the ended listener below, so no 603 is sent.
      reportCallEnded(id, 'answeredElsewhere').catch((error: unknown) =>
        log.debug('could not dismiss system call', { error: String(error) }),
      );
    } else {
      log.debug('app off screen; the system UI rings this call', { id });
      sip.moveRingingToSystemUi();
    }
  };

  /** Reads the system's current call, so a call that rang before JS started is known too. */
  const refreshRinging = async (): Promise<void> => {
    const session = await getActiveCallSession();
    const event = session?.incomingCallEvent;
    if (session !== null && session.status === 'ringing' && event !== undefined) {
      if (ringingSystemId !== session.id) {
        log.debug('call ringing in system UI', { id: session.id, serverCallId: event.serverCallId });
      }
      setRinging(session.id, { serverCallId: event.serverCallId, callerId: event.caller.id });
      keepOneRingingScreen();
    } else if (ringingSystemId !== null) {
      setRinging(null, null);
    }
  };
  const refresh = (): void => {
    refreshRinging().catch((error: unknown) => log.debug('could not read system call', { error: String(error) }));
  };
  refresh();
  addIncomingCallReportedListener(refresh);
  addCallSessionRemovedListener(({ id }) => {
    if (id === ringingSystemId) setRinging(null, null);
  });

  const clearTimer = (l: Link): void => {
    if (l.timer !== null) clearTimeout(l.timer);
    l.timer = null;
  };

  /** Ends the system call for a SIP call that ended or never arrived. */
  const finishSystemCall = (l: Link, why: string): void => {
    clearTimer(l);
    link = null;
    log.debug(`ending system call: ${why}`, { systemId: l.systemId, fulfilled: l.fulfilled });
    const done = l.fulfilled ? endCall(l.systemId) : failIncomingCallConnected(l.systemId, l.requestId);
    done.catch((error: unknown) => log.debug('could not end system call', { error: String(error) }));
  };

  addCallAnsweredListener(({ id, requestId }) => {
    void (async () => {
      const session = await getActiveCallSession();
      const event = session?.id === id ? session.incomingCallEvent : undefined;
      if (event === undefined) {
        log.debug('answered a call without a push event; failing it', { id, sessionId: session?.id });
        await failIncomingCallConnected(id, requestId);
        return;
      }
      if (link !== null) finishSystemCall(link, 'replaced by a newer answer');
      setRinging(null, null);
      const l: Link = { systemId: id, requestId, sipCallId: null, fulfilled: false, timer: null };
      link = l;
      log.debug('answered in system UI', { id, serverCallId: event.serverCallId, caller: event.caller.id });
      l.timer = setTimeout(() => {
        if (link !== l || l.sipCallId !== null) return;
        sip.cancelSystemAnswer();
        finishSystemCall(l, 'no INVITE arrived in time');
      }, INVITE_WAIT_MS);
      sip.expectSystemAnswer(event.serverCallId, event.caller.id, INVITE_WAIT_MS);
    })().catch((error: unknown) => log.debug('answer handling failed', { error: String(error) }));
  });

  // The user ended the call from the system UI (or the system ended it).
  addCallEndedListener(({ id }) => {
    // Declined (or timed out) in the system UI while its INVITE is already in the app.
    if (id === ringingSystemId) {
      const info = ringingInfo;
      setRinging(null, null);
      const s = sip.getSnapshot();
      if (s.callState === 'ringing' && s.call.ringsInSystemUi === true && s.call.answeredInSystemUi !== true) {
        log.debug('declined in system UI; sending 603', { id });
        sip.decline();
      } else if (info !== null) {
        // The PBX still holds the INVITE (the app was asleep): only the backend can reject it.
        log.debug('declined in system UI before the INVITE arrived; asking the backend', {
          serverCallId: info.serverCallId,
        });
        declineCallViaBackend(info.serverCallId)
          .then((status) => log.debug('backend decline', { status }))
          .catch((error: unknown) => log.debug('backend decline failed', { error: String(error) }));
      }
    }
    const l = link;
    if (l === null || l.systemId !== id) return;
    clearTimer(l);
    link = null;
    sip.cancelSystemAnswer();
    const s = sip.getSnapshot();
    const active = s.callState === 'ringing' || s.callState === 'connected';
    log.debug('system call ended', { id, sipCallActive: active && s.call?.id === l.sipCallId });
    if (active && l.sipCallId !== null && s.call?.id === l.sipCallId) sip.hangUp();
  });

  sip.subscribe(() => {
    keepOneRingingScreen();
    const s = sip.getSnapshot();
    // The caller gave up while the system UI was ringing for an INVITE in the app.
    if (ringingSystemId !== null && s.callState === 'ended' && s.call.ringsInSystemUi === true) {
      const id = ringingSystemId;
      setRinging(null, null);
      log.debug('SIP call ended while ringing in system UI', { id, reason: s.call.endReason });
      reportCallEnded(id, 'remoteEnded').catch((error: unknown) =>
        log.debug('could not end system call', { error: String(error) }),
      );
    }
    const l = link;
    if (l === null) return;
    if (l.sipCallId === null && s.call?.answeredInSystemUi === true && s.callState !== 'ended') {
      l.sipCallId = s.call.id;
      clearTimer(l);
      log.debug('INVITE matched the answered call', { sipCallId: l.sipCallId });
    }
    if (l.sipCallId === null || s.call?.id !== l.sipCallId) {
      if (l.sipCallId !== null && s.callState === 'idle') finishSystemCall(l, 'SIP call cleared');
      return;
    }
    if (s.callState === 'connected' && !l.fulfilled) {
      l.fulfilled = true;
      log.debug('audio connected; telling the system');
      fulfillIncomingCallConnected(l.requestId).catch((error: unknown) =>
        log.debug('fulfill failed', { error: String(error) }),
      );
    }
    if (s.callState === 'ended') finishSystemCall(l, `SIP call ended (${s.call.endReason})`);
  });
}
