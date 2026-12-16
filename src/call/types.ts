/**
 * Types for the call layer. Nothing in this file depends on SIP, WebRTC or React.
 */

/** Connection to the PBX. Separate from call state (CLAUDE.md hard rule 6). */
export type RegistrationState =
  | 'unregistered'
  | 'registering'
  | 'registered'
  | 'failed'
  | 'retrying';

/**
 * Lifecycle of a single call (CLAUDE.md hard rule 5).
 *
 * `ringing` means "the other side is being alerted": for an outgoing call the
 * callee's phone is ringing; for an incoming call this phone is ringing.
 */
export type CallState = 'idle' | 'calling' | 'ringing' | 'connected' | 'ended';

/**
 * Why a call ended. Every ended call carries exactly one of these. Nine reasons,
 * each shown to the user differently.
 *
 * `unreachable` and `noAnswer` stay separate on purpose: "could not be woken at all"
 * versus "rang but nobody picked up". Repeated `unreachable` also signals that the
 * push wake-up chain is broken. Which SIP response maps to which is decided at step 6,
 * against Sonjog's dialplan.
 */
export type CallEndReason =
  | 'declined' // the callee rejected the call (SIP 603), or we declined an incoming call
  | 'busy' // the callee is on another call (SIP 486)
  | 'unreachable' // the callee exists but its phone could not be reached or woken
  | 'noAnswer' // the phone rang until the ring timeout and nobody answered
  | 'notACustomer' // no such Sonjog number (SIP 404)
  | 'networkLost' // our connection dropped during the call
  | 'cancelled' // the caller hung up before the call connected
  | 'hungUp' // either side hung up after the call connected
  | 'failed'; // any other error

/**
 * End reasons that come from the remote side or the network, as opposed to the
 * local user pressing a button. Used by the fake to script an outcome in advance.
 */
export type RemoteEndReason = Exclude<CallEndReason, 'cancelled' | 'hungUp'>;

export type CallDirection = 'incoming' | 'outgoing';

interface CallBase {
  /** Unique per call. Lets late events from an old call be recognised and ignored. */
  readonly id: string;
  /** The other party's Sonjog number. */
  readonly number: string;
  readonly direction: CallDirection;
  /** Epoch ms when the call was dialled or the incoming call arrived. */
  readonly createdAt: number;
  /** Epoch ms when audio connected. `null` until then. Call duration counts from here only. */
  readonly connectedAt: number | null;
  /**
   * True when the user already answered in the system's incoming-call UI (the lock
   * screen, after a push). The app then skips its own incoming screen and its ringer
   * and goes straight to the call screen.
   */
  readonly answeredInSystemUi?: boolean;
  /**
   * True when this call is already ringing in the system's incoming-call UI (a push
   * arrived, then the app was opened and its INVITE came in). The system UI stays the
   * only ringing screen, so the app does not open its own incoming screen.
   */
  readonly ringsInSystemUi?: boolean;
}

/** A call that has not ended. It has no end reason. */
export interface ActiveCall extends CallBase {
  readonly endReason: null;
}

/** A call that has ended. It always has an end reason. */
export interface EndedCall extends CallBase {
  readonly endReason: CallEndReason;
  /** Epoch ms when the call ended. */
  readonly endedAt: number;
}

export type Call = ActiveCall | EndedCall;

interface SnapshotBase {
  readonly registrationState: RegistrationState;
  readonly isMuted: boolean;
  readonly isSpeaker: boolean;
}

/**
 * Everything a screen needs to render, as one immutable object.
 *
 * Call state and the current call are tied together by the type system:
 * `idle` has no call, active states have an `ActiveCall`, and `ended` always
 * has an `EndedCall` with a reason. An ended call without a reason cannot be built.
 */
export type CallSnapshot = SnapshotBase &
  (
    | { readonly callState: 'idle'; readonly call: null }
    | { readonly callState: 'calling' | 'ringing' | 'connected'; readonly call: ActiveCall }
    | { readonly callState: 'ended'; readonly call: EndedCall }
  );
