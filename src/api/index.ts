/**
 * The one place that decides which backend client the app uses.
 *
 * Follows the call layer's mode (`EXPO_PUBLIC_CALL_SERVICE`, see src/call/index.ts):
 *   fake  FakeApiClient with sample accounts, pairs with FakeCallService
 *   sip   HttpApiClient against `EXPO_PUBLIC_API_BASE_URL`
 *
 * Nothing imports this yet; the session store (login step 3) will.
 */
import { readCallServiceMode } from '../call/sipConfig';
import { readApiBaseUrl } from '../lib/backendConfig';
import type { ApiClient } from './ApiClient';
import { FakeApiClient } from './FakeApiClient';
import { HttpApiClient } from './HttpApiClient';

function createApiClient(): ApiClient {
  if (readCallServiceMode() !== 'sip') return new FakeApiClient();
  const baseUrl = readApiBaseUrl();
  if (baseUrl === null) {
    throw new Error('EXPO_PUBLIC_API_BASE_URL is missing in .env.local. See .env.example.');
  }
  return new HttpApiClient(baseUrl);
}

export const apiClient: ApiClient = createApiClient();

export { ApiError, isApiError } from './ApiClient';
export type { ApiClient, ApiErrorKind, ApiUser, AuthResult, DeviceInfo } from './ApiClient';
