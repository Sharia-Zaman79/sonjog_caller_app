/**
 * Debug-only logger.
 *
 * Every call and registration transition is logged through this, so that when a
 * call misbehaves on a device the sequence of events is visible in Metro's output.
 * In release builds (`__DEV__ === false`) every method is a no-op.
 *
 * `console.warn` is deliberately not used: in development React Native turns it into
 * an on-screen toast, which is noise for expected events such as an ignored action.
 */
export interface Logger {
  debug(message: string, data?: Record<string, unknown>): void;
}

export function createLogger(scope: string): Logger {
  return {
    debug(message, data) {
      if (!__DEV__) return;
      if (data === undefined) {
        console.log(`[${scope}] ${message}`);
      } else {
        console.log(`[${scope}] ${message}`, data);
      }
    },
  };
}
