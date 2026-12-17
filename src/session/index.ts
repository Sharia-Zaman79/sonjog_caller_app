/**
 * The app's one session store. Created at module level, outside React, so the call
 * layer can read it on a push-woken cold start (CLAUDE.md hard rule 8).
 *
 * Uses the same backend client as the rest of the app: FakeApiClient with the fake
 * call service, HttpApiClient with the real one (src/api/index.ts).
 */
import { apiClient } from '../api';
import { SessionStore } from './SessionStore';

export const sessionStore = new SessionStore(apiClient, 'sonjog.session.v1');

// Start reading the stored session at once, in every mode: the root route shows
// nothing until it is known. Safe to call again; it reads only once.
void sessionStore.load();

export type { Session, SessionState } from './SessionStore';
