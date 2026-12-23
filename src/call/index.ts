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
 * With `sip`, the SIP credentials come only from the signed-in session (src/session).
 *
 * No screen changes either way. Screens only ever see the CallService interface.
 */
import { setDeclineApiBaseUrl, setDeclineAuthToken } from '../../modules/call-decline';
import { apiClient, isApiError } from '../api';
import { checkLocationForCall } from '../geo/locationGate';
import { readApiBaseUrl } from '../lib/backendConfig';
import { createLogger } from '../lib/logger';
import { sessionStore } from '../session';
import { ensureFreshTurn, startSessionUpkeep } from '../session/upkeep';
import { showLocationProblem } from '../ui/locationAlert';
import type { CallService, CallSimulator } from './CallService';
import { FakeCallService } from './FakeCallService';
import { SipCallService } from './SipCallService';
import { getCurrentPushToken, watchPushToken } from './pushToken';
import { readCallServiceMode } from './sipConfig';
import { startSystemCallBridge } from './systemCallBridge';

const log = createLogger('CallLayer');

/**
 * After the PBX rejects the SIP password, fetch the device at most this often to see
 * whether it changed (CLAUDE.md, CloudPBX rules: never hammer Kamailio with failures).
 */
const CREDENTIAL_RECOVERY_INTERVAL_MS = 60_000;

/**
 * Keeps the SIP service's credentials in step with the session: the session's when
 * signed in, none otherwise. Nothing is applied while the stored session is still
 * loading; register() waits for it.
 */
function followSession(sip: SipCallService): void {
  let signedInBefore: boolean | null = null;
  /** The JWT last handed to the native decline module; written only when it changes. */
  let declineToken: string | null | undefined;

  const apply = (): void => {
    const state = sessionStore.getSnapshot();
    if (state.status === 'loading') return;
    const signedIn = state.status === 'signedIn';
    if (signedIn !== signedInBefore) log.debug(signedIn ? 'SIP credentials from the session' : 'no session: no SIP credentials');
    signedInBefore = signedIn;
    sip.setConfig(signedIn ? state.session.device.sip : null);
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
  // Bangladesh-only rule for incoming calls, wherever Answer was tapped. The in-app
  // incoming screen checks first and explains; this also covers the lock screen and the
  // system call screen, where the app explains afterwards (src/geo/locationGate.ts).
  sip.setAnswerGate(async () => {
    const result = await checkLocationForCall();
    if (!result.ok) showLocationProblem(result.problem, () => {});
    return result.ok;
  });

  // The PBX rejected the SIP password (JsSIP already stopped after the second 401).
  // Fetch the device once, at most once a minute: if an admin reset the password, the
  // new one arrives through apply() and SipCallService retries once with it. Same
  // password: nothing changes and registration stays failed.
  let lastRecovery = 0;
  sip.setOnCredentialsRejected(() => {
    if (sessionStore.getSnapshot().status !== 'signedIn') return;
    const now = Date.now();
    if (now - lastRecovery < CREDENTIAL_RECOVERY_INTERVAL_MS) {
      log.debug('SIP password rejected again; not retrying (at most once a minute)');
      return;
    }
    lastRecovery = now;
    log.debug('SIP password rejected; fetching the device once in case it changed');
    sessionStore
      .refreshDevice()
      .catch((error: unknown) =>
        log.debug('device fetch after rejection failed', isApiError(error) ? { kind: error.kind } : { error: String(error) }),
      );
  });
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

/**
 * Signs out of this phone, in the order the CloudPBX needs (CLAUDE.md, "Backend API"):
 *
 *   1. End any call (sign-out ends the call first, CLAUDE.md call behaviour).
 *   2. `POST /portal/push-tokens/unregister`: the PBX stops pushing calls here.
 *      Un-REGISTER alone does not stop them.
 *   3. Un-REGISTER (Expires 0) and close the WebSocket.
 *   4. Forget the session and the decline JWT.
 *
 * Throws ApiError if step 2 fails for a reason worth retrying (no internet, server
 * error): the user stays signed in, because otherwise this phone would keep ringing
 * for an account it is signed out of. A refused token (`sessionExpired`) cannot
 * unregister anything and goes ahead with the rest.
 */
export async function signOut(): Promise<void> {
  const callState = layer.service.getSnapshot().callState;
  if (callState === 'calling' || callState === 'ringing' || callState === 'connected') {
    log.debug('sign-out: ending the call first');
    layer.service.hangUp();
  }

  const state = sessionStore.getSnapshot();
  if (state.status === 'signedIn') {
    const pushToken = getCurrentPushToken();
    if (pushToken === null) {
      log.debug('sign-out: no push token known; nothing to unregister');
    } else {
      try {
        await apiClient.unregisterPushToken(state.session.accessToken, pushToken);
        log.debug('sign-out: push token unregistered');
      } catch (error) {
        if (!isApiError(error) || error.kind !== 'sessionExpired') throw error;
        log.debug('sign-out: token already refused; pushes may continue until the server drops it');
      }
    }
  }

  layer.service.unregister();
  await sessionStore.clear();
  log.debug('signed out');
}

export type { CallService, CallSimulator } from './CallService';
export * from './types';
