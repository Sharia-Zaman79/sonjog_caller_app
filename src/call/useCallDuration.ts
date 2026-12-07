import { useEffect, useState } from 'react';

/**
 * Seconds since `connectedAt`, updated once a second while a call is connected.
 *
 * The timer lives here, in the screen that shows it, not in the call service:
 * the service changes state only on real events, so the rest of the app does not
 * re-render every second.
 *
 * Pass `endedAt` for an ended call to show its final, frozen duration.
 */
export function useCallDuration(connectedAt: number | null, endedAt: number | null = null): number {
  const [now, setNow] = useState(() => Date.now());

  const running = connectedAt !== null && endedAt === null;

  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(id);
  }, [running]);

  if (connectedAt === null) return 0;
  const end = endedAt ?? now;
  return Math.max(0, Math.floor((end - connectedAt) / 1_000));
}

/** 75 → "01:15", 3725 → "1:02:05". */
export function formatDuration(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}
