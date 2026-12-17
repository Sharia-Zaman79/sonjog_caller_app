/**
 * The signed-in session: access token and device info (SIP credentials, TURN),
 * kept in expo-secure-store so they survive restarts and a push-woken cold start.
 *
 * Lives outside React, like the call service, because a push can wake a closed app
 * with no screen mounted (CLAUDE.md hard rule 8). Screens read it through
 * `subscribe` + `getSnapshot`.
 *
 * Never stored: the login password. It is sent once, in `signIn`, and dropped.
 *
 * Every operation that changes the session runs one at a time, in order, so a
 * refresh can never overwrite a newer sign-in or resurrect a cleared session.
 *
 * Policy from the backend developer (CLAUDE.md, "Backend API"):
 * - Refresh the token when more than 6 h have passed since the last refresh.
 * - Fetch the device again when TURN credentials are older than 11 h (they last 12 h).
 * - 401/403 (`sessionExpired`) from refresh or `/portal/*`: clear the session.
 */
import * as SecureStore from 'expo-secure-store';

import { type ApiClient, type ApiUser, type DeviceInfo, isApiError } from '../api/ApiClient';
import { createLogger } from '../lib/logger';

const log = createLogger('Session');

const REFRESH_AFTER_MS = 6 * 60 * 60 * 1000;
/** TURN lasts 12 h; fetch new credentials once less than 1 h is left (older than 11 h). */
const TURN_MARGIN_MS = 60 * 60 * 1000;
const STORAGE_VERSION = 1;

export interface Session {
  /** Secret: never log it. */
  readonly accessToken: string;
  /** Token expiry (ms since epoch), from the JWT; null if unreadable. */
  readonly expiresAt: number | null;
  /** When the token was issued or last refreshed (ms since epoch). */
  readonly refreshedAt: number;
  readonly user: ApiUser;
  /** Holds the SIP password: never log it. */
  readonly device: DeviceInfo;
  readonly deviceFetchedAt: number;
}

export type SessionState =
  | { readonly status: 'loading' }
  | { readonly status: 'signedOut' }
  | { readonly status: 'signedIn'; readonly session: Session };

type Listener = () => void;

const LOADING: SessionState = { status: 'loading' };
const SIGNED_OUT: SessionState = { status: 'signedOut' };

/** Days left on the token, for logs. */
function daysLeft(session: Session): number | null {
  return session.expiresAt === null ? null : Math.round((session.expiresAt - Date.now()) / 86_400_000);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Checks a stored session enough to trust it. Anything else (older format, a write cut
 * short) is thrown away and the user signs in again: safer than running half a session.
 */
function readStored(text: string): Session | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(data) || data.v !== STORAGE_VERSION) return null;
  const { accessToken, expiresAt, refreshedAt, user, device, deviceFetchedAt } = data;
  if (typeof accessToken !== 'string' || accessToken === '') return null;
  if (expiresAt !== null && typeof expiresAt !== 'number') return null;
  if (typeof refreshedAt !== 'number' || typeof deviceFetchedAt !== 'number') return null;
  if (!isObject(user) || typeof user.role !== 'string') return null;
  if (!isObject(device) || !isObject(device.sip)) return null;
  const sip = device.sip;
  const sipOk = ['server', 'domain', 'extension', 'password'].every(
    (key) => typeof sip[key] === 'string' && sip[key] !== '',
  );
  if (!sipOk || !Array.isArray(sip.iceServers) || typeof device.didNumber !== 'string') return null;
  return {
    accessToken,
    expiresAt,
    refreshedAt,
    user: user as unknown as ApiUser,
    device: device as unknown as DeviceInfo,
    deviceFetchedAt,
  };
}

