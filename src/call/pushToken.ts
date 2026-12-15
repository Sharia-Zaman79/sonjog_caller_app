/**
 * Device push token (FCM on Android), read through expo-callkit-telecom.
 *
 * The PBX wakes a closed app by sending a push to this token. On Sonjog's CloudPBX,
 * Kamailio takes the token from the REGISTER Contact (RFC 8599 `pn-prid`), so the
 * SIP layer reads it from here (src/call/index.ts wires it to SipCallService).
 *
 * Started from index.ts, outside React, because it must also run when a push wakes
 * a closed app and no screen has mounted (CLAUDE.md hard rule 8).
 *
 * Tokens rotate (reinstall, data clear, restore) and a stale one fails silently,
 * so the latest value always wins and `undefined` from the listener means
 * "no valid token".
 */
import { addVoIPPushTokenUpdatedListener, getVoIPPushToken, registerVoIPPush } from 'expo-callkit-telecom';

import { createLogger } from '../lib/logger';

const log = createLogger('PushToken');

let currentToken: string | null = null;
let started = false;
const listeners = new Set<(token: string | null) => void>();

/** Shows enough of a token to compare it by eye, without printing the whole value. */
function describe(token: string): string {
  return `${token.slice(0, 8)}…${token.slice(-6)} (${token.length} chars)`;
}

function setToken(token: string | null, source: string): void {
  if (token) log.debug(`token from ${source}: ${describe(token)}`);
  else log.debug(`no valid token (${source})`);
  if (token === currentToken) return;
  currentToken = token;
  listeners.forEach((listener) => listener(token));
}

/** Registers for push and keeps the latest token. Safe to call more than once. */
export function startPushTokenWatch(): void {
  if (started) return;
  started = true;
  try {
    addVoIPPushTokenUpdatedListener((event) => setToken(event.token ?? null, 'update'));
    registerVoIPPush();
    const existing = getVoIPPushToken();
    if (existing) setToken(existing.token, `register (${existing.type})`);
    else log.debug('registered; waiting for token');
  } catch (error) {
    // Never let a push setup failure stop the app from starting.
    log.debug('push registration failed', { error: String(error) });
  }
}

/** The latest FCM token, or null if none is known yet. */
export function getCurrentPushToken(): string | null {
  return currentToken;
}

/**
 * Calls `listener` with the current token now and with every change after.
 * Returns a function that stops the calls.
 */
export function watchPushToken(listener: (token: string | null) => void): () => void {
  listeners.add(listener);
  listener(currentToken);
  return () => {
    listeners.delete(listener);
  };
}
