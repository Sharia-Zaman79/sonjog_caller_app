# Project status: Sonjog Call

As of 2026-12-14. Read `CLAUDE.md` first: it holds the architecture, the hard rules
and the open questions (Q1–Q8). This file records what has been built and tested so
far, what is known to be wrong, and what comes next.

## Summary

- App-to-app voice calls work between two real Android phones on the same Wi-Fi.
- The PBX is a local test Asterisk 20 in WSL on the developer's PC, not Sonjog's PBX.
- No backend, sign-up or push has been built. Calls ring only while the app is open
  and the screen is on.
- Build order steps 0–4 are done. Step 6 (real SIP) is done against the local PBX.
  Steps 5, 7 and 8 have not started.
- The next steps are blocked on Sonjog's answers to Q1–Q5 and Q8.

## Stack (pinned in `package.json`)

| Part | Version |
|---|---|
| Expo SDK | 56.0.24 (development build, never Expo Go) |
| React Native | 0.85.3, New Architecture |
| Expo Router | 56.2.22 |
| jssip | 3.14.0 |
| react-native-webrtc | 124.0.7, with `@config-plugins/react-native-webrtc` 15.0.1 |
| react-native-incall-manager | 4.3.0 |
| expo-keep-awake | 56.0.3 |
| TypeScript | 6.0.3, strict |
| Jest | 29.7.0, `jest-expo` 56.0.6 |

Not installed yet: `expo-callkit-telecom`, `expo-notifications`, `expo-contacts`,
any secure-storage library, any call-history storage.

## Code map

| Path | Role |
|---|---|
| `app/_layout.tsx` | Root layout. Must stay free of sign-in checks and data fetching (cold-open path). |
| `app/index.tsx` | Dial pad. The only screen that shows registration state. |
| `app/call.tsx` | Outgoing and in-call screen: state, timer, mute, speaker, hang up, end reason. |
| `app/incoming.tsx` | Incoming-call screen, cold-openable, caller number as a route parameter. Its path is the deep link `sonjog://incoming`: do not move it. |
| `src/call/CallService.ts` | Abstract interface: registration state, call state, mute, speaker. |
| `src/call/FakeCallService.ts` | Timer-driven fake used for demos without a PBX. |
| `src/call/SipCallService.ts` | Real implementation on JsSIP + react-native-webrtc. |
| `src/call/transitions.ts` | Pure call-state rules. The only unit-tested file (`transitions.test.ts`, 103 tests). |
| `src/call/index.ts` | Picks the fake or SIP service from `EXPO_PUBLIC_CALL_SERVICE`. Exports `callSimulator`, which is `null` with the real service. |
| `src/call/sipConfig.ts` | Reads the SIP server, extension and password from `EXPO_PUBLIC_*` variables. |
| `src/call/ringer.ts`, `useCallDuration.ts`, `CallServiceProvider.tsx`, `types.ts` | Ringtone, call timer, React context, shared types. |
| `src/i18n/strings.ts` | All user-facing text. Registration labels: `Ready`, `Offline`, and so on. |
| `tools/local-pbx/` | Local test PBX setup. See its `README.md`. |

## Configuration

- `.env.local` (gitignored) sets `EXPO_PUBLIC_CALL_SERVICE=sip`,
  `EXPO_PUBLIC_SIP_SERVER=ws://<PC LAN IP>:8088/ws`, `EXPO_PUBLIC_SIP_EXTENSION=1002`
  and the test password.
- These are test-only. In production the credentials and server address must come from
  the backend at sign-in and be kept in secure storage (CLAUDE.md hard rules 1 and 2).
- `EXPO_PUBLIC_*` values are inlined at bundle time. After changing `.env.local`,
  restart Metro with `--clear`.

## Local test PBX (`tools/local-pbx/`)

- Asterisk 20.6.0 on Ubuntu 24.04 in WSL. PJSIP over plain `ws://` on port 8088.
- Extensions `1001` and `1002`: `max_contacts=1`, `remove_existing=yes`,
  `qualify_frequency=30`, `rtp_timeout=30`.
- The media path runs through Asterisk, not phone to phone.
- Test passwords are in `/root/sonjog-test-credentials.txt` inside WSL. They are never
  in git.
- `start.cmd` starts the PBX. Double-click it in File Explorer.
- `firewall-open.ps1` (run as admin) opens 8088, 10000–10100 UDP, 8090 and 8081–8082 to
  the local subnet only. `firewall-close.ps1` removes them.
- `start-metro-1001.ps1` runs a second Metro on port 8082 whose bundle registers as
  `1001`, with its own cache folder. The first Metro (8081) uses `.env.local` (`1002`).

## How code reaches the phone

| Change | How it arrives |
|---|---|
| Screens or styles | Fast Refresh, automatic |
| `src/call/` | Press `r` in Metro |
| `.env.local` | Restart Metro with `--clear` |
| Native packages or `app.json` plugins | `npx expo prebuild --clean` if plugins changed, then `npx expo run:android` over USB |

The phone can run over Wi-Fi without USB: in the dev-client launcher, enter
`http://<PC LAN IP>:8081` (or `:8082` for the second phone).

## Test results (two phones, same Wi-Fi)

Phones: Redmi Note 10 Pro (`1002`, Metro 8081) and a Samsung Galaxy F22 or a Nothing
Phone (`1001`, Metro 8082). Details are in `tools/local-pbx/README.md`, section
"Two phones".

