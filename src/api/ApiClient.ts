/**
 * Sonjog's backend, as the app sees it (CLAUDE.md hard rule 4).
 *
 * Screens and the session code depend on this interface only. `HttpApiClient` talks
 * to the real backend; `FakeApiClient` returns sample data so the sign-in flow can be
 * built and shown without the server. `src/api/index.ts` picks one.
 *
 * The client is stateless: the caller passes the access token on each request. The
 * session store (login step 3) owns the token, so there is exactly one copy of it.
 *
 * Endpoints and their meaning: CLAUDE.md, "Backend API (developer's answers,
 * 2026-12-17)".
 */
import type { IceServer, SipConfig } from '../call/sipConfig';

/** The signed-in portal user, as `POST /auth/login` and `/auth/refresh` return it. */
export interface ApiUser {
  readonly id: string;
  /** Always `SUBSCRIBER` here: any other role is refused at sign-in. */
  readonly role: string;
  readonly accountId: string | null;
  readonly virtualNumberId: string | null;
  readonly isActive: boolean;
}

/** A successful sign-in or token refresh. */
export interface AuthResult {
  /** The JWT to send as `Authorization: Bearer …`. Secret: never log it. */
  readonly accessToken: string;
  /** When the token expires (ms since epoch), from the JWT's `exp`; null if unreadable. */
  readonly expiresAt: number | null;
  readonly user: ApiUser;
}

/** What `GET /portal/device` returns: everything needed to register and call. */
export interface DeviceInfo {
  /** The user's own number (DID), in the form the backend stores it. */
  readonly didNumber: string;
  readonly displayName: string;
  /** Ready for SipCallService. `extension` is the SIP username (`usr_…`), not the DID. */
  readonly sip: SipConfig;
  /** How long the PBX holds a pushed call for this phone to register. */
  readonly ringTimeoutSec: number;
  readonly accountStatus: string;
  /** Prepaid balance; null if the backend sent none. Display only, never trusted. */
  readonly effectiveBalance: number | null;
  /**
   * When the TURN credentials stop working (ms since epoch), from the Unix time before
   * `:` in the TURN username; null if there is no TURN server. They last 12 h, so the
   * device is fetched again before a call once they are older than 11 h.
   */
  readonly turnExpiresAt: number | null;
}

/**
 * Why a request failed. Each kind leads to a different reaction, so screens switch on
 * the kind and never on HTTP status codes.
 *
 * - `invalidCredentials` sign-in: wrong identifier or password (401)
 * - `accountDisabled`    sign-in: the portal account is disabled (403)
 * - `notSubscriber`      sign-in: the account is not a subscriber (staff, admin)
 * - `sessionExpired`     the token was refused (401/403 from `/portal/*` or refresh):
 *                        unregister SIP, clear the session, show sign-in
 * - `badRequest`         the server rejected the request body (422): a bug in the app
 * - `network`            no connection, DNS failure, connection reset
 * - `timeout`            no answer in time
 * - `server`             5xx: try again later
 * - `unexpected`         any other status, or a response the app cannot read
 */
export type ApiErrorKind =
  | 'invalidCredentials'
  | 'accountDisabled'
  | 'notSubscriber'
  | 'sessionExpired'
  | 'badRequest'
  | 'network'
  | 'timeout'
  | 'server'
  | 'unexpected';

export class ApiError extends Error {
  constructor(
    readonly kind: ApiErrorKind,
    /** HTTP status, or null when no response arrived. */
    readonly status: number | null,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export interface ApiClient {
  /**
   * `POST /auth/login`. `identifier` is an email or the DID exactly as the backend
   * stores it (no normalisation on the server). The password is sent once and never
   * stored on the phone.
   */
  login(identifier: string, password: string): Promise<AuthResult>;

  /** `POST /auth/refresh`: a new 30-day token for a still-valid one. */
  refresh(accessToken: string): Promise<AuthResult>;

  /** `GET /portal/device`: SIP credentials, TURN servers and account state. */
  getDevice(accessToken: string): Promise<DeviceInfo>;

  /**
   * `POST /portal/push-tokens/unregister`: stops the PBX pushing calls to this phone.
   * First step of sign-out; un-REGISTER alone does not stop pushes.
   */
  unregisterPushToken(accessToken: string, pushToken: string): Promise<void>;
}

export type { IceServer };
