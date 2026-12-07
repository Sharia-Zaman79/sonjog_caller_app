/**
 * The one place that decides which call implementation the app runs.
 *
 * The service is created once, at module level, outside React, so code that runs
 * without any screen (push handlers registered in index.ts, step 5) can reach it.
 *
 * To switch to real calls (step 6), change these two lines:
 *
 *   const sip = new SipCallService(config);
 *   export const callService: CallService = sip;
 *   export const callSimulator: CallSimulator | null = null;
 *
 * No screen changes. Screens only ever see the CallService interface.
 */
import type { CallService, CallSimulator } from './CallService';
import { FakeCallService } from './FakeCallService';

const fake = new FakeCallService();

export const callService: CallService = fake;

/** Test and demo controls. `null` with the real service, so demo buttons cannot ship. */
export const callSimulator: CallSimulator | null = fake;

export type { CallService, CallSimulator } from './CallService';
export * from './types';
