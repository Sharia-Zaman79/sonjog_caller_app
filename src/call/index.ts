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
 * With `sip`, the SIP credentials come from the signed-in session (src/session). In a
 * debug build without a session, test credentials in `.env.local` stand in for one.
 *
 * No screen changes either way. Screens only ever see the CallService interface.
 */
import { setDeclineApiBaseUrl, setDeclineAuthToken } from '../../modules/call-decline';
import { readApiBaseUrl } from '../lib/backendConfig';
import { createLogger } from '../lib/logger';
import { sessionStore } from '../session';
import { ensureFreshTurn, startSessionUpkeep } from '../session/upkeep';
import type { CallService, CallSimulator } from './CallService';
import { FakeCallService } from './FakeCallService';
import { SipCallService } from './SipCallService';
import { watchPushToken } from './pushToken';
import { hasLocalSipConfig, readCallServiceMode, readLocalSipConfig, type SipConfig } from './sipConfig';
import { startSystemCallBridge } from './systemCallBridge';

const log = createLogger('CallLayer');

/**
 * Keeps the SIP service's credentials in step with the session.
 * Signed in → the session's. Signed out → `.env.local`'s in a debug build that has
 * them, otherwise none. Nothing is applied while the stored session is still loading,
 * so a cold start never registers with the test account and then switches.
 */
function followSession(sip: SipCallService): void {
  // Read once: a misconfigured .env.local fails loudly at startup, as before.
  const local: SipConfig | null = hasLocalSipConfig() ? readLocalSipConfig() : null;
  let source: 'session' | 'local' | 'none' | null = null;
  /** The JWT last handed to the native decline module; written only when it changes. */
  let declineToken: string | null | undefined;

  const apply = (): void => {
    const state = sessionStore.getSnapshot();
    if (state.status === 'loading') return;
    const signedIn = state.status === 'signedIn';
    const next = signedIn ? 'session' : local !== null ? 'local' : 'none';
    if (next !== source) log.debug(`SIP credentials from: ${next}`);
    source = next;
    sip.setConfig(signedIn ? state.session.device.sip : local);
    // A lock-screen Decline with the app closed sends this JWT natively (developer's ask).
    const token = signedIn ? state.session.accessToken : null;
    if (token !== declineToken) {
      declineToken = token;
      setDeclineAuthToken(token);
    }
  };

  sessionStore.subscribe(apply);
  apply();
  void sessionStore.load();
  // Token and device refresh on cold start and foreground; new TURN before a stale call.
  startSessionUpkeep();
  sip.setBeforeCall(ensureFreshTurn);
}

function createCallLayer(): { service: CallService; simulator: CallSimulator | null } {
  if (readCallServiceMode() === 'sip') {
    const sip = new SipCallService();
    // Credentials arrive once the stored session is read; register() waits for them.
    followSession(sip);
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

export const callService: CallService = layer.service;

/** Test and demo controls. `null` with the real service, so demo buttons cannot ship. */
export const callSimulator: CallSimulator | null = layer.simulator;

export type { CallService, CallSimulator } from './CallService';
export * from './types';
