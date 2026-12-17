/**
 * Declining a pushed call through Sonjog's backend, so the caller stops ringing at once.
 * Android only; our own native module (android/). The same request is sent by
 * android/.../CallDeclineReceiver.kt when the user declines while the app is not running.
 *
 * Safe no-ops when the native module is missing (iOS, or a build made before it existed).
 */
import { requireOptionalNativeModule } from 'expo';

interface CallDeclineNative {
  setApiBaseUrl(url: string): void;
  /** Absent in builds made before it existed; see setDeclineAuthToken. */
  setAuthToken?(token: string | null): void;
  decline(callId: string): Promise<string | null>;
}

const native = requireOptionalNativeModule<CallDeclineNative>('CallDecline');

/** Saves the backend address for declines sent while the app is not running. https only. */
export function setDeclineApiBaseUrl(url: string): void {
  native?.setApiBaseUrl(url);
}

/**
 * Saves the signed-in user's access token for declines (sent as Bearer), encrypted
 * natively; `null` forgets it. Without it, declines go out with the push token alone.
 */
export function setDeclineAuthToken(token: string | null): void {
  native?.setAuthToken?.(token);
}

/**
 * Declines a pushed call by its server call id. Resolves to the backend's status
 * ("declined_suspended", "declined_ringing", "not_found"), or null when it failed.
 */
export async function declineCallViaBackend(callId: string): Promise<string | null> {
  return native === null ? null : native.decline(callId);
}
