/**
 * Pure transition rules for the call layer.
 *
 * Both FakeCallService and the future SipCallService use these, so the rules are
 * written once and both implementations behave the same. Nothing here has side
 * effects, timers, React or SIP: every function takes values and returns a value.
 * That is what makes this file unit-testable (see transitions.test.ts).
 */
import type { CallEndReason, CallSnapshot, CallState, RegistrationState } from './types';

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
