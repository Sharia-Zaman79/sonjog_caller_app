/**
 * A CallService that needs no PBX, network or audio. It moves through the real
 * states on timers, so every screen can be built and demonstrated before SIP exists.
 *
 * It also implements CallSimulator, which lets tests and demos script incoming calls,
 * end reasons and registration failures.
 *
 * The rules (what may follow what, which end reason applies) come from transitions.ts,
 * the same rules SipCallService will use. This file only holds state and timers.
 */
import { createLogger } from '../lib/logger';
import type { CallService, CallSimulator, SnapshotListener } from './CallService';
import {
  canAnswer,
  canDecline,
  canDial,
  canReceiveIncoming,
  canSetMuted,
  canSetSpeaker,
  canTransitionCall,
  canTransitionRegistration,
  hangUpReason,
} from './transitions';
import type {
  ActiveCall,
  CallEndReason,
  CallSnapshot,
  EndedCall,
  RegistrationState,
  RemoteEndReason,
} from './types';

const log = createLogger('FakeCallService');

/** Delays used by the fake, in milliseconds. */
export const FAKE_TIMINGS = {
  /** register() → registered (or → failed when a failure is scripted). */
  register: 1_000,
  /** failed → retrying → registered, each step. */
  retry: 1_000,
  /** calling → ringing. Pre-ring failures (busy, unreachable, notACustomer) also fire here. */
  ring: 2_000,
  /** ringing → connected. A scripted `declined` fires here instead. */
  answer: 3_000,
  /** connected → ended, for a scripted `networkLost` or `failed`. */
  remoteEnd: 2_000,
  /**
   * ringing → ended (`noAnswer`) when nobody answers, for outgoing and incoming calls.
   *
   * The real ring timeout is set by Asterisk's dialplan, not by this app. This value
   * only mirrors what the PBX is expected to do (30 s for now), so the fake behaves
   * like the real thing. If Sonjog's dialplan uses a different value, change it here.
   */
  ringTimeout: 30_000,
} as const;

/** Outcomes that fail before the callee's phone rings. */
const PRE_RING_FAILURES: ReadonlySet<RemoteEndReason> = new Set(['busy', 'unreachable', 'notACustomer']);
/** Outcomes that end an already connected call. */
const MID_CALL_FAILURES: ReadonlySet<RemoteEndReason> = new Set(['networkLost', 'failed']);

type Timer = ReturnType<typeof setTimeout>;

const INITIAL_SNAPSHOT: CallSnapshot = {
  registrationState: 'unregistered',
  callState: 'idle',
  call: null,
  isMuted: false,
  isSpeaker: false,
};

export class FakeCallService implements CallService, CallSimulator {
  private snapshot: CallSnapshot = INITIAL_SNAPSHOT;
  private readonly listeners = new Set<SnapshotListener>();
  private readonly callTimers = new Set<Timer>();
  private readonly registrationTimers = new Set<Timer>();
  private nextOutcome: RemoteEndReason | null = null;
  private failRegistrationOnce = false;
  private callCounter = 0;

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
    // A new attempt replaces any pending one, e.g. the automatic retry after `failed`.
    this.clearTimers(this.registrationTimers);
    if (!this.setRegistration('registering')) return;

    const shouldFail = this.failRegistrationOnce;
    this.failRegistrationOnce = false;

