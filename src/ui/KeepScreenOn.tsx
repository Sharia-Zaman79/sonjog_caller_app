import { useKeepAwake } from 'expo-keep-awake';

/** Keep-awake tag for a live call screen, so it never clashes with another holder. */
const KEEP_AWAKE_TAG = 'sonjog-call-screen';

/**
 * Keeps the screen on while mounted. Render it only while a call is active or ringing:
 * unmounting releases the lock, so there is no cleanup to forget.
 */
export function KeepScreenOn() {
  useKeepAwake(KEEP_AWAKE_TAG);
  return null;
}
