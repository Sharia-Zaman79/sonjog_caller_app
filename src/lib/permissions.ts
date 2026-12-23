/**
 * Runtime permissions the app needs to make and receive calls.
 *
 * Asked when the dial pad first opens, so the dialog never appears in the middle of a
 * call: answering from the lock screen must not stop for a permission prompt.
 *
 * Each request is shared while it is open, so two callers (the dial pad and the call
 * layer answering a call) never show two dialogs at once.
 */
import { PermissionsAndroid, Platform, type Permission } from 'react-native';

import { ensureLocationPermission, logLocationCheck } from '../geo/location';
import { createLogger } from './logger';

const log = createLogger('Permissions');

/** Android 13 (API 33): the first version where notifications need a runtime permission. */
export const NOTIFICATION_PERMISSION_SINCE_API = 33;

const openRequests = new Map<Permission, Promise<boolean>>();

/** Checks an Android runtime permission and asks for it if needed, sharing an open request. */
function ensureAndroidPermission(permission: Permission, name: string): Promise<boolean> {
  const open = openRequests.get(permission);
  if (open !== undefined) return open;
  const request = (async () => {
    try {
      if (await PermissionsAndroid.check(permission)) return true;
      const result = await PermissionsAndroid.request(permission);
      log.debug(name, { result });
      return result === PermissionsAndroid.RESULTS.GRANTED;
    } catch (error) {
      log.debug(`${name} request failed`, { error: String(error) });
      return false;
    } finally {
      openRequests.delete(permission);
    }
  })();
  openRequests.set(permission, request);
  return request;
}

/**
 * True when the app may use the microphone, asking the user if it has not decided yet.
 * iOS asks by itself the first time the microphone opens.
 */
export function ensureMicrophonePermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return Promise.resolve(true);
  return ensureAndroidPermission(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, 'microphone');
}

/**
 * True when the app may show notifications, asking the user if it has not decided yet.
 *
 * On Android 13+ the incoming-call notification, and with it the call over the lock
 * screen, is not shown at all without this permission, and nothing reports an error.
 * Older Android versions grant it at install. iOS is handled with VoIP push later.
 */
export function ensureNotificationPermission(): Promise<boolean> {
  if (Platform.OS !== 'android' || Platform.Version < NOTIFICATION_PERMISSION_SINCE_API) {
    return Promise.resolve(true);
  }
  return ensureAndroidPermission(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS, 'notifications');
}

/** Android 12 (API 31): the first version where Bluetooth devices need a runtime permission. */
export const BLUETOOTH_PERMISSION_SINCE_API = 31;

/**
 * True when the app may use a Bluetooth headset, asking the user if it has not decided yet.
 *
 * On Android 12+ the call-audio library cannot see a Bluetooth headset without it, and
 * calls made or answered in the app play through the earpiece instead. Calls answered
 * from the system call screen are routed by Android itself and do not need it.
 */
export function ensureBluetoothPermission(): Promise<boolean> {
  if (Platform.OS !== 'android' || Platform.Version < BLUETOOTH_PERMISSION_SINCE_API) {
    return Promise.resolve(true);
  }
  return ensureAndroidPermission(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT, 'bluetooth');
}

/**
 * Asks, one dialog after another, for every permission calling needs. Called when the
 * dial pad opens. Returns nothing: a refusal is handled where the permission is used.
 */
export async function ensureCallPermissions(): Promise<void> {
  await ensureMicrophonePermission();
  // The Bangladesh-only rule needs the location (src/geo/location.ts). Not enforced yet:
  // for now debug builds only log the check.
  if (await ensureLocationPermission()) void logLocationCheck();
  await ensureNotificationPermission();
  await ensureBluetoothPermission();
}