    this.afterRegistration(FAKE_TIMINGS.register, () => {
      if (!shouldFail) {
        this.setRegistration('registered');
        return;
      }
      if (!this.setRegistration('failed', { cause: 'simulated failure' })) return;
      this.afterRegistration(FAKE_TIMINGS.retry, () => {
        if (!this.setRegistration('retrying')) return;
        this.afterRegistration(FAKE_TIMINGS.retry, () => this.setRegistration('registered'));
      });
    });
  };

  unregister = (): void => {
    this.clearTimers(this.registrationTimers);
    if (this.snapshot.registrationState === 'unregistered') {
      this.ignored('unregister', 'already unregistered');
      return;
    }
    this.setRegistration('unregistered');
  };

  // ── CallService: calls ────────────────────────────────────────────────────

  dial = (rawNumber: string): void => {
    const number = rawNumber.trim();
    if (number === '') {
      this.ignored('dial', 'empty number');
      return;
    }
    if (!canDial(this.snapshot)) {
      this.ignored('dial', 'not registered, or a call is in progress');
      return;
    }
    this.clearEndedIfPresent();

    const call = this.newCall(number, 'outgoing');
    this.commit({ ...this.flags(), callState: 'calling', call }, { number });

    const outcome = this.nextOutcome;
    this.nextOutcome = null;
    this.runOutgoingScript(call.id, outcome);
  };

  answer = (): void => {
    if (!canAnswer(this.snapshot)) {
      this.ignored('answer', 'no ringing incoming call');
      return;
    }
    this.connect();
  };

  decline = (): void => {
    if (!canDecline(this.snapshot)) {
      this.ignored('decline', 'no ringing incoming call');
      return;
    }
    this.endCall('declined');
  };

  hangUp = (): void => {
    const reason = hangUpReason(this.snapshot);
    if (reason === null) {
      this.ignored('hangUp', 'no call in progress');
      return;
    }
    this.endCall(reason);
  };

  clearEndedCall = (): void => {
    if (this.snapshot.callState !== 'ended') {
      this.ignored('clearEndedCall', 'no ended call');
      return;
    }
    this.commit({ ...this.flags(), callState: 'idle', call: null });
  };

  setMuted = (muted: boolean): void => {
    if (!canSetMuted(this.snapshot)) {
      this.ignored('setMuted', 'call not connected');
      return;
    }
    if (this.snapshot.isMuted === muted) return;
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
    this.snapshot = { ...this.snapshot, isSpeaker: speaker };
    log.debug(`speaker → ${speaker}`);
    this.emit();
  };

  // ── CallSimulator ─────────────────────────────────────────────────────────

  simulateIncoming = (rawNumber: string): void => {
    const number = rawNumber.trim();
    if (number === '') {
      this.ignored('simulateIncoming', 'empty number');
      return;
    }
    if (!canReceiveIncoming(this.snapshot)) {
      this.ignored('simulateIncoming', 'not registered, or a call is in progress');
      return;
    }
    this.clearEndedIfPresent();
    const call = this.newCall(number, 'incoming');
    this.commit({ ...this.flags(), callState: 'ringing', call }, { number, direction: 'incoming' });
    this.startRingTimeout(call.id);
  };

  simulateEnd = (reason: RemoteEndReason): void => {
    const state = this.snapshot.callState;
    if (state === 'idle' || state === 'ended') {
      this.ignored('simulateEnd', 'no call in progress');
      return;
    }
    this.endCall(reason);
  };

  setNextOutcome = (reason: RemoteEndReason | null): void => {
    this.nextOutcome = reason;
    log.debug(`next dial outcome → ${reason ?? 'connect normally'}`);
  };

  failNextRegistration = (): void => {
    this.failRegistrationOnce = true;
    log.debug('next register() will fail once, then retry');
  };

  /** Stops every timer and drops listeners. For tests and teardown. */
  dispose(): void {
    this.clearTimers(this.callTimers);
    this.clearTimers(this.registrationTimers);
    this.listeners.clear();
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  /**
   * Outgoing call timeline. Normal: calling → (ring) ringing → (answer) connected.
   * A scripted outcome replaces one step, at the point a real network would produce it.
   */
  private runOutgoingScript(callId: string, outcome: RemoteEndReason | null): void {
    this.afterCall(callId, FAKE_TIMINGS.ring, () => {
      if (outcome !== null && PRE_RING_FAILURES.has(outcome)) {
        this.endCall(outcome);
        return;
      }
      this.toRinging();
      this.startRingTimeout(callId);
      // Nobody answers: let the ring timeout end the call.
      if (outcome === 'noAnswer') return;
      this.afterCall(callId, FAKE_TIMINGS.answer, () => {
        if (outcome === 'declined') {
          this.endCall('declined');
          return;
        }
        this.connect();
        if (outcome !== null && MID_CALL_FAILURES.has(outcome)) {
          this.afterCall(callId, FAKE_TIMINGS.remoteEnd, () => this.endCall(outcome));
        }
      });
    });
  }

  /** Ends the call as `noAnswer` if it is still ringing when the timeout fires. */
  private startRingTimeout(callId: string): void {
    this.afterCall(callId, FAKE_TIMINGS.ringTimeout, () => {
      if (this.snapshot.callState === 'ringing') this.endCall('noAnswer');
    });
  }

  private toRinging(): void {
    const s = this.snapshot;
    if (s.callState !== 'calling') return;
    this.commit({ ...this.flags(), callState: 'ringing', call: s.call });
  }

  private connect(): void {
    const s = this.snapshot;
    if (s.callState !== 'calling' && s.callState !== 'ringing') return;
    const call: ActiveCall = { ...s.call, connectedAt: Date.now() };
    this.commit({ ...this.flags(), callState: 'connected', call });
  }

  private endCall(reason: CallEndReason): void {
    const s = this.snapshot;
    if (s.callState === 'idle' || s.callState === 'ended') return;
    this.clearTimers(this.callTimers);
    const call: EndedCall = { ...s.call, endReason: reason, endedAt: Date.now() };
    // Mute and speaker belong to a call; they reset when it ends.
    this.commit(
      {
        registrationState: s.registrationState,
        isMuted: false,
        isSpeaker: false,
        callState: 'ended',
        call,
      },
      { reason },
    );
  }

  /** A new call may start from `ended`; step through `idle` first so the move is legal. */
  private clearEndedIfPresent(): void {
    if (this.snapshot.callState === 'ended') this.clearEndedCall();
  }

  private newCall(number: string, direction: ActiveCall['direction']): ActiveCall {
    this.callCounter += 1;
    return {
      id: `fake-${this.callCounter}`,
      number,
      direction,
      createdAt: Date.now(),
      connectedAt: null,
      endReason: null,
    };
  }

  private flags(): Pick<CallSnapshot, 'registrationState' | 'isMuted' | 'isSpeaker'> {
    const { registrationState, isMuted, isSpeaker } = this.snapshot;
    return { registrationState, isMuted, isSpeaker };
  }

  /** Applies a call-state change if transitions.ts allows it, then logs and notifies. */
  private commit(next: CallSnapshot, data?: Record<string, unknown>): void {
    const from = this.snapshot.callState;
    if (from !== next.callState && !canTransitionCall(from, next.callState)) {
      log.debug(`REJECTED call ${from} → ${next.callState}`);
      return;
    }
    // ended → idle drops the call object, so log the id of the call being cleared.
    const callId = next.call?.id ?? this.snapshot.call?.id;
    this.snapshot = next;
    log.debug(`call ${from} → ${next.callState}`, { callId, ...data });
    this.emit();
  }

  private setRegistration(to: RegistrationState, data?: Record<string, unknown>): boolean {
    const from = this.snapshot.registrationState;
    if (!canTransitionRegistration(from, to)) {
      log.debug(`REJECTED registration ${from} → ${to}`);
      return false;
    }
    this.snapshot = { ...this.snapshot, registrationState: to };
    log.debug(`registration ${from} → ${to}`, data);
    this.emit();
    return true;
  }

  /** Runs `fn` after `ms`, unless the call it belongs to has ended or been replaced. */
  private afterCall(callId: string, ms: number, fn: () => void): void {
    const timer = setTimeout(() => {
      this.callTimers.delete(timer);
      const s = this.snapshot;
      if (s.call?.id !== callId || s.callState === 'ended') return;
      fn();
    }, ms);
    this.callTimers.add(timer);
  }

  private afterRegistration(ms: number, fn: () => void): void {
    const timer = setTimeout(() => {
      this.registrationTimers.delete(timer);
      fn();
    }, ms);
    this.registrationTimers.add(timer);
  }

  private clearTimers(timers: Set<Timer>): void {
    timers.forEach(clearTimeout);
    timers.clear();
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
