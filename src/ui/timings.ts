/** How long a call screen shows why a call ended before returning to the dial pad. */
export const ENDED_DISPLAY_MS = 2_000;

/**
 * How long after the call screen opens End call ignores taps. Answering from the lock
 * screen or the notification opens this screen under a finger that is still tapping,
 * and on a real phone (2026-12-17, release build) a stray tap ended two calls about a
 * second after they connected. A second is too short to matter to someone who really
 * means to hang up.
 */
export const HANG_UP_GUARD_MS = 1_000;
