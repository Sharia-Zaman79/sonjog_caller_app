/**
 * TEMPORARY (login step 1): proves expo-secure-store works on the phone before the
 * session code depends on it. Writes a dummy value, reads it back, deletes it, and logs
 * only whether that worked. No real data. Remove in step 3, with its call in index.ts.
 */
import * as SecureStore from 'expo-secure-store';

import { createLogger } from './logger';

const log = createLogger('SecureStoreCheck');
const KEY = 'sonjog.selfCheck';

export async function runSecureStoreCheck(): Promise<void> {
  try {
    const value = `check-${Date.now()}`;
    await SecureStore.setItemAsync(KEY, value);
    const readBack = await SecureStore.getItemAsync(KEY);
    await SecureStore.deleteItemAsync(KEY);
    const afterDelete = await SecureStore.getItemAsync(KEY);
    log.debug('result', { roundTrip: readBack === value, deleted: afterDelete === null });
  } catch (error) {
    log.debug('failed', { error: String(error) });
  }
}