export class SessionStore {
  private state: SessionState = LOADING;
  private readonly listeners = new Set<Listener>();
  private loading: Promise<void> | null = null;
  /** The tail of the operation queue: each change waits for the one before it. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly api: ApiClient,
    /** Secure-store key. Only letters, digits, `.`, `-` and `_` are allowed. */
    private readonly storageKey: string,
  ) {}

  getSnapshot = (): SessionState => this.state;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Reads the stored session once. Later calls return the same promise. Never rejects. */
  load(): Promise<void> {
    this.loading ??= this.run(async () => {
      let text: string | null = null;
      try {
        text = await SecureStore.getItemAsync(this.storageKey);
      } catch (error) {
        // Can happen after a restore from backup: the key that encrypted it is gone.
        log.debug('could not read the stored session; signing out', { error: String(error) });
        await this.deleteStored();
        this.setState(SIGNED_OUT);
        return;
      }
      if (text === null) {
        log.debug('no stored session');
        this.setState(SIGNED_OUT);
        return;
      }
      const session = readStored(text);
      if (session === null) {
        log.debug('stored session unreadable; discarding it');
        await this.deleteStored();
        this.setState(SIGNED_OUT);
        return;
      }
      if (session.expiresAt !== null && session.expiresAt <= Date.now()) {
        log.debug('stored token has expired; signing out');
        await this.deleteStored();
        this.setState(SIGNED_OUT);
        return;
      }
      log.debug('session restored', { did: session.device.didNumber, tokenDaysLeft: daysLeft(session) });
      this.setState({ status: 'signedIn', session });
    });
    return this.loading;
  }

  /**
   * Signs in and fetches the device, then stores both. Throws ApiError on a refused
   * sign-in or a failed request; the session is unchanged then.
   */
  signIn(identifier: string, password: string): Promise<void> {
    // Queue the stored-session read first (if not done yet), so it cannot overwrite this
    // sign-in. Never `await this.load()` inside `run`: it would wait for itself.
    void this.load();
    return this.run(async () => {
      const auth = await this.api.login(identifier, password);
      const device = await this.api.getDevice(auth.accessToken);
      const now = Date.now();
      const session: Session = {
        accessToken: auth.accessToken,
        expiresAt: auth.expiresAt,
        refreshedAt: now,
        user: auth.user,
        device,
        deviceFetchedAt: now,
      };
      await this.store(session);
      log.debug('signed in', { did: device.didNumber, tokenDaysLeft: daysLeft(session) });
      this.setState({ status: 'signedIn', session });
    });
  }

  /** True when the token should be refreshed (more than 6 h since the last time). */
  isRefreshDue(now = Date.now()): boolean {
    const s = this.state;
    return s.status === 'signedIn' && now - s.session.refreshedAt > REFRESH_AFTER_MS;
  }

  /** True when TURN credentials have less than 1 h left, so the device should be fetched. */
  isDeviceStale(now = Date.now()): boolean {
    const s = this.state;
    if (s.status !== 'signedIn') return false;
    const turn = s.session.device.turnExpiresAt;
    return turn !== null && turn - now < TURN_MARGIN_MS;
  }

  /** Refreshes the token if due. On `sessionExpired` the session is cleared, then the error rethrown. */
  refreshIfDue(): Promise<void> {
    void this.load();
    return this.run(async () => {
      if (!this.isRefreshDue()) return;
      const before = this.signedIn();
      if (before === null) return;
      const auth = await this.guard(this.api.refresh(before.accessToken));
      const session: Session = { ...before, accessToken: auth.accessToken, expiresAt: auth.expiresAt, user: auth.user, refreshedAt: Date.now() };
      await this.store(session);
      log.debug('token refreshed', { tokenDaysLeft: daysLeft(session) });
      this.setState({ status: 'signedIn', session });
    });
  }

  /** Fetches the device again (new TURN credentials, changed SIP password). Same error rule. */
  refreshDevice(): Promise<void> {
    void this.load();
    return this.run(async () => {
      const before = this.signedIn();
      if (before === null) return;
      const device = await this.guard(this.api.getDevice(before.accessToken));
      const session: Session = { ...before, device, deviceFetchedAt: Date.now() };
      await this.store(session);
      log.debug('device refreshed', { did: device.didNumber, iceServers: device.sip.iceServers.length });
      this.setState({ status: 'signedIn', session });
    });
  }

  /**
   * Forgets the session on this phone. Only the local part of sign-out: the full order
   * (push-token unregister, un-REGISTER, close, clear) is login step 6.
   */
  clear(): Promise<void> {
    void this.load();
    return this.run(async () => {
      await this.deleteStored();
      if (this.state.status !== 'signedOut') log.debug('session cleared');
      this.setState(SIGNED_OUT);
    });
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  /** Queues an operation behind the previous one. A failure does not block later ones. */
  private run<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private signedIn(): Session | null {
    return this.state.status === 'signedIn' ? this.state.session : null;
  }

  /** The server refused the token: the session is over. Clears it, then rethrows. */
  private async guard<T>(request: Promise<T>): Promise<T> {
    try {
      return await request;
    } catch (error) {
      if (isApiError(error) && error.kind === 'sessionExpired') {
        log.debug('server refused the token; clearing the session', { status: error.status });
        await this.deleteStored();
        this.setState(SIGNED_OUT);
      }
      throw error;
    }
  }

  private async store(session: Session): Promise<void> {
    const data = { v: STORAGE_VERSION, ...session };
    await SecureStore.setItemAsync(this.storageKey, JSON.stringify(data), {
      // iOS (later phase): readable after the first unlock, so a push-woken app on a
      // locked phone can still register. Android ignores this option.
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
  }

  private async deleteStored(): Promise<void> {
    try {
      await SecureStore.deleteItemAsync(this.storageKey);
    } catch (error) {
      log.debug('could not delete the stored session', { error: String(error) });
    }
  }

  private setState(next: SessionState): void {
    if (next === this.state) return;
    this.state = next;
    this.listeners.forEach((listener) => listener());
  }
}
