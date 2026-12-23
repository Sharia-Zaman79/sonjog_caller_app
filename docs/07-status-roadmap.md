# 07 — Status and roadmap

Last updated: 2026-12-23

This file says what works today, what is known to be wrong, what is waiting on whom,
and what comes next. Update it whenever one of those changes.

## Summary

- Voice calls work against Sonjog's CloudPBX, in both directions: app to app on two
  phones, and app to Sonjog's browser softphone.
- A closed or locked phone rings through push, and the call can be answered or declined
  from the lock screen.
- Users sign in with an account created in Sonjog's admin panel (by email or number).
  Sign-out works.
- A **test** release APK was built on 2026-12-17 and shared for review. It is signed with
  a development key and is not for the Play Store.
- **Not built yet:** sign-up, location features, call history, contact picker, video.

## Build order progress

The build order is defined in `CLAUDE.md`.

| Step | What | Status |
|---|---|---|
| 0 | Expo project, navigation, development build on a real phone | Done (2026-12-07/08) |
| 1 | `CallService`, `FakeCallService`, call-state rules with unit tests | Done (2026-12-08) |
| 2 | Dial pad and outgoing-call screen | Done (2026-12-09) |
| 3 | In-call screen: timer, mute, speaker, hang up | Done (2026-12-09) |
| 4 | Incoming-call screen as its own cold-openable route | Done (2026-12-10) |
| 5 | Push: ring with the app closed or the screen locked | Done on the CloudPBX (2026-12-15/16) |
| 6 | Real SIP (`SipCallService`) | Done: local PBX 2026-12-13, CloudPBX 2026-12-14 |
| 7 | Backend API: sign-in, session, sign-out | Sign-in and sign-out done (2026-12-17). **Sign-up waits for Sonjog's API.** |
| 8 | Hardening on real networks and handsets, permission review | Partly done (see below) |
| 9 | Video calls | Later phase, not started |

## What works (tested on real phones)

Test phones: Xiaomi Redmi (MIUI, Android 12) and Samsung Galaxy F22 (Android 13), plus
Sonjog's browser softphone. Test accounts: `10079` and `20079`.

**Calls**
- Outgoing and incoming calls, ring, answer, two-way audio, mute, speaker, hang up.
- Bluetooth headsets: call audio goes to the headset when one is connected (2026-12-16).
- Network change during a call (for example Wi-Fi to mobile data): the app restarts the
  audio path (ICE restart) instead of dropping the call (2026-12-16).
- End call ignores taps for 1 second after the call screen opens, because answering
  from the lock screen opened the screen under a finger that was still tapping and ended
  calls by accident (2026-12-17).

**Ringing when the app is closed or the screen is locked**
- Kamailio holds the call and sends a push. The phone wakes, rings over the lock screen
  and connects after Answer. Works on battery, not only while charging.
- Only one ringing screen at a time:
  - App on screen: the app's own incoming screen rings.
  - App not on screen: the system's call screen rings.
- Decline from the lock screen, even with the app fully closed: the app's native module
  tells the backend, and the caller hears "declined". After a library patch, this takes
  0.3–0.9 seconds from the tap (it took about 10 s before; see "Fixed problems").
- Samsung (Android 13): pushes wake the app without any battery setting changed.

**Permissions and phone settings**
- When the dial pad opens, the app asks for the microphone, notifications (Android 13+)
  and Bluetooth (Android 12+).
- A Call settings screen checks the settings calls depend on and opens each one:
  - notifications
  - full-screen incoming calls
  - Xiaomi autostart
  - battery optimisation
- A warning icon on the dial pad leads there when something is missing.
- Unused storage permissions are removed from the build; the camera is blocked until
  video.

**Sign-in and session**
- Sign-in by email or number. The session (login token and SIP details) is kept in
  encrypted storage; the password is never stored.
- On every start the app refreshes the device details from the backend. It refreshes the
  login token when it is more than 6 hours old, and the TURN credentials before a call
  when they are more than 11 hours old.
- Sign-out runs in the order the backend requires:
  1. remove the push token
  2. unregister from the PBX
  3. close the connection
  4. clear the session

  Sign-out while offline is refused, so the server does not keep sending pushes.
- The app takes SIP credentials only from the session; there are none in the code or
  in `.env.local`.

**Builds**
- Development build over USB, with Metro.
- Test release APK (JavaScript bundled inside; no PC needed). Checked: no SIP password or
  username inside the bundle.

## Known problems

| Problem | Impact | Status |
|---|---|---|
| A push still arrived about 15 s after sign-out | A signed-out phone may ring once | Server side; asked the developer whether Kamailio re-saves the token from the final REGISTER |
| Answering from the lock screen needs the phone to be unlocked first | One extra step for the user | Library behaviour. Accepted for now on purpose: showing the app over the lock screen would expose it to anyone holding the phone |
| The developer's residential-hall Wi-Fi often gets its connection to `cloudpbx.sonjog.net` reset | The app stays "reconnecting" | Network-side, not the app. Test on mobile data. Reported to the developer. |
| Closed-app decline briefly returned 404 `No active pending incoming call` on 2026-12-17, then worked again | Decline might silently fail | Server-side change; asked the developer what changed |
| Debug builds open too slowly from a push (about 36 s) | In a debug build, answering from the lock screen can fail | Debug only. Release builds open fast. Test lock-screen behaviour on a release build |
| The release bundle still contains the fake API's sample data | Harmless, but should not ship | To fix before a real release |
| App-to-app calls are charged (ONNET rate is not zero) | Users pay for app calls | Business decision pending |

