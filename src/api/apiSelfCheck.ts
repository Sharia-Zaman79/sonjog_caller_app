/**
 * TEMPORARY (login step 2): checks the API client on the phone, without a password.
 * Remove in step 3 together with its call in src/call/index.ts.
 *
 * 1. FakeApiClient: sample sign-in, device, wrong password.
 * 2. HttpApiClient: `GET /portal/device` with a made-up token. Read-only, no sign-in
 *    attempt, touches no account. Expected: 401/403 → `sessionExpired`.
 */
import { readApiBaseUrl } from '../lib/backendConfig';
import { createLogger } from '../lib/logger';
import { isApiError } from './ApiClient';
import { FakeApiClient } from './FakeApiClient';
import { HttpApiClient } from './HttpApiClient';

const log = createLogger('ApiSelfCheck');

function describeError(error: unknown): Record<string, unknown> {
  return isApiError(error) ? { kind: error.kind, status: error.status, detail: error.message } : { error: String(error) };
}

export async function runApiSelfCheck(): Promise<void> {
  try {
    const fake = new FakeApiClient();
    const auth = await fake.login('09600000000', 'demo1234');
    const device = await fake.getDevice(auth.accessToken);
    let wrongPassword: Record<string, unknown> = { kind: 'none' };
    try {
      await fake.login('09600000000', 'wrong');
    } catch (error) {
      wrongPassword = describeError(error);
    }
    log.debug('fake', {
      role: auth.user.role,
      tokenExpiresInDays: auth.expiresAt === null ? null : Math.round((auth.expiresAt - Date.now()) / 86_400_000),
      did: device.didNumber,
      wrongPassword: wrongPassword.kind,
    });
  } catch (error) {
    log.debug('fake failed', describeError(error));
  }

  const baseUrl = readApiBaseUrl();
  if (baseUrl === null) {
    log.debug('http skipped: EXPO_PUBLIC_API_BASE_URL not set');
    return;
  }
  try {
    await new HttpApiClient(baseUrl).getDevice('not-a-real-token');
    log.debug('http: unexpected success with a made-up token');
  } catch (error) {
    log.debug('http', describeError(error));
  }
}
