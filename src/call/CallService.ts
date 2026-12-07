import type { CallSnapshot, RemoteEndReason } from './types';

export type SnapshotListener = () => void;

/**
 * The contract every call implementation fulfils: FakeCallService today,
 * SipCallService later. Screens depend on this interface only (CLAUDE.md hard rule 3).
 *
 * The service lives outside React, because SIP and push events arrive from outside
 * React. Screens read it through `subscribe` + `getSnapshot` (see CallServiceProvider).
 *
 * Actions never throw for an action that is not valid in the current state (for
 * example `answer()` with no ringing incoming call). They log and do nothing.
 */
export interface CallService {
  /** The current state. Returns the same object until something changes. */
  getSnapshot(): CallSnapshot;
  /** Registers a listener for any state change. Returns an unsubscribe function. */
  subscribe(listener: SnapshotListener): () => void;

  /** Connect to the PBX so calls can be made and received. */
  register(): void;
  /** Disconnect from the PBX. */
  unregister(): void;

  /** Place an outgoing call. Only valid while registered and not in a call. */
  dial(number: string): void;
  /** Answer the ringing incoming call. */
  answer(): void;
  /** Reject the ringing incoming call. Ends it with reason `declined`. */
  decline(): void;
  /**
   * End the current call from this side.
   * Before it connects the reason is `cancelled`; after it connects, `hungUp`.
   */
  hangUp(): void;
  /** Leave the `ended` state and return to `idle`. Nothing does this automatically. */
  clearEndedCall(): void;

  setMuted(muted: boolean): void;
  setSpeaker(speaker: boolean): void;
}

/**
 * Test and demo controls. Only the fake implements this.
 * In production the simulator is `null`, so a "simulate" button cannot ship by accident.
 */
export interface CallSimulator {
  /** Make an incoming call arrive from `number`. */
  simulateIncoming(number: string): void;
  /** End the current call now, as if the remote side or network caused it. */
  simulateEnd(reason: RemoteEndReason): void;
  /**
   * Script how the next `dial()` ends, or `null` for a normal connected call.
   * Used once, then cleared.
   */
  setNextOutcome(reason: RemoteEndReason | null): void;
  /** The next `register()` fails once, then retries and succeeds. */
  failNextRegistration(): void;
}
