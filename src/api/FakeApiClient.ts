/**
 * ApiClient with sample data, so the sign-in flow can be built and shown without the
 * backend (CLAUDE.md hard rule 4). Pairs with FakeCallService: its SIP details point
 * nowhere and are never used to register.
 *
 * Sample sign-in: identifier `09600000000` or `demo@example.com`, password `demo1234`.
 * Identifier `09600000001` gives "account disabled"; anything else, "invalid credentials".
 * None of these are real accounts.
 */
import { ApiError, type ApiClient, type AuthResult, type DeviceInfo } from './ApiClient';

const SAMPLE_DID = '09600000000';
const SAMPLE_EMAIL = 'demo@example.com';
const DISABLED_DID = '09600000001';
const SAMPLE_PASSWORD = 'demo1234';
const SAMPLE_TOKEN_PREFIX = 'fake-token-';

/** Roughly what a request takes on mobile data, so loading states are visible. */
const LATENCY_MS = 700;
const TOKEN_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
const TURN_LIFETIME_MS = 12 * 60 * 60 * 1000;

function delay(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, LATENCY_MS));
}

function issueToken(): AuthResult {
  return {
    accessToken: `${SAMPLE_TOKEN_PREFIX}${Date.now()}`,
    expiresAt: Date.now() + TOKEN_LIFETIME_MS,
    user: { id: '1', role: 'SUBSCRIBER', accountId: '1', virtualNumberId: '1', isActive: true },
  };
}

function requireSampleToken(accessToken: string): void {
  if (!accessToken.startsWith(SAMPLE_TOKEN_PREFIX)) {
    throw new ApiError('sessionExpired', 401, 'Not a sample token');
  }
}

export class FakeApiClient implements ApiClient {
  async login(identifier: string, password: string): Promise<AuthResult> {
    await delay();
    const id = identifier.trim();
    if (id === DISABLED_DID) throw new ApiError('accountDisabled', 403, 'Portal account is disabled');
    if ((id === SAMPLE_DID || id === SAMPLE_EMAIL) && password === SAMPLE_PASSWORD) return issueToken();
    throw new ApiError('invalidCredentials', 401, 'Invalid credentials');
  }

  async refresh(accessToken: string): Promise<AuthResult> {
    await delay();
    requireSampleToken(accessToken);
    return issueToken();
  }

  async getDevice(accessToken: string): Promise<DeviceInfo> {
    await delay();
    requireSampleToken(accessToken);
    const turnExpiresAt = Date.now() + TURN_LIFETIME_MS;
    return {
      didNumber: SAMPLE_DID,
      displayName: 'Demo User',
      sip: {
        // `.invalid` is reserved and never resolves (RFC 2606).
        server: 'wss://pbx.example.invalid/ws',
        domain: 'pbx.example.invalid',
        extension: 'usr_demo0000',
        password: 'not-a-real-password',
        iceServers: [{ urls: 'stun:pbx.example.invalid:3478' }],
      },
      ringTimeoutSec: 25,
      accountStatus: 'ACTIVE',
      effectiveBalance: 100,
      turnExpiresAt,
    };
  }

  async unregisterPushToken(accessToken: string): Promise<void> {
    await delay();
    requireSampleToken(accessToken);
  }
}
