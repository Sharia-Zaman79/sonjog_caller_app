/**
 * Where Sonjog's backend API lives. The one place to change when the address starts
 * coming from elsewhere (CLAUDE.md hard rule 2: never hardcode a server address).
 *
 * Today it comes from `.env.local` (`EXPO_PUBLIC_API_BASE_URL`, see `.env.example`).
 * Not a secret, so unlike the SIP credentials it is allowed in release builds.
 */

/** The API base, e.g. `https://cloudpbx.sonjog.net/api/v1`, or null when not configured. */
export function readApiBaseUrl(): string | null {
  // Expo only inlines `process.env.EXPO_PUBLIC_*` when written out in full like this.
  const url = process.env.EXPO_PUBLIC_API_BASE_URL;
  return url !== undefined && url.trim() !== '' ? url.trim() : null;
}
