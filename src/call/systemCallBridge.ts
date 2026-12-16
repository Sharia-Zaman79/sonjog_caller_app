/**
 * Connects the system's call UI (expo-callkit-telecom) to SipCallService.
 *
 * When a push wakes a closed app, the library shows the incoming call on the lock
 * screen natively, before any JavaScript runs. This bridge handles what happens next:
 *
 *   Answer tapped  → register, wait for the INVITE the PBX is holding, answer it,
 *                    and tell the system once audio is up.
 *   Call ends      → in either place, end it in the other too.
 *
 * Started once from src/call/index.ts, outside React, because the answer event can
 * arrive on a cold start with no screen mounted (CLAUDE.md hard rule 8). The library
 * queues that event until this listener exists.
 *
 * Decline on the lock screen does not reach the PBX yet: that is the next step.
 */
import {
  addCallAnsweredListener,
  addCallEndedListener,
  endCall,
  failIncomingCallConnected,
  fulfillIncomingCallConnected,
  getActiveCallSession,
} from 'expo-callkit-telecom';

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
    const s = sip.getSnapshot();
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
