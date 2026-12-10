/**
 * Rings and vibrates for an incoming call.
 *
 * Screens use the `Ringer` interface only and never import the audio library, so the
 * implementation can change without touching a screen. At step 5, if
 * expo-callkit-telecom plays the ringtone itself, this file changes and nothing else.
 *
 * Guarantee that ringing stops, in layers (see app/incoming.tsx for the rest):
 * 1. `stop()` is safe to call any number of times, and a second `start()` while ringing
 *    does nothing: the native module tracks one ringtone session.
 * 2. The native module stops on its own after RING_FAILSAFE_SECONDS, even if
 *    JavaScript is frozen or reloaded and never calls `stop()`.
 *
 * The native module also respects the phone's own settings: silent mode means no sound
 * and no vibration, vibrate mode means vibration only, ring volume 0 means no sound.
 */
import InCallManager from 'react-native-incall-manager';

import { createLogger } from '../lib/logger';

const log = createLogger('Ringer');

export interface Ringer {
  /** Start the ringtone and vibration. Does nothing if already ringing. */
  start(): void;
  /** Stop both. Safe to call at any time, including when not ringing. */
  stop(): void;
}

/**
 * Native safety net: the ringtone stops by itself after this long. Longer than the
 * 30 s ring timeout, so in normal use JavaScript always stops it first.
 */
const RING_FAILSAFE_SECONDS = 35;

/**
 * Vibration pattern in ms: [wait, vibrate, pause, vibrate, …]. Android plays it once
 * (it does not repeat), so it is built to outlast the failsafe; the native timeout
 * cuts it off.
 */
const VIBRATION_PATTERN: number[] = [
  0,
  ...Array.from({ length: Math.ceil(RING_FAILSAFE_SECONDS / 2) + 1 }, () => [1_000, 1_000]).flat(),
];

/** Plays the phone's default ringtone through react-native-incall-manager. */
class InCallManagerRinger implements Ringer {
  private ringing = false;

  start(): void {
    if (this.ringing) return;
    this.ringing = true;
    log.debug('start');
    InCallManager.startRingtone('_DEFAULT_', VIBRATION_PATTERN, 'default', RING_FAILSAFE_SECONDS);
  }

  stop(): void {
    // Always forward to the native module, even if this object thinks it is not
    // ringing: after a JavaScript reload this flag is lost but native may still ring.
    if (this.ringing) log.debug('stop');
    this.ringing = false;
    InCallManager.stopRingtone();
  }
}

export const ringer: Ringer = new InCallManagerRinger();
