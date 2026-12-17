/**
 * The session state for screens. Re-renders when the session changes (sign-in,
 * refresh, sign-out). The store itself lives outside React (src/session/index.ts).
 */
import { useSyncExternalStore } from 'react';

import { sessionStore } from './index';
import type { SessionState } from './SessionStore';

export function useSession(): SessionState {
  return useSyncExternalStore(sessionStore.subscribe, sessionStore.getSnapshot);
}
