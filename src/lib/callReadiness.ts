/**
 * "Can this phone ring for a Sonjog call?" Reads every phone setting an incoming call
 * depends on, and opens the place where the user turns each one on.
 *
 * Android lets no app change these itself. The most an app can do is find them, say
 * why they matter, and open the right page, which is what this does.
 *
 * Some settings can be read (microphone, notifications, full screen). Xiaomi's
 * Autostart, pop-up and battery settings cannot: for those the status is `unknown`
 * and the user is simply asked to check them once.
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState, PermissionsAndroid, Platform } from 'react-native';

import {
  canUseFullScreenIntent,
  getManufacturer,
  openSettings,
  type SettingsScreen,
} from '../../modules/device-settings';
import { createLogger } from './logger';
import {
  BLUETOOTH_PERMISSION_SINCE_API,
  ensureBluetoothPermission,
  ensureMicrophonePermission,
  ensureNotificationPermission,
  NOTIFICATION_PERMISSION_SINCE_API,
} from './permissions';

const log = createLogger('CallReadiness');

export type ReadinessItemId =
  | 'microphone'
  | 'notifications'
  | 'bluetooth'
  | 'fullScreen'
  | 'xiaomiAutostart'
  | 'xiaomiPopups'
  | 'xiaomiBattery';

/** `unknown`: the phone does not let any app read this setting. */
export type ReadinessStatus = 'ok' | 'needsAction' | 'unknown';

export interface ReadinessItem {
  readonly id: ReadinessItemId;
  readonly status: ReadinessStatus;
}

/**
 * Settings that make calls better but are not needed for a call to ring or be heard.
 * When off they are listed, but they never raise the warning on the dial pad: a user
 * without earbuds should not be told something is wrong.
 */
export const OPTIONAL_ITEMS: ReadonlySet<ReadinessItemId> = new Set(['bluetooth']);

/** Xiaomi, Redmi and POCO phones all report "xiaomi". */
function isXiaomi(): boolean {
  return getManufacturer() === 'xiaomi';
}

async function hasPermission(permission: Parameters<typeof PermissionsAndroid.check>[0]): Promise<boolean> {
  try {
    return await PermissionsAndroid.check(permission);
  } catch (error) {
    log.debug('permission check failed', { permission, error: String(error) });
    return false;
  }
}

const status = (ok: boolean): ReadinessStatus => (ok ? 'ok' : 'needsAction');

/** Reads every setting, in the order the settings screen lists them. Android only; empty elsewhere. */
export async function readCallReadiness(): Promise<ReadinessItem[]> {
  if (Platform.OS !== 'android') return [];
  const microphone = await hasPermission(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
  const notifications =
    Platform.Version < NOTIFICATION_PERMISSION_SINCE_API ||
    (await hasPermission(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS));
  const items: ReadinessItem[] = [
    { id: 'notifications', status: status(notifications) },
    { id: 'fullScreen', status: status(canUseFullScreenIntent()) },
    { id: 'microphone', status: status(microphone) },
  ];
  // Granted at install before Android 12, so only listed where the user can refuse it.
  if (Platform.Version >= BLUETOOTH_PERMISSION_SINCE_API) {
    const bluetooth = await hasPermission(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT);
    items.push({ id: 'bluetooth', status: status(bluetooth) });
  }
  if (isXiaomi()) {
    items.push(
      { id: 'xiaomiAutostart', status: 'unknown' },
      { id: 'xiaomiPopups', status: 'unknown' },
      { id: 'xiaomiBattery', status: 'unknown' },
    );
  }
  return items;
}

const SCREEN_FOR: Record<ReadinessItemId, SettingsScreen> = {
  microphone: 'appDetails',
  notifications: 'notifications',
  bluetooth: 'appDetails',
  fullScreen: 'fullScreenIntent',
  xiaomiAutostart: 'xiaomiAutostart',
  xiaomiPopups: 'xiaomiOtherPermissions',
  xiaomiBattery: 'xiaomiBattery',
};

/**
 * Helps the user turn one setting on: asks with the system dialog where Android still
 * allows that, otherwise opens the settings page where it is changed.
 */
export async function fixReadinessItem(id: ReadinessItemId): Promise<void> {
  // After "Don't allow" twice Android stops showing the dialog; the request then
  // returns at once as refused, and the settings page is the only way left.
  if (id === 'microphone' && (await ensureMicrophonePermission())) return;
  if (id === 'notifications' && (await ensureNotificationPermission())) return;
  if (id === 'bluetooth' && (await ensureBluetoothPermission())) return;
  const exact = openSettings(SCREEN_FOR[id]);
  log.debug('opened settings', { id, exact });
}

/**
 * The readiness list, read again whenever the screen gains focus or the app returns
 * from the background (the user may just have changed a setting).
 */
export function useCallReadiness(): {
  readonly items: readonly ReadinessItem[];
  /** True when a required setting that can be read is off. Unknown and optional ones do not count. */
  readonly needsAction: boolean;
  readonly refresh: () => void;
} {
  const [items, setItems] = useState<readonly ReadinessItem[]>([]);

  const refresh = useCallback(() => {
    readCallReadiness()
      .then(setItems)
      .catch((error: unknown) => log.debug('read failed', { error: String(error) }));
  }, []);

  useFocusEffect(refresh);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => subscription.remove();
  }, [refresh]);

  const needsAction = items.some((i) => i.status === 'needsAction' && !OPTIONAL_ITEMS.has(i.id));
  return { items, needsAction, refresh };
}
