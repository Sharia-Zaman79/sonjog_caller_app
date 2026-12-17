/**
 * Keeps the stored session fresh, following the backend developer's advice
 * (CLAUDE.md, "Backend API"):
 *
 * - Every cold start: refresh the token if due (> 6 h), and fetch the device again.
 *   The cached credentials are used to register at once; this runs alongside, so a
 *   push-woken app never waits for the network before it can register.
 * - App back in the foreground: refresh the token if due; fetch the device if TURN
 *   has less than 1 h left.
 * - Before a call: fetch the device if TURN has less than 1 h left (`ensureFreshTurn`).
 *
 * A refused token (`sessionExpired`) clears the session inside the store; the call
 * layer then unregisters and the root route shows sign-in. Network failures are
 * ignored: the cached session keeps working until the next chance.
 */
import { AppState } from 'react-native';

import { isApiError } from '../api/ApiClient';
import { createLogger } from '../lib/logger';
import { sessionStore } from './index';

const log = createLogger('SessionUpkeep');

/** Longest a call waits for new TURN credentials before going ahead with the old ones. */
const TURN_WAIT_MS = 3_000;

let started = false;
let deviceInFlight: Promise<void> | null = null;

function describe(error: unknown): Record<string, unknown> {
  return isApiError(error) ? { kind: error.kind, status: error.status } : { error: String(error) };
}

/** One device fetch at a time: callers arriving meanwhile share it. Never rejects. */
function refreshDeviceOnce(why: string): Promise<void> {
  deviceInFlight ??= sessionStore
    .refreshDevice()
    .catch((error: unknown) => log.debug(`device refresh failed (${why})`, describe(error)))
    .finally(() => {
      deviceInFlight = null;
    });
  return deviceInFlight;
}

function refreshTokenIfDue(why: string): Promise<void> {
  return sessionStore
    .refreshIfDue()
    .catch((error: unknown) => log.debug(`token refresh failed (${why})`, describe(error)));
}

/** Starts the cold-start check and the foreground listener. Safe to call more than once. */
export function startSessionUpkeep(): void {
  if (started) return;
  started = true;

  void sessionStore.load().then(async () => {
    if (sessionStore.getSnapshot().status !== 'signedIn') return;
    log.debug('cold start: checking token and device');
    await refreshTokenIfDue('start');
    await refreshDeviceOnce('start');
  });

  AppState.addEventListener('change', (state) => {
    if (state !== 'active' || sessionStore.getSnapshot().status !== 'signedIn') return;
    void refreshTokenIfDue('foreground').then(() => {
      if (sessionStore.isDeviceStale()) return refreshDeviceOnce('foreground');
    });
  });
}

/**
 * Before a call: fetch new TURN credentials if the current ones are nearly expired.
 * Waits at most a few seconds, then lets the call go ahead with what it has (STUN
 * and a direct path may still work). Never rejects.
 */
export async function ensureFreshTurn(): Promise<void> {
  if (!sessionStore.isDeviceStale()) return;
  log.debug('TURN credentials nearly expired; fetching new ones before the call');
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, TURN_WAIT_MS);
  });
  await Promise.race([refreshDeviceOnce('call'), timeout]);
  clearTimeout(timer);
}
