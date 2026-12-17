/**
 * The one place that decides which call implementation the app runs.
 *
 * The service is created once, at module level, outside React, so code that runs
 * without any screen (push handlers registered in index.ts, step 5) can reach it.
 *
 * `EXPO_PUBLIC_CALL_SERVICE` in `.env.local` chooses it (see `.env.example`):
 *   fake (default)  FakeCallService with the demo controls, no PBX needed
 *   sip             SipCallService against a real PBX; no demo controls
 *
 * No screen changes either way. Screens only ever see the CallService interface.
 */
import { setDeclineApiBaseUrl } from '../../modules/call-decline';
import { runApiSelfCheck } from '../api/apiSelfCheck';
import { readApiBaseUrl } from '../lib/backendConfig';
import { runSecureStoreCheck } from '../lib/secureStoreCheck';
import type { CallService, CallSimulator } from './CallService';
import { FakeCallService } from './FakeCallService';
import { SipCallService } from './SipCallService';
import { watchPushToken } from './pushToken';
import { readCallServiceMode, readLocalSipConfig } from './sipConfig';
import { startSystemCallBridge } from './systemCallBridge';

function createCallLayer(): { service: CallService; simulator: CallSimulator | null } {
  if (readCallServiceMode() === 'sip') {
    const sip = new SipCallService(readLocalSipConfig());
    // The push token travels in REGISTER, so the PBX can wake this phone (step 5).
    watchPushToken(sip.setPushToken);
    // Lock-screen answer (after a push) → SIP. Module level, so it works on a cold start.
    startSystemCallBridge(sip);
    // Saved natively, so a lock-screen Decline can reach the backend with the app closed.
    const apiBaseUrl = readApiBaseUrl();
    if (apiBaseUrl !== null) setDeclineApiBaseUrl(apiBaseUrl);
    // Simulator is null with the real service (CLAUDE.md hard rule 13).
    return { service: sip, simulator: null };
  }
  const fake = new FakeCallService();
  return { service: fake, simulator: fake };
}

const layer = createCallLayer();

// TEMPORARY (login steps 1–2): remove both checks and their files in step 3.
if (__DEV__) void runSecureStoreCheck();
if (__DEV__) void runApiSelfCheck();

export const callService: CallService = layer.service;

/** Test and demo controls. `null` with the real service, so demo buttons cannot ship. */
export const callSimulator: CallSimulator | null = layer.simulator;

export type { CallService, CallSimulator } from './CallService';
export * from './types';
