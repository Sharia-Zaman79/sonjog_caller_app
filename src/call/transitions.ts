/**
 * Pure transition rules for the call layer.
 *
 * Both FakeCallService and the future SipCallService use these, so the rules are
 * written once and both implementations behave the same. Nothing here has side
 * effects, timers, React or SIP: every function takes values and returns a value.
 * That is what makes this file unit-testable (see transitions.test.ts).
 */
import type {
  CallDirection,
  CallEndReason,
  CallSnapshot,
  CallState,
  RegistrationState,
} from './types';

/** Allowed registration moves. Anything not listed is rejected. */
export const REGISTRATION_TRANSITIONS: Readonly<
  Record<RegistrationState, readonly RegistrationState[]>
> = {
  unregistered: ['registering'],
  registering: ['registered', 'failed', 'unregistered'],
  // `retrying`: the PBX connection dropped and the service is reconnecting.
  registered: ['unregistered', 'retrying'],
  failed: ['retrying', 'registering', 'unregistered'],
  retrying: ['registered', 'failed', 'unregistered'],
};

/** Allowed call moves. Anything not listed is rejected. */
export const CALL_TRANSITIONS: Readonly<Record<CallState, readonly CallState[]>> = {
  // `calling` = we dialled; `ringing` = an incoming call arrived.
  idle: ['calling', 'ringing'],
  // `calling → connected` covers a callee that answers before a ringing signal arrives.
  calling: ['ringing', 'connected', 'ended'],
  ringing: ['connected', 'ended'],
  connected: ['ended'],
  // Nothing returns to idle on its own: the UI decides when (clearEndedCall).
  ended: ['idle'],
};

export function canTransitionRegistration(from: RegistrationState, to: RegistrationState): boolean {
  return REGISTRATION_TRANSITIONS[from].includes(to);
}

export function canTransitionCall(from: CallState, to: CallState): boolean {
  return CALL_TRANSITIONS[from].includes(to);
}

/** True when there is no call in progress. A finished (`ended`) call does not block a new one. */
function isLineFree(s: CallSnapshot): boolean {
  return s.callState === 'idle' || s.callState === 'ended';
}

/** An outgoing call needs a live PBX registration and a free line. */
export function canDial(s: CallSnapshot): boolean {
  return s.registrationState === 'registered' && isLineFree(s);
}

/**
 * An incoming call can only arrive while registered and with a free line.
 *
 * No call waiting in the first release: a second call during an active one is
 * refused, and its caller sees `busy`. SipCallService answers such an INVITE with 486.
 */
export function canReceiveIncoming(s: CallSnapshot): boolean {
  return s.registrationState === 'registered' && isLineFree(s);
}

/** Answer and decline only apply to an incoming call that is still ringing. */
export function canAnswer(s: CallSnapshot): boolean {
  return s.callState === 'ringing' && s.call.direction === 'incoming';
}

export function canDecline(s: CallSnapshot): boolean {
  return canAnswer(s);
}

/**
 * The end reason when the local user hangs up, or `null` if there is nothing to hang up.
 *
 * - Outgoing call not yet connected → `cancelled`
 * - Incoming call still ringing → `declined` (hanging up on a ringing call rejects it)
 * - Connected call → `hungUp`
 *
 * This is real SIP behaviour (CANCEL before answer, BYE after), not a rule of the fake.
 */
export function hangUpReason(s: CallSnapshot): CallEndReason | null {
  switch (s.callState) {
    case 'calling':
      return 'cancelled';
    case 'ringing':
      return s.call.direction === 'incoming' ? 'declined' : 'cancelled';
    case 'connected':
      return 'hungUp';
    case 'idle':
    case 'ended':
      return null;
  }
}

/** Mute only means something once audio is flowing. */
export function canSetMuted(s: CallSnapshot): boolean {
  return s.callState === 'connected';
}

/** Speaker can be chosen while dialling, ringing or connected. */
export function canSetSpeaker(s: CallSnapshot): boolean {
  return s.callState === 'calling' || s.callState === 'ringing' || s.callState === 'connected';
}

/**
 * How a SIP call ended, reduced to the facts that decide the end reason.
 * SipCallService fills this from JsSIP's `failed` / `ended` events.
 */
export interface SipCallEnd {
  readonly direction: CallDirection;
  /** Who ended it: the other side, this app, or the network. */
  readonly originator: 'local' | 'remote' | 'system';
  /** The SIP status code of the final response, if an outgoing call failed with one. */
  readonly statusCode: number | null;
  /**
   * The Q.850 cause in the SIP `Reason` header, if the PBX sent one. Standard Q.850
   * says 19 ("no answer") for a ring timeout. The local test Asterisk sends 0 on its
   * ring timeout and 127 when the caller hangs up, so there both end as `cancelled`.
   * What Sonjog's PBX sends is part of the open dialplan question.
   */
  readonly q850Cause: number | null;
  /** True if the call had connected (answered) before it ended. */
  readonly wasConnected: boolean;
  /** True if it ended because the connection to the PBX or the media path was lost. */
  readonly connectionLost: boolean;
}

/** Q.850 cause 19: no answer from the user (the ring timeout expired). */
const Q850_NO_ANSWER = 19;

/**
 * Turns the end of a SIP call into one of the nine end reasons. The only place this
 * mapping lives (see tools/local-pbx/README.md, "What the caller receives…").
 *
 * PROVISIONAL. The codes follow CLAUDE.md's SIP table. Which code Sonjog's dialplan
 * actually sends for decline, no answer, busy and an offline callee is an open
 * question to Sonjog. When they answer, change this function and its tests only.
 */
export function endReasonFromSip(end: SipCallEnd): CallEndReason {
  if (end.connectionLost) return end.wasConnected ? 'networkLost' : 'failed';
  if (end.wasConnected) return 'hungUp';

  if (end.direction === 'incoming') {
    // We rejected it, or the caller's side stopped the ringing: either the PBX's ring
    // timeout (cause 19) or the caller hanging up.
    if (end.originator === 'local') return 'declined';
    return end.q850Cause === Q850_NO_ANSWER ? 'noAnswer' : 'cancelled';
  }

  if (end.originator === 'local') return 'cancelled';
  switch (end.statusCode) {
    case 603:
      return 'declined';
    case 486:
    case 600:
      return 'busy';
    case 404:
    case 604:
      return 'notACustomer';
    case 480:
      return 'unreachable';
    default:
      return 'failed';
  }
}
