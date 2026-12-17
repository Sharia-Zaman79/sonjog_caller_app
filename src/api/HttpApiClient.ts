/**
 * ApiClient over HTTPS, against Sonjog's backend (CloudPBX today, base
 * `https://cloudpbx.sonjog.net/api/v1` from `.env.local`; see src/lib/backendConfig.ts).
 *
 * Logs method, path, status and duration in debug builds. Never logs request or
 * response bodies, headers, tokens or passwords.
 */
import { createLogger } from '../lib/logger';
import { ApiError, type ApiClient, type AuthResult, type DeviceInfo } from './ApiClient';
import { parseAuthResult, parseDeviceInfo } from './parse';

const log = createLogger('Api');

/** Long enough for a slow mobile network; short enough that a sign-in button does not hang. */
const REQUEST_TIMEOUT_MS = 15_000;

/** Which endpoint group a request belongs to; decides what a 401/403 means. */
type Endpoint = 'login' | 'session';

interface Request {
  readonly method: 'GET' | 'POST';
  readonly path: string;
  readonly endpoint: Endpoint;
  readonly accessToken?: string;
  readonly body?: Record<string, unknown>;
}

export class HttpApiClient implements ApiClient {
  private readonly baseUrl: string;

  constructor(baseUrl: string) {
    // Credentials travel in these requests: plain http is never acceptable.
    if (!/^https:\/\//.test(baseUrl)) {
      throw new Error(`The API base URL must start with https://, not "${baseUrl}".`);
    }
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  async login(identifier: string, password: string): Promise<AuthResult> {
    const body = await this.send({
      method: 'POST',
      path: '/auth/login',
      endpoint: 'login',
      body: { identifier: identifier.trim(), password },
    });
    return parseAuthResult(body);
  }

  async refresh(accessToken: string): Promise<AuthResult> {
    const body = await this.send({ method: 'POST', path: '/auth/refresh', endpoint: 'session', accessToken });
    return parseAuthResult(body);
  }

  async getDevice(accessToken: string): Promise<DeviceInfo> {
    const body = await this.send({ method: 'GET', path: '/portal/device', endpoint: 'session', accessToken });
    return parseDeviceInfo(body);
  }

  async unregisterPushToken(accessToken: string, pushToken: string): Promise<void> {
    await this.send({
      method: 'POST',
      path: '/portal/push-tokens/unregister',
      endpoint: 'session',
      accessToken,
      body: { push_token: pushToken },
    });
  }

  /** Sends one request and returns the parsed JSON body, or throws ApiError. */
  private async send(request: Request): Promise<unknown> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (request.body !== undefined) headers['Content-Type'] = 'application/json';
    if (request.accessToken !== undefined) headers.Authorization = `Bearer ${request.accessToken}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const started = Date.now();
    const label = `${request.method} ${request.path}`;

    let response: Response;
    try {
      response = await fetch(this.baseUrl + request.path, {
        method: request.method,
        headers,
        body: request.body !== undefined ? JSON.stringify(request.body) : undefined,
        signal: controller.signal,
      });
    } catch (error) {
      const timedOut = controller.signal.aborted;
      log.debug(`${label} → ${timedOut ? 'timeout' : 'network error'}`, {
        ms: Date.now() - started,
        ...(timedOut ? {} : { error: String(error) }),
      });
      throw timedOut
        ? new ApiError('timeout', null, `No answer from the server within ${REQUEST_TIMEOUT_MS / 1000} s`)
        : new ApiError('network', null, 'Could not reach the server');
    } finally {
      clearTimeout(timer);
    }

    const text = await response.text().catch(() => '');
    log.debug(`${label} → ${response.status}`, { ms: Date.now() - started });

    if (response.ok) {
      if (text === '') return null;
      try {
        return JSON.parse(text) as unknown;
      } catch {
        throw new ApiError('unexpected', response.status, 'The server sent a response that is not JSON');
      }
    }
    throw toApiError(request.endpoint, response.status, text);
  }
}

/** FastAPI explains a refusal in `detail`; server text, safe to keep in the message. */
function detailOf(text: string): string {
  try {
    const detail = (JSON.parse(text) as { detail?: unknown } | null)?.detail;
    if (typeof detail === 'string') return detail;
    if (detail !== undefined) return JSON.stringify(detail).slice(0, 200);
  } catch {
    // Not JSON (a proxy error page, for example).
  }
  return text.slice(0, 200);
}

function toApiError(endpoint: Endpoint, status: number, text: string): ApiError {
  const detail = detailOf(text);
  if (endpoint === 'login') {
    if (status === 401) return new ApiError('invalidCredentials', status, detail);
    if (status === 403) return new ApiError('accountDisabled', status, detail);
  } else if (status === 401 || status === 403) {
    return new ApiError('sessionExpired', status, detail);
  }
  if (status === 422) return new ApiError('badRequest', status, detail);
  if (status >= 500) return new ApiError('server', status, detail);
  return new ApiError('unexpected', status, detail);
}
