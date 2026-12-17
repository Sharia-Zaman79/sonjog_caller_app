/**
 * Turns backend JSON into the app's types, checking every field it relies on.
 *
 * A missing or wrongly typed field throws `ApiError('unexpected')` naming the field,
 * never its value: these responses hold the SIP password and the access token.
 *
 * Kept apart from HttpApiClient so the shape of the backend's answers lives in one file.
 */
import type { IceServer } from '../call/sipConfig';
import { ApiError, type ApiUser, type AuthResult, type DeviceInfo } from './ApiClient';

type Json = Record<string, unknown>;

function fail(what: string): never {
  throw new ApiError('unexpected', null, `Unreadable response: ${what}`);
}

function asObject(value: unknown, what: string): Json {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(`${what} is not an object`);
  return value as Json;
}

function requireString(obj: Json, key: string): string {
  const value = obj[key];
  if (typeof value !== 'string' || value.trim() === '') fail(`"${key}" missing or empty`);
  return value.trim();
}

function optionalString(obj: Json, key: string): string | null {
  const value = obj[key];
  if (value === undefined || value === null) return null;
  if (typeof value === 'number') return String(value);
  if (typeof value !== 'string') fail(`"${key}" is not a string`);
  return value;
}

/** Ids may arrive as numbers or strings; the app only compares them. */
function requireId(obj: Json, key: string): string {
  const value = obj[key];
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'string' && value !== '') return value;
  fail(`"${key}" missing`);
}

/** Money may arrive as a number or a decimal string. */
function optionalNumber(obj: Json, key: string): number | null {
  const value = obj[key];
  if (value === undefined || value === null) return null;
  const n = typeof value === 'string' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) fail(`"${key}" is not a number`);
  return n;
}

/**
 * Reads `exp` from a JWT without verifying it. The app cannot verify the signature and
 * does not need to: the server does. This is only to know when to refresh.
 */
export function readJwtExpiry(token: string): number | null {
  const payload = token.split('.')[1];
  if (payload === undefined || typeof globalThis.atob !== 'function') return null;
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const claims: unknown = JSON.parse(globalThis.atob(padded));
    const exp = (claims as Json | null)?.exp;
    return typeof exp === 'number' && Number.isFinite(exp) ? exp * 1000 : null;
  } catch {
    return null;
  }
}

function parseUser(value: unknown): ApiUser {
  const user = asObject(value, '"user"');
  const isActive = user.is_active;
  return {
    id: requireId(user, 'id'),
    role: requireString(user, 'role'),
    accountId: optionalString(user, 'account_id'),
    virtualNumberId: optionalString(user, 'virtual_number_id'),
    // Absent means active: a disabled account is refused with 403 before this point.
    isActive: isActive === undefined ? true : isActive === true,
  };
}

/**
 * `POST /auth/login` and `/auth/refresh`. Refuses any role but SUBSCRIBER, as the
 * developer asked: staff and admin accounts can also sign in to the portal.
 */
export function parseAuthResult(body: unknown): AuthResult {
  const obj = asObject(body, 'body');
  const accessToken = requireString(obj, 'access_token');
  const user = parseUser(obj.user);
  if (user.role !== 'SUBSCRIBER') {
    throw new ApiError('notSubscriber', null, `Role ${user.role} cannot use the app`);
  }
  return { accessToken, expiresAt: readJwtExpiry(accessToken), user };
}

function parseIceServer(value: unknown, index: number): IceServer {
  const obj = asObject(value, `ice_servers[${index}]`);
  const urls = obj.urls;
  const urlsOk =
    (typeof urls === 'string' && urls !== '') ||
    (Array.isArray(urls) && urls.length > 0 && urls.every((u) => typeof u === 'string' && u !== ''));
  if (!urlsOk) fail(`ice_servers[${index}].urls missing`);
  const username = optionalString(obj, 'username');
  const credential = optionalString(obj, 'credential');
  return {
    urls: urls as string | string[],
    ...(username !== null ? { username } : {}),
    ...(credential !== null ? { credential } : {}),
  };
}

function isTurn(server: IceServer): boolean {
  const urls = typeof server.urls === 'string' ? [server.urls] : server.urls;
  return urls.some((u) => /^turns?:/i.test(u));
}

/**
 * TURN REST credentials carry their expiry as `<unix seconds>:<user>` in the
 * username. Returns the earliest expiry among the TURN servers, or null if none.
 */
function turnExpiry(servers: readonly IceServer[]): number | null {
  let earliest: number | null = null;
  for (const server of servers) {
    if (!isTurn(server) || server.username === undefined) continue;
    const seconds = Number(server.username.split(':')[0]);
    if (!Number.isFinite(seconds) || seconds <= 0) continue;
    const ms = seconds * 1000;
    if (earliest === null || ms < earliest) earliest = ms;
  }
  return earliest;
}

/** `GET /portal/device`. */
export function parseDeviceInfo(body: unknown): DeviceInfo {
  const obj = asObject(body, 'body');
  const wssUrl = requireString(obj, 'wss_url');
  if (!/^wss:\/\//.test(wssUrl)) fail('"wss_url" is not wss://');

  const rawIce = obj.ice_servers;
  if (rawIce !== undefined && rawIce !== null && !Array.isArray(rawIce)) fail('"ice_servers" is not a list');
  const iceServers = (Array.isArray(rawIce) ? rawIce : []).map(parseIceServer);

  const ringTimeout = optionalNumber(obj, 'ring_timeout_sec');

  return {
    didNumber: requireString(obj, 'did_number'),
    displayName: optionalString(obj, 'display_name') ?? '',
    sip: {
      server: wssUrl,
      domain: requireString(obj, 'sip_domain'),
      extension: requireString(obj, 'sip_username'),
      password: requireString(obj, 'sip_password'),
      iceServers,
    },
    // 25 s is the CloudPBX value today (CLAUDE.md, "Ring timing").
    ringTimeoutSec: ringTimeout !== null && ringTimeout > 0 ? ringTimeout : 25,
    accountStatus: optionalString(obj, 'account_status') ?? '',
    effectiveBalance: optionalNumber(obj, 'effective_balance'),
    turnExpiresAt: turnExpiry(iceServers),
  };
}
