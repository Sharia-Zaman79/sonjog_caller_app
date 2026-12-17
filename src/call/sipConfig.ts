/**
 * The shape of the SIP account SipCallService registers with, and which call
 * implementation runs.
 *
 * The account itself comes only from the signed-in session (`GET /portal/device`,
 * src/session). There is no other source, in debug or release builds, so what is
 * tested is what ships. CLAUDE.md hard rules 1 and 2: nothing here is hardcoded.
 */

export interface SipConfig {
  /** SIP over WebSocket URL, e.g. `wss://cloudpbx.sonjog.net/ws`. */
  readonly server: string;
  /** SIP domain for the user's URI (`sip:<extension>@<domain>`). */
  readonly domain: string;
  /** The SIP username (`usr_…` on the CloudPBX), not the user's number. */
  readonly extension: string;
  readonly password: string;
  /**
   * STUN/TURN servers for the media path, from the backend with the credentials. On
   * mobile data a TURN relay is effectively mandatory (CLAUDE.md, Q4).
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
