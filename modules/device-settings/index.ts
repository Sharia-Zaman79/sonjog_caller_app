/**
 * Phone settings that decide whether an incoming call can ring, and the screens where
 * the user changes them. Android only; our own native module (android/), no library.
 *
 * Returns safe defaults when the native module is missing (iOS, or a build made before
 * this module existed), so callers never need to check the platform themselves.
 */
import { requireOptionalNativeModule } from 'expo';

/** Settings screens this module can open. */
export type SettingsScreen =
  | 'appDetails'
  | 'notifications'
  | 'fullScreenIntent'
  | 'xiaomiAutostart'
  | 'xiaomiOtherPermissions'
  | 'xiaomiBattery';

interface DeviceSettingsNative {
  getManufacturer(): string;
  canUseFullScreenIntent(): boolean;
  openSettings(screen: SettingsScreen): boolean;
}

const native = requireOptionalNativeModule<DeviceSettingsNative>('DeviceSettings');

/** True when this build contains the native module. */
export const isAvailable = native !== null;

/** The phone's manufacturer in lower case, for example "xiaomi"; "" when unknown. */
export function getManufacturer(): string {
  return native?.getManufacturer() ?? '';
}

/** True when the incoming call may show full screen over the lock screen (Android 14+ can withdraw it). */
export function canUseFullScreenIntent(): boolean {
  return native?.canUseFullScreenIntent() ?? true;
}

/**
 * Opens a settings screen. Returns true when that exact screen opened, false when the
 * phone has no such screen and the app's info page opened instead (or nothing could open).
 */
export function openSettings(screen: SettingsScreen): boolean {
  return native?.openSettings(screen) ?? false;
}
