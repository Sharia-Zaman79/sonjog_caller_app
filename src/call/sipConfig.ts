/**
 * Where SipCallService gets its PBX address and credentials. The one place to change
 * when they start coming from Sonjog's backend (step 7).
 *
 * Today, for local testing only, they come from `.env.local` (gitignored), which
 * Expo reads at bundle time. See `.env.example`.
 *
 * CLAUDE.md hard rules 1 and 2: nothing here is hardcoded, and this source is refused
 * outside debug builds, so a test password can never ship in a release build.
 */

export interface SipConfig {
  /** SIP over WebSocket URL, e.g. `ws://192.168.0.101:8088/ws`. Production uses `wss://`. */
  readonly server: string;
  /** SIP domain for the user's URI (`sip:<extension>@<domain>`). */
  readonly domain: string;
  /** The user's extension on the PBX. */
  readonly extension: string;
  readonly password: string;
  /**
   * STUN/TURN servers for the media path. Empty on the LAN, where the phones reach the
   * PBX directly. On mobile data a TURN relay is effectively mandatory (CLAUDE.md, Q4);
   * it will come from the backend with the credentials.
   */
  readonly iceServers: readonly IceServer[];
}

/** One STUN or TURN server, in the shape WebRTC expects. */
export interface IceServer {
  readonly urls: string | readonly string[];
  readonly username?: string;
  readonly credential?: string;
}

/** Which CallService the app runs. `fake` needs no PBX; `sip` talks to a real one. */
export type CallServiceMode = 'fake' | 'sip';

/**
 * Reads the mode from `EXPO_PUBLIC_CALL_SERVICE`. Defaults to `fake`, so a checkout
 * without `.env.local` still runs the demo.
 *
 * Expo only inlines `process.env.EXPO_PUBLIC_*` when written out in full like this.
 */
export function readCallServiceMode(): CallServiceMode {
  const mode = process.env.EXPO_PUBLIC_CALL_SERVICE;
  if (mode === undefined || mode === '' || mode === 'fake') return 'fake';
  if (mode === 'sip') return 'sip';
  throw new Error(`EXPO_PUBLIC_CALL_SERVICE must be "fake" or "sip", not "${mode}".`);
}

/**
 * True in a debug build whose `.env.local` names a SIP extension. Then those test
 * credentials stand in for a signed-in session. Always false in release builds.
 */
export function hasLocalSipConfig(): boolean {
  if (!__DEV__) return false;
  const extension = process.env.EXPO_PUBLIC_SIP_EXTENSION;
  return extension !== undefined && extension.trim() !== '';
}

/**
 * Reads the local test configuration. Throws with a message naming what is missing,
 * because a misconfigured debug build should fail loudly on startup, not silently
 * fail to register.
 */
export function readLocalSipConfig(): SipConfig {
  if (!__DEV__) {
    throw new Error(
      'SIP credentials from .env are for local testing only. Release builds must get them from the backend.',
    );
  }

  const server = process.env.EXPO_PUBLIC_SIP_SERVER ?? '';
  const extension = process.env.EXPO_PUBLIC_SIP_EXTENSION ?? '';
  const password = process.env.EXPO_PUBLIC_SIP_PASSWORD ?? '';
  const domainSetting = process.env.EXPO_PUBLIC_SIP_DOMAIN ?? '';

  const missing = [
    server === '' && 'EXPO_PUBLIC_SIP_SERVER',
    extension === '' && 'EXPO_PUBLIC_SIP_EXTENSION',
    password === '' && 'EXPO_PUBLIC_SIP_PASSWORD',
  ].filter((name): name is string => name !== false);
  if (missing.length > 0) {
    throw new Error(`Missing in .env.local: ${missing.join(', ')}. See .env.example.`);
  }
  if (!/^wss?:\/\//.test(server)) {
    throw new Error(`EXPO_PUBLIC_SIP_SERVER must start with ws:// or wss://, not "${server}".`);
  }

  return {
    server,
    // The local Asterisk accepts any domain, so the server's host is a sensible default.
    domain: domainSetting !== '' ? domainSetting : hostOf(server),
    extension,
    password,
    iceServers: [],
  };
}

/** `ws://192.168.0.101:8088/ws` → `192.168.0.101`. */
function hostOf(url: string): string {
  return url.replace(/^wss?:\/\//, '').split(/[/:]/)[0] ?? '';
}
