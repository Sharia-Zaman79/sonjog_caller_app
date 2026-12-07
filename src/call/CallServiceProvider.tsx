/**
 * Connects the call service (which lives outside React) to screens.
 *
 * Screens call `useCallService()` and get the current state plus the actions.
 * They never learn which implementation is behind it (CLAUDE.md hard rule 3).
 */
import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react';

import type { CallService, CallSimulator } from './CallService';
import type { CallSnapshot, RemoteEndReason } from './types';

interface CallServiceContextValue {
  readonly service: CallService;
  readonly simulator: CallSimulator | null;
}

const CallServiceContext = createContext<CallServiceContextValue | null>(null);

interface CallServiceProviderProps {
  readonly service: CallService;
  readonly simulator: CallSimulator | null;
  readonly children: ReactNode;
}

export function CallServiceProvider({ service, simulator, children }: CallServiceProviderProps) {
  const value = useMemo(() => ({ service, simulator }), [service, simulator]);
  return <CallServiceContext.Provider value={value}>{children}</CallServiceContext.Provider>;
}

export interface CallActions {
  register(): void;
  unregister(): void;
  dial(number: string): void;
  answer(): void;
  decline(): void;
  hangUp(): void;
  clearEndedCall(): void;
  setMuted(muted: boolean): void;
  setSpeaker(speaker: boolean): void;
}

export interface SimulatorActions {
  simulateIncoming(number: string): void;
  simulateEnd(reason: RemoteEndReason): void;
  setNextOutcome(reason: RemoteEndReason | null): void;
  failNextRegistration(): void;
}

export type UseCallServiceResult = CallSnapshot & {
  readonly actions: CallActions;
  /** `null` when running the real service. Demo-only controls must check for this. */
  readonly simulator: SimulatorActions | null;
};

/** Current call state plus actions. Re-renders the caller whenever the state changes. */
export function useCallService(): UseCallServiceResult {
  const context = useContext(CallServiceContext);
  if (context === null) {
    throw new Error('useCallService must be used inside <CallServiceProvider>.');
  }
  const { service, simulator } = context;

  const snapshot = useSyncExternalStore(service.subscribe, service.getSnapshot);

  const actions = useMemo<CallActions>(
    () => ({
      register: () => service.register(),
      unregister: () => service.unregister(),
      dial: (number) => service.dial(number),
      answer: () => service.answer(),
      decline: () => service.decline(),
      hangUp: () => service.hangUp(),
      clearEndedCall: () => service.clearEndedCall(),
      setMuted: (muted) => service.setMuted(muted),
      setSpeaker: (speaker) => service.setSpeaker(speaker),
    }),
    [service],
  );

  const simulatorActions = useMemo<SimulatorActions | null>(
    () =>
      simulator === null
        ? null
        : {
            simulateIncoming: (number) => simulator.simulateIncoming(number),
            simulateEnd: (reason) => simulator.simulateEnd(reason),
            setNextOutcome: (reason) => simulator.setNextOutcome(reason),
            failNextRegistration: () => simulator.failNextRegistration(),
          },
    [simulator],
  );

  return { ...snapshot, actions, simulator: simulatorActions };
}