Library risks to remember (details in `CLAUDE.md`):
- The Hermes V1 memory regression on SDK 56.
- `expo-callkit-telecom` is young (1.0.1).
- `react-native-incall-manager` is untested on the New Architecture.

## Fixed problems worth knowing

- **Killed-app decline took about 10 s on Xiaomi.** The library sent its event through
  Android's background broadcast queue, which waited behind other apps. The fix is a
  patch adding `FLAG_RECEIVER_FOREGROUND` (`patches/expo-callkit-telecom+1.0.1.patch`,
  applied by `npm install`).
- **Stray tap ended answered calls.** Fixed by the 1-second hang-up guard.

## Not tested yet

- Busy: a call to someone already on a call.
- Both phones on mobile data at the same time (TURN relay under CGNAT).
- Login-token refresh after more than 6 hours, and TURN refresh after more than 11
  hours, with the app left running.
- The full cold-start flow on the Samsung with a release build.

## Waiting on others

**Sonjog's developer**
- **Call location API** (being built, 2026-12-23): endpoint, fields, response codes.
- Whether the CDR stores the SIP Call-ID, and whether both legs share it.
- Whether Kamailio re-saves the push token from the final REGISTER during sign-out.
- What caused the temporary decline 404.
- The exact stored format of real DIDs (`096…`, `+88096…` or `88096…`).
- Whether the callee needs balance to receive a call.
- Whether a call from the phone network to a `096` number rings the app.
- The sign-up API and its timing.
- Advance notice if the database moves from MySQL to PostgreSQL, so the app can be
  re-tested right after.

**Management decisions**
- Whether app-to-app calls become free.
- Whether the app may dial mobile numbers (charged, to the phone network).
- Who may sign up, and with which number.
- Location details:
  - what happens with no GPS fix
  - border tolerance
  - how long locations are kept and who can see them
  - an in-app disclosure for the Play Store
- Custody of the real signing key and the Play Store account.

## Roadmap

In rough order. Dates are not committed.

1. **Location (Bangladesh app)**, planned 2026-12-21/23:
   - The app works only inside Bangladesh:
     - Location permission is asked at start.
     - Without location, calls are blocked with a message.
     - Outside Bangladesh, the app shows a message and stops receiving calls.
   - The check runs on the phone against a bundled Bangladesh boundary.
     **Done 2026-12-23:** `src/geo/insideBangladesh.ts` with unit tests (towns, rivers,
     islands, border towns, neighbouring cities). The boundary is generated from
     Natural Earth by `tools/geo/build-bangladesh-boundary.mjs`. Border tolerance is
     1 km until it is decided.
     **Done 2026-12-24:** `expo-location` (foreground only; background location is
     blocked in `app.json`). Location permission is asked with the call permissions when
     the dial pad opens. Debug builds log the check; on the Redmi it reported inside
     Bangladesh, 100 m accuracy, not mocked.
     **Done 2026-12-24 (outgoing):** the dial pad checks the location before every call
     (`src/geo/locationGate.ts`) and explains any problem with a fix button
     (`src/ui/locationAlert.ts`). Tested on the Redmi: normal call; location turned off,
     then "Turn on" turns it on and the call goes by itself; permission removed in
     Settings, then "Open settings" and the next Call works. Not tested on a phone:
     outside Bangladesh (a fake GPS is reported as `mocked`; the boundary is covered by
     unit tests).
     **Done 2026-12-24 (incoming):** the location is checked before answering, wherever
     Answer is tapped. The in-app incoming screen checks first and keeps ringing while a
     problem is explained. Answers from the system call screen or lock screen are checked
     by an answer gate in `SipCallService`; if it fails, the call is refused with
     `480 Location Required`. Tested on the Redmi with the browser softphone as caller:
     app open with location off (fixed, then answered by itself); system UI with location
     on (connects) and off (refused with 480). Not tested yet: a killed app woken by push
     (same code path; test on a release build).
   - Each call's location is sent to the backend with the call's SIP Call-ID:
     - outgoing: when the call starts
     - incoming: on Answer, after the location check
   - The developer is building the API (decided 2026-12-23: API for both directions,
     not a SIP header).
   - A worldwide app is planned separately and is out of scope for now.
2. **Documentation**: the remaining files listed in `README.md`.
3. **Sign-up** inside the app, once the API exists.
4. **Release hardening**:
   - remove fakes and demo controls from release builds
   - real signing key
   - version code bump on every APK
   - Play Store listing, privacy policy, Data safety form
5. **Call history** (stored on the phone; the storage library needs approval) and a
   **contact picker**.
6. **Move to Sonjog's dedicated server**: same domain, re-test everything.
7. **Video calls** (step 9).
8. **iOS** (later phase).