| Test | Result |
|---|---|
| Call, answer, hang up, both directions | Pass |
| Mute, speaker | Pass |
| 5-minute call | Pass. Opus, about 0% loss, jitter 2–19 ms, RTT 14–17 ms |
| Mute for 48 s | Call survives (a muted track still sends RTP) |
| Caller cancels | Caller "Cancelled", callee "Missed call" |
| No answer, 30 s | Callee "Missed call". Caller "Call declined" (wrong, see below) |
| Callee declines | Callee sends 603. Caller "Call failed, try again" (wrong, see below) |
| One phone loses Wi-Fi | That phone "Call dropped, connection lost". The other is hung up by Asterisk after 30 s (BYE, Q.850 cause 44) |
| Callee screen locked | After about 1 min Android cuts the WebSocket. The caller gets 404, "Number is not on Sonjog". The callee re-registers on unlock |
| Phone to browser test page on the PC | Pass |

Checks before the last commit: `npx tsc` 0 errors, `npm test` 103/103.

## Known problems

**SIP codes from the local dialplan.** The app's mapping is provisional until Sonjog's
PBX behaviour is known.

| Situation | Caller receives | App shows | Wanted |
|---|---|---|---|
| Callee declines (sends 603) | 403 | Call failed, try again | 603, "Declined" |
| No answer | 603, cause 16 | Call declined | A distinct code for "No answer" |
| Callee offline | 404 | This number isn't on Sonjog | Push wake-up first, then 480, "Unreachable" |
| Number does not exist | 404 | This number isn't on Sonjog | Correct |
| Busy | 486 | Busy on another call | Correct, not yet tested (needs a third extension) |

**Other issues**

- A phone cannot detect that the far side dropped, because media is anchored at
  Asterisk. Only the PBX can, through `rtp_timeout`. Sonjog's PBX needs the same
  setting.
- Background and lock-screen calls need push (step 5). Until then, a locked phone is
  unreachable.
- Known risks are listed in CLAUDE.md: the Hermes V1 memory regression on SDK 56, the
  young `expo-callkit-telecom`, and `react-native-incall-manager` being untested on the
  New Architecture.

## Not built yet

- Step 5: ringing when the app is closed (`expo-callkit-telecom` + FCM).
- Step 7: sign-up, OTP, sign-in, number lookup (`ApiClient` + `FakeApiClient`). Waits
  for the API spec.
- Contact picker (`expo-contacts`).
- Call history. Ask before choosing a storage library.
- Secure storage for credentials.
- Bluetooth audio test.
- Tests on mobile data. TURN is probably required because of CGNAT.
- Step 8: hardening and manifest permission review.

## Push payload Sonjog's backend must send (for step 5)

This shape comes from the `expo-callkit-telecom` docs. Confirm it against the pinned
version at integration.

It is an FCM HTTP v1, data-only message: no `notification` block,
`android.priority: HIGH`, and a TTL about equal to the ring timeout.

```json
{
  "message": {
    "token": "<device FCM token>",
    "android": { "priority": "HIGH", "ttl": "30s" },
    "data": {
      "messageType": "incomingCall",
      "incomingCall": "{\"eventId\":\"<new UUID>\",\"serverCallId\":\"<call id>\",\"hasVideo\":false,\"startedAt\":\"<ISO time>\",\"caller\":{\"id\":\"<caller id>\",\"displayName\":\"<name>\",\"phoneNumber\":\"+8801XXXXXXXXX\"}}"
    }
  }
}
```

- `incomingCall` is a JSON-encoded string, because FCM data values must be strings.
- `eventId` is a new UUID for each push. A repeated `eventId` is ignored.
- `serverCallId` must also be known to the dialplan. The proposal is Asterisk's linked
  ID.
- `phoneNumber` is optional. If present, it is in E.164 format.
- To stop the ringing, send `messageType: "callEnded"` with
  `callEnded: "{eventId, serverCallId, reason}"`. `reason` is one of `remoteEnded`,
  `answeredElsewhere`, `declinedElsewhere`, `unanswered`, `failed`, `unknown`.
- Firebase is optional for the library itself: without `google-services.json` it skips
  push registration, and calls reported from JavaScript still work.
- The Firebase project must be owned by a company Google account, with Android package
  `net.sonjog`.
- `google-services.json` stays out of git.
- The service account key lives only in the backend.

## Waiting on Sonjog

These were asked through the team lead. Record the answers in CLAUDE.md (Q1–Q8)
when they arrive.

- Q8: does a backend exist, and does the PBX run today? Unconfirmed. Until confirmed,
  plan as if neither exists, and write a design document before any backend code.
- PBX:
  - Asterisk version.
  - WSS + TLS + `webrtc=yes`.
  - Two test extensions.
  - `rtp_timeout`.
  - The dialplan wake-up hook.
  - The SIP codes above.
  - The ring timeout.
- Backend:
  - API spec and test URL.
  - Test numbers or an OTP bypass.
  - Whether SIP credentials and the `wss://` address are returned at sign-in.
  - A push-token API.
  - A number lookup API.
  - Whether they already send FCM, and in what format.
- Firebase project and `google-services.json`, sent over a secure channel.
- TURN: does one exist, or may we deploy coturn?
- Number format (`01…` or `+880…`), one number on several phones, the meaning of
  "one million", and the deadline.

## Next work that is not blocked

1. Install `expo-callkit-telecom` + `expo-notifications` + `expo-contacts` in one native
   rebuild. Report calls from JavaScript first; push can come later.
2. Add a third local extension to test Busy (486).
3. Test Bluetooth audio.
