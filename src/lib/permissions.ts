/**
 * Runtime permissions the app needs to make and receive calls.
 *
 * Asked when the dial pad first opens, so the dialog never appears in the middle of a
 * call: answering from the lock screen must not stop for a permission prompt.
 *
 * Each request is shared while it is open, so two callers (the dial pad and the call
 * layer answering a call) never show two dialogs at once.
 */
import { PermissionsAndroid, Platform } from 'react-native';

import { createLogger } from './logger';

const log = createLogger('Permissions');

let microphoneRequest: Promise<boolean> | null = null;

/**
 * True when the app may use the microphone, asking the user if it has not decided yet.
 * iOS asks by itself the first time the microphone opens.
 */
export function ensureMicrophonePermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return Promise.resolve(true);
  if (microphoneRequest !== null) return microphoneRequest;
  microphoneRequest = (async () => {
    const permission = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
    try {
      if (await PermissionsAndroid.check(permission)) return true;
      const result = await PermissionsAndroid.request(permission);
      log.debug('microphone', { result });
      return result === PermissionsAndroid.RESULTS.GRANTED;
    } catch (error) {
      log.debug('microphone request failed', { error: String(error) });
      return false;
    } finally {
      microphoneRequest = null;
    }
  })();
  return microphoneRequest;
}
