/**
 * Unit tests for the pure call-layer rules. Scope is deliberately limited to
 * transitions.ts (CLAUDE.md, "Tests"): no hooks, no screens, no UI.
 */
import { describe, expect, it } from '@jest/globals';

import {
  CALL_TRANSITIONS,
  REGISTRATION_TRANSITIONS,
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
import type {
  ActiveCall,
  CallDirection,
  CallSnapshot,
  CallState,
  EndedCall,
  RegistrationState,
} from './types';

const REGISTRATION_STATES: readonly RegistrationState[] = [
  'unregistered',
  'registering',
  'registered',
  'failed',
  'retrying',
];
const CALL_STATES: readonly CallState[] = ['idle', 'calling', 'ringing', 'connected', 'ended'];

/** Builds a valid snapshot for the given states. */
function snapshot(
  callState: CallState,
  options: { registration?: RegistrationState; direction?: CallDirection } = {},
): CallSnapshot {
  const registrationState = options.registration ?? 'registered';
  const flags = { registrationState, isMuted: false, isSpeaker: false };
  const active: ActiveCall = {
    id: 'test-1',
    number: '01711000000',
    direction: options.direction ?? 'outgoing',
    createdAt: 1_000,
    connectedAt: callState === 'connected' ? 2_000 : null,
    endReason: null,
  };
  switch (callState) {
    case 'idle':
      return { ...flags, callState, call: null };
    case 'ended': {
      const ended: EndedCall = { ...active, endReason: 'hungUp', endedAt: 3_000 };
      return { ...flags, callState, call: ended };
    }
    default:
      return { ...flags, callState, call: active };
  }
}

describe('registration transitions', () => {
  // The complete list of legal moves. Any change to the table must change this list.
  const allowed = new Set([
    'unregistered→registering',
    'registering→registered',
    'registering→failed',
    'registering→unregistered',
    'registered→unregistered',
    'registered→retrying',
    'failed→retrying',
    'failed→registering',
    'failed→unregistered',
    'retrying→registered',
    'retrying→failed',
    'retrying→unregistered',
  ]);

  it.each(REGISTRATION_STATES.flatMap((from) => REGISTRATION_STATES.map((to) => [from, to] as const)))(
    '%s → %s',
    (from, to) => {
      expect(canTransitionRegistration(from, to)).toBe(allowed.has(`${from}→${to}`));
    },
  );

  it('defines every state', () => {
    expect(Object.keys(REGISTRATION_TRANSITIONS).sort()).toEqual([...REGISTRATION_STATES].sort());
  });

  it('can reach all five states from unregistered', () => {
    const seen = new Set<RegistrationState>(['unregistered']);
    const queue: RegistrationState[] = ['unregistered'];
    while (queue.length > 0) {
      const from = queue.shift() as RegistrationState;
      for (const to of REGISTRATION_TRANSITIONS[from]) {
        if (!seen.has(to)) {
          seen.add(to);
          queue.push(to);
        }
      }
    }
    expect(seen.size).toBe(5);
  });
});

describe('call transitions', () => {
  const allowed = new Set([
    'idle→calling',
    'idle→ringing',
    'calling→ringing',
    'calling→connected',
    'calling→ended',
    'ringing→connected',
    'ringing→ended',
    'connected→ended',
    'ended→idle',
  ]);

  it.each(CALL_STATES.flatMap((from) => CALL_STATES.map((to) => [from, to] as const)))(
    '%s → %s',
    (from, to) => {
      expect(canTransitionCall(from, to)).toBe(allowed.has(`${from}→${to}`));
    },
  );

  it('defines every state', () => {
    expect(Object.keys(CALL_TRANSITIONS).sort()).toEqual([...CALL_STATES].sort());
  });

  it('never returns to idle on its own: ended only leads to idle', () => {
    expect(CALL_TRANSITIONS.ended).toEqual(['idle']);
  });

  it('cannot end a call that never started', () => {
    expect(canTransitionCall('idle', 'ended')).toBe(false);
  });
});

describe('canDial / canReceiveIncoming', () => {
  it.each(['idle', 'ended'] as const)('allowed when registered and %s', (state) => {
    expect(canDial(snapshot(state))).toBe(true);
    expect(canReceiveIncoming(snapshot(state))).toBe(true);
  });

  it.each(['calling', 'ringing', 'connected'] as const)('blocked during %s', (state) => {
    expect(canDial(snapshot(state))).toBe(false);
    expect(canReceiveIncoming(snapshot(state))).toBe(false);
  });

  it.each(['unregistered', 'registering', 'failed', 'retrying'] as const)(
    'blocked when registration is %s',
    (registration) => {
      expect(canDial(snapshot('idle', { registration }))).toBe(false);
      expect(canReceiveIncoming(snapshot('idle', { registration }))).toBe(false);
    },
  );
});

describe('canAnswer / canDecline', () => {
  it('allowed only for a ringing incoming call', () => {
    expect(canAnswer(snapshot('ringing', { direction: 'incoming' }))).toBe(true);
    expect(canDecline(snapshot('ringing', { direction: 'incoming' }))).toBe(true);
  });

  it('not allowed for a ringing outgoing call', () => {
    expect(canAnswer(snapshot('ringing', { direction: 'outgoing' }))).toBe(false);
    expect(canDecline(snapshot('ringing', { direction: 'outgoing' }))).toBe(false);
  });

  it.each(['idle', 'calling', 'connected', 'ended'] as const)('not allowed when %s', (state) => {
    expect(canAnswer(snapshot(state, { direction: 'incoming' }))).toBe(false);
    expect(canDecline(snapshot(state, { direction: 'incoming' }))).toBe(false);
  });
});

describe('hangUpReason', () => {
  it('outgoing, before connect → cancelled', () => {
    expect(hangUpReason(snapshot('calling'))).toBe('cancelled');
    expect(hangUpReason(snapshot('ringing', { direction: 'outgoing' }))).toBe('cancelled');
  });

  it('incoming, still ringing → declined', () => {
    expect(hangUpReason(snapshot('ringing', { direction: 'incoming' }))).toBe('declined');
  });

  it.each(['outgoing', 'incoming'] as const)('%s, connected → hungUp', (direction) => {
    expect(hangUpReason(snapshot('connected', { direction }))).toBe('hungUp');
  });

  it.each(['idle', 'ended'] as const)('nothing to hang up when %s', (state) => {
    expect(hangUpReason(snapshot(state))).toBeNull();
  });
});

describe('mute and speaker', () => {
  it.each(CALL_STATES)('mute allowed only when connected (%s)', (state) => {
    expect(canSetMuted(snapshot(state))).toBe(state === 'connected');
  });

  it.each(CALL_STATES)('speaker allowed while a call is in progress (%s)', (state) => {
    const inProgress = state === 'calling' || state === 'ringing' || state === 'connected';
    expect(canSetSpeaker(snapshot(state))).toBe(inProgress);
  });
});

describe('endReasonFromSip', () => {
  const failedWith = (statusCode: number | null): SipCallEnd => ({
    originator: 'remote',
    statusCode,
    wasConnected: false,
    connectionLost: false,
  });

  const cases: [number | null, ReturnType<typeof endReasonFromSip>][] = [
    [603, 'declined'],
    [486, 'busy'],
    [600, 'busy'],
    [404, 'notACustomer'],
    [604, 'notACustomer'],
    [480, 'unreachable'],
    [488, 'failed'],
    [503, 'failed'],
    [null, 'failed'],
  ];
  it.each(cases)('a call refused with %s ends as %s', (code, reason) => {
    expect(endReasonFromSip(failedWith(code))).toBe(reason);
  });

  it('a call this side cancelled before it connected ends as cancelled', () => {
    expect(
      endReasonFromSip({ originator: 'local', statusCode: null, wasConnected: false, connectionLost: false }),
    ).toBe('cancelled');
  });

  it('a connected call ended by either side ends as hungUp', () => {
    for (const originator of ['local', 'remote'] as const) {
      expect(
        endReasonFromSip({ originator, statusCode: null, wasConnected: true, connectionLost: false }),
      ).toBe('hungUp');
    }
  });

  it('losing the connection during a call ends it as networkLost', () => {
    expect(
      endReasonFromSip({ originator: 'system', statusCode: null, wasConnected: true, connectionLost: true }),
    ).toBe('networkLost');
  });

  it('losing the connection before the call connected ends it as failed', () => {
    expect(
      endReasonFromSip({ originator: 'system', statusCode: null, wasConnected: false, connectionLost: true }),
    ).toBe('failed');
  });

  it('a status code does not override a connected call or a lost connection', () => {
    expect(
      endReasonFromSip({ originator: 'remote', statusCode: 603, wasConnected: true, connectionLost: false }),
    ).toBe('hungUp');
    expect(
      endReasonFromSip({ originator: 'remote', statusCode: 486, wasConnected: false, connectionLost: true }),
    ).toBe('failed');
  });
});
