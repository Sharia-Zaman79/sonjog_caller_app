# Sonjog Call — app-to-app voice calling

## What this is

A mobile app that lets Sonjog's customers call each other by voice over the internet,
using Sonjog's **existing Asterisk PBX**. The experience should match WhatsApp or
Messenger calling: dial a number or pick a contact, the other phone rings, both people
talk.

The phone number is the user's identity **inside Sonjog's PBX**. It is not dialled over
the public telephone network — it identifies an extension on Sonjog's Asterisk server.

This repository is a rebuild. An earlier front end was built in Flutter and is being
rebuilt in React Native, because Sonjog's other systems are React and their team has to
be able to maintain this one. **The architecture is unchanged; only the framework
differs.**

---

## Status

**Decided**

- **Expo**, not bare React Native. Sonjog chose this.
- Android first; iOS is a later phase.
- Sonjog already has a backend. We do **not** build one. They will supply an API
  specification as a JSON file — not yet received, format not yet seen.
- **Integration target, decided by the CEO on 2026-12-15:** integrate fully with Sonjog's
  CloudPBX now (see "Current integration target" below). Later the app moves to Sonjog's
  dedicated backend, server and PBX under the **same domain**, so the app's address
  should not change. Keep everything server-specific in one place so that move is cheap.
- **Voice first, video later** (CEO, 2026-12-15). Finish voice completely first, then add
  video calls as a later phase. Until then, video stays off: `CAMERA` stays blocked in
  `app.json`, and calls use `video: false`. Do not design anything that would block adding
  video later. No chat or file transfer.
- One developer, working on Windows.

**Open — do not invent answers to these.** If a task needs one of these, say so and stop
rather than guessing.

| # | Question | What it decides |
|---|---|---|
| Q1 | Is WebRTC enabled on Sonjog's PBX (WebSocket transport, DTLS cert)? | **Answered yes for the CloudPBX** (WSS on 443, tested 2026-12-14). Re-check on the dedicated server. |
| Q2 | Does the backend return SIP credentials to the app at sign-in? | **Answered yes for the CloudPBX (2026-12-16):** login, then `GET /portal/device` (see "Current integration target"). Sign-up API still unknown. Since 2026-12-17 the app has sign-in and takes SIP credentials only from the session; `.env.local` holds none. |
| Q3 | How does the incoming-call push work, and in what payload shape? | **Answered for the CloudPBX (2026-12-16):** Kamailio itself sends the FCM push (tsilo + RFC 8599), not a separate backend. The payload now carries the `expo-callkit-telecom` fields; see "Current integration target". |
| Q4 | Is there a TURN relay, or may we deploy one? | **Answered for the CloudPBX:** Coturn 4.6 runs there. Mobile-data audio is still untested. |
| Q5 | Can the PBX wake a closed app? | **Answered for the CloudPBX:** Kamailio tsilo suspends the INVITE, pushes, and resumes when the app registers. No dialplan hook is needed there. |
| Q6 | What does "one million" mean — registered users or simultaneous calls? | Nothing in the app, but do not let anyone commit to a number. |
| Q7 | Which software and versions does Sonjog's PBX run? | **Answered for the CloudPBX:** Kamailio 6.0 (SIP core), RTPEngine 13.5 (media), Asterisk 22 (prompts and voicemail only). Local testing still uses Asterisk 20. Ask whether the dedicated server runs the same stack. |
| Q8 | Does Sonjog run a backend and a PBX today? | **Answered yes (2026-12-15):** the CloudPBX, with a FastAPI backend. Login and SIP credentials: yes (Q2). Sign-up: still open. |

---

## Current integration target (interim)

**This section describes Sonjog's CloudPBX as of 2026-12-17. It will change when Sonjog
moves to its dedicated server.** The CEO said the domain stays the same, so the app's
address should not change. Re-check everything below on the new server before relying on
it there.

| Item | CloudPBX today |
|---|---|
| Domain and WebSocket | `wss://cloudpbx.sonjog.net/ws`. The SIP domain and digest realm are the same host. |
| SIP core | Kamailio 6.0: registrar, routing, auth, brute-force bans |
| Media | RTPEngine 13.5 anchors the audio and handles DTLS-SRTP. Coturn 4.6 provides TURN. |
| Asterisk 22 | Prompts (for example no balance) and voicemail only. Not the call router. |
| Backend | FastAPI + MySQL + Redis, base `https://cloudpbx.sonjog.net/api/v1`. Sign-up API not yet seen. Secrets go in `expo-secure-store` (approved 2026-12-17). Full answers from the developer: "Backend API (developer's answers, 2026-12-17)" below. |
| Accounts | Provisioned in the admin panel. The SIP username (`usr_xxxxxxxx`) differs from the number (DID). The app registers with the SIP username and dials the DID. Real DIDs are IPTSP numbers, `096XXXXXXXX` (11 digits) or `+88096XXXXXXXX`, never a mobile number. Test accounts use short DIDs (10079, 20079). The portal login password is separate from the SIP password and set in the admin panel. |
| Push | Kamailio tsilo + FCM HTTP v1, Firebase project `cloudpbx-voice-prod`. The app sends `pn-provider=fcm;pn-prid=<FCM token>` **inside the Contact URI** of REGISTER (`SipCallService.contactUri()`); this works over WSS (panel showed the token, 2026-12-15). Data-only, HIGH, ttl 25 s. `INCOMING_CALL` also carries `messageType: "incomingCall"` + `incomingCall` (JSON string: `eventId`, `serverCallId` = `call_id`, `caller.id`); `CALL_CANCEL` carries `messageType: "callEnded"` + `callEnded`. Old fields (`type`, `call_id`, `caller_did`…) stay for Sonjog's own dialer. The token sent in REGISTER is kept in `device_push_tokens` until the app unregisters it (see sign-out below). |
| Ring timing | tsilo suspends the INVITE for `ring_timeout_sec` (25 s); after the app REGISTERs it rings for another 25 s. The app must register within 25 s of the push. Our `incomingCallTimeout` matches it at 25 (app.json). |
| Billing | Prepaid. Calls are charged per minute, and CNXCC cuts a call when the balance runs out. The CEO wants app-to-app calls free, but the ONNET rate is not yet zero. **Dialling a real mobile number goes out to the phone network and is charged** (developer, 2026-12-17); routing is by dialled prefix and package. Whether the app may dial such numbers is a CEO decision, still open. |

**Backend API (developer's answers, 2026-12-17).** Paths are under the base URL.

- `POST /auth/login` `{identifier, password}` → 200 `{access_token, token_type, user: {id, role, account_id, virtual_number_id, is_active, …}}`. Expiry only in the JWT's `exp`. Subscriber tokens last 30 days. Check `user.role === "SUBSCRIBER"`. 401 `Invalid credentials` (wrong password or unknown user), 403 `Portal account is disabled`, 422 bad body. No login rate limit on the server.
- Identifier: an email, or the DID as stored, exact match, no country-code normalisation.
- `POST /auth/refresh` (Bearer) → same shape as login, new 30-day token. Refresh when more than 6 h have passed since the last one. Changing the password does not revoke issued tokens.
- `GET /portal/device` (Bearer) → `did_number`, `display_name`, `sip_username`, `sip_password`, `sip_domain`, `wss_url`, `ring_timeout_sec`, `account_status`, `effective_balance`, `ice_servers` (STUN + TURN). `sip_password` is fixed until an admin resets it. TURN credentials expire after 12 h; the expiry is the Unix time before `:` in the TURN username. The developer advises fetching this on every cold start, and before a call if TURN is older than 11 h.
- Sign-out, in this order: `POST /portal/push-tokens/unregister` (Bearer, `{push_token}`); REGISTER with Expires 0; close the WebSocket; clear the stored session. Un-REGISTER alone does **not** stop pushes. There is no logout endpoint.
- 401/403 from `/portal/*` or `/auth/refresh`: unregister SIP, clear the session, show sign-in.
- `POST /portal/calls/decline`: after sign-in, send Bearer JWT **and** `push_token`. Without a JWT, `push_token` alone still works.
- One account may be signed in on several phones; all ring; the one that answers gets no `CALL_CANCEL`.

**Tested on 2026-12-14 and 2026-12-15:**

- Registration.
- Calls both ways: app to browser softphone, and app to app on two phones.
- Ring, answer, two-way audio, mute, speaker, hang up.
- No code changes were needed, only `.env.local`.
- With the screen locked, calls arrive only while the phone is charging. On battery the app is frozen and the caller gets "unavailable". Push (step 5) is needed.

**Still unknown:**

- The sign-up API.
- The exact format DIDs are stored in (`096XXXXXXXX` or `+88096XXXXXXXX`), which sign-in by number must match.
- Whether the callee needs balance.
- Whether the dedicated server keeps the same software, payload and Firebase project. Re-check everything in this section there.

`google-services.json` for `net.sonjog` was received on 2026-12-15. It is gitignored and stays out of git.

**Rules while on the CloudPBX:**

- It is a live system. Never use the admin panel for anything but reading, and creating test accounts the CEO allowed.
- Never put admin credentials in the app, in git or in chat.
- A wrong SIP password gets **401, not 403**. Per public IP, fail2ban bans after 8 failed auths in 10 minutes and Kamailio's ipban after 20 in 5 minutes, both for 1 hour, on UDP/TCP/TLS. WSS reaches Kamailio through Nginx on 127.0.0.1, which is whitelisted, so WSS clients are not banned. Behave as if they were: after a second 401 on an authenticated REGISTER, do not retry; fetch `/portal/device` once, retry once with a changed password (at most once a minute), otherwise stop.
- Never press "Reset Portal Password" or any other reset in the admin panel without the CEO's or the developer's go-ahead.

---

## The single most important rule about Expo

**This app cannot run in Expo Go. Ever.**

It needs `react-native-webrtc` and native calling APIs, and Expo Go contains neither.
Development happens in a **development build** (`expo-dev-client`) installed on a real
phone.

If something native does not appear to work, the first question is always: are we
running a development build, or did someone fall back to Expo Go?

Other consequences:

- Run `npx expo prebuild --clean` after changing any config plugin.
- Native config goes in `app.json` / `app.config.js` through config plugins, **not** by
  hand-editing `AndroidManifest.xml` or Gradle files. Those are regenerated and your
  edits will be lost.
- An emulator is not enough for calling. Test on a real device, on real mobile data.

---

## Who uses it

Sonjog customers, on Android phones. They sign up **inside the app**; there is no web
portal and no admin console in this release. Both parties on a call need the app.

---

## Requirements — confirmed

1. App-to-app voice calling, over the internet.
2. Find someone by dialling a number **or** picking from the phone's contact list.
3. Sign-up happens in the app.
4. **The phone must ring when the app is closed, backgrounded, or the screen is locked.**
   This is the core requirement, not a nice-to-have. Sonjog asked for this first.
5. Android only for now.

### Call behaviour — decided

| Topic | Decision |
|---|---|
| No answer | Ring timeout 30 s, ends as `noAnswer`. The real timeout is set by Asterisk's dialplan; the app only mirrors it (`FAKE_TIMINGS.ringTimeout`). |
| End reasons | Nine: declined, busy, unreachable, noAnswer, notACustomer, networkLost, cancelled, hungUp, failed. `unreachable` (could not be woken) and `noAnswer` (rang, nobody picked up) stay separate: repeated `unreachable` means the push chain is broken. |
| Call while on a call | Busy only. No call waiting in the first release. |
| Registration lost during a call | The call continues. A SIP dialog survives loss of registration; ending calls on every network blip would make the app unusable. |
| Sign-out during a call | Explicit sign-out ends the active call **first**, then follows the CloudPBX sign-out order (push-token unregister, un-REGISTER, close, clear). Unlike a network blip. Step 7. |
| Showing registration state | **Dial pad only**, where it answers "can people reach me". Never on the outgoing, in-call or incoming screens: during a call it is irrelevant, and "retrying" would make a healthy call look like it is dropping. |
| Hold | Later. |
| DTMF / in-call keypad | Not now. App-to-app has no IVR. |
| Call history | First release, stored on the phone only, no backend dependency. Not yet scheduled in the build order; ask before choosing a storage library. |
| Bluetooth audio | Step 6, when real audio exists. Testing it against the fake proves nothing. |
| Number format | **Partly answered (2026-12-17):** DIDs are IPTSP numbers, `096XXXXXXXX` or `+88096XXXXXXXX`; the stored form is still open. Normalisation lives in **one** clearly named function, used everywhere a number is dialled or compared. Whether mobile numbers may be dialled (charged, to the phone network) is a CEO decision. |
| One number on several phones | **Answered (2026-12-17):** allowed on the CloudPBX; all phones ring and the one that answers wins. The app does nothing different. |

---

## Architecture

```
  Mobile app  ──HTTPS──>  Sonjog backend  ──provisions──>  Asterisk PBX
      │                         │                               ▲
      │                         └──> Google FCM ──> wakes ───────┘
      │                                              the app
      └──────────── SIP over WebSocket ──────────────────────────┘

  Voice (encrypted RTP) travels phone-to-phone, or via a TURN relay.
  It does not pass through Sonjog's servers when a direct path exists.
```

**The one sentence that explains everything:**
the backend knows **who** a customer is; the PBX knows **where** they can be reached
right now.

| Part | Owner | Does |
|---|---|---|
| Mobile app | This repo | Screens, PBX registration, call setup, audio |
| Sonjog backend | Exists | Accounts, number lookup, issues PBX credentials, holds device push tokens, sends push |
| Asterisk PBX | Exists | Routes calls, knows which devices are reachable now |
| Google FCM | Google | Wakes a closed app so it can receive a call |
| TURN relay | To be provisioned | Forwards audio when the two phones cannot reach each other |

**The app never touches Asterisk's admin interface.** Creating extensions and looking up
users both go through the backend, so that decompiling the app does not hand someone
control of the PBX.

---

## The four flows

**Sign-up.** The app sends the phone number to the backend, the backend verifies it, and
returns the credentials the app needs to register with the PBX. The app stores them in
secure storage and registers.

**Outgoing call.** The app asks the PBX to connect it to a number. The PBX finds that
customer's device and delivers the call. Audio then flows between the two phones.

**Incoming call, app open.** A live registration already exists, so the PBX delivers the
call immediately. The phone rings in about a second.

**Incoming call, app closed.** The hard one:

1. Caller's app asks the PBX to place the call.
2. The PBX finds **no contact** for the callee — the app is asleep, its registration has
   lapsed, there is nowhere to send the call.
3. A dialplan hook tells the backend: wake this user.
4. The backend sends a **data-only, high-priority** FCM push with a short expiry.
5. The OS wakes the app. The app registers with the PBX.
6. The PBX, which has been polling for a contact since step 3, now finds one and
   delivers the call.
7. The phone rings.

Two to five seconds end to end. WhatsApp is the same, for the same reason.

On the CloudPBX, steps 3–6 are done by Kamailio itself: tsilo holds the INVITE, Kamailio
sends the FCM push to the token the app gave in its REGISTER, and it resumes the call
when the app registers. See "Current integration target".

**Why push is not optional:** a closed app holds no connection of its own. Only the
operating system keeps one alive, and a push notification is the only way to borrow it.

---

## Technology

| Need | Package | Notes |
|---|---|---|
| Framework | `expo` + `expo-dev-client` | Development builds only. Never Expo Go. |
| SIP signalling | `jssip` | Pure JavaScript, no native code. Needs `registerGlobals()` from react-native-webrtc before it will run. |
| Media | `react-native-webrtc` + `@config-plugins/react-native-webrtc` | **Check the plugin's compatibility table** and pin the Expo SDK, webrtc and plugin versions that go together. Mismatched versions break the build. |
| Incoming-call UI and VoIP push | `expo-callkit-telecom` | Chosen over `react-native-callkeep`. Uses Jetpack `core-telecom`, parses the FCM data message itself, and reports the call to the OS **before JavaScript starts**. Its config plugin handles the manifest, foreground service and FCM service registration at prebuild. Android 8.0+. |
| Push token | `expo-callkit-telecom` itself | No separate library for the token. `expo-notifications` comes in only as a build dependency of callkit-telecom. **Never add `@react-native-firebase/messaging`.** See "Push token" below. |
| Audio routing | `react-native-incall-manager` | Earpiece vs speaker, proximity sensor, ringtone |
| Navigation | Expo Router | **Decided.** Routes are files, so `sonjog://incoming` maps to `app/incoming.tsx` with no linking config to keep in sync. See below. |
| Language | TypeScript, strict | |

**Push token.** Evidence below is from `expo-callkit-telecom` 1.0.1.

- *Android gets the FCM token.* "VoIP" in the API names is cross-platform naming, not
  iOS-only. From its type docs: `useVoIPPushToken`: "on Android it returns an FCM token";
  `PushTokenType`: "`"FCM"` — Firebase Cloud Messaging (Android)". Call `registerVoIPPush()`
  once early, then read the token with `useVoIPPushToken()` or `getVoIPPushToken()`.
- *Refresh.* The update listener is "Fired when the VoIP push token is received or updated
  after calling `registerVoIPPush`. Also fired if the token is invalidated (with `token`
  being `undefined`)." Send the token to the backend on every launch and on every update.
  Treat `undefined` as "no valid token".
- *Why `expo-notifications` is still installed.* README: "required on Android, where the
  module's FCM service builds on it". Its FCM service subclasses `expo-notifications`'
  `ExpoFirebaseMessagingService`, and its Gradle file declares that dependency
  `compileOnly`, so the app must supply it. Install both together in step 5.
- *Why never RNFB.* It registers a second FCM service. The plugin's code says: "Having both
  services registered would cause undefined delivery behaviour."

**The push payload shape matters.** `expo-callkit-telecom` parses the incoming FCM data
message itself, but only if the payload matches its documented shape. Read its docs for
that shape, then give it to the developer so he can pass it to Sonjog — their backend
has to send exactly that. Getting this agreed early avoids a round trip later.

**Navigation: Expo Router.** Chosen over React Navigation for one reason: opening the
incoming-call screen cold, from a deep link, with the app fully killed. In Expo Router a
route is a file, so `sonjog://incoming` maps to `app/incoming.tsx` and there is no
separate linking config that can drift out of sync with the screens. That is the one
path that must not break. Two consequences:

- The root `_layout.tsx` runs before every route, including the incoming-call route.
  It must not check sign-in, fetch data, or depend on anything a push-woken app does not
  have. Anything placed there runs on the cold-open path too.
- Renaming or moving `app/incoming.tsx` changes the deep link. Treat that file's path as
  part of the app's public contract.

**Fallback.** If `expo-callkit-telecom` turns out not to work, `react-native-callkeep`
also runs under Expo via `@config-plugins/react-native-callkeep`. It is unmaintained and
uses the older Android API, so it is the second choice, not the first — but the project
is not trapped.

Do not swap any of these for an alternative without asking. Each was chosen for a
reason.

---

## Hard rules

1. **Never hardcode SIP credentials.** They come from the backend at sign-in and live in
   secure storage. Nothing secret in git.
2. **Never hardcode the SIP server address.** It comes from config or from the backend,
   so servers can be moved or sharded without an app update.
3. **Keep call logic out of the UI.** An abstract `CallService` owns registration state,
   call state, mute and speaker. A `FakeCallService` drives the UI on timers today; a
   `SipCallService` replaces it later **with no screen changes**. No screen imports a
   SIP or WebRTC package — if one does, the design has been broken.
4. **Mirror that for the backend.** An `ApiClient` interface with a `FakeApiClient`
   holding sample data, so screens work before the API is reachable.
5. **Call state is one enum, and `ended` carries a reason.** Declined, busy, network
   lost, not a customer, finished normally — each produces a different message.
   Scattered booleans cannot express this, and adding the reason later means touching
   every path that ends a call.
6. **Registration state is separate from call state**, with its own enum:
   unregistered, registering, registered, failed, retrying.
7. **The incoming-call screen is its own route that can be opened cold**, with the
   caller's number passed in as a parameter. It must not assume any other screen ran
   first — when a push wakes the app, none did.
8. **Nothing that runs on a push may depend on app state.** When a push wakes a closed
   app there is no store, no context, nothing in memory. Work from the push payload
   alone. Code that assumes the app was already running fails here, and only here —
   which is exactly the case the product depends on.
9. **Pin every version.** No floating ranges. The Expo SDK, webrtc and config plugin
   versions must match the compatibility table.
10. **Log SIP verbosely in debug builds.** When a call fails, the SIP trace is the only
    evidence.
11. **Never hand-edit `AndroidManifest.xml`, Gradle files or the `android/` folder.**
    Prebuild regenerates them. Native config goes through config plugins in `app.json`.
12. **Unit tests cover only pure rules:** `src/call/transitions.ts` (call layer) and
    `src/geo/insideBangladesh.ts` (Bangladesh boundary check, added with approval on
    2026-12-23). Do not add tests for hooks, screens or UI without asking. Jest's
    `testMatch` in `package.json` lists those files on purpose. Run with `npm test`.
13. **Simulator controls never ship.** Demo-only actions (simulate incoming, scripted
    outcomes) live on `CallSimulator`, not `CallService`. `callSimulator` in
    `src/call/index.ts` is `null` whenever the real service is used, and every screen
    must handle `null`.

---

## Build order

Work in this order. The early steps depend on nobody else, so waiting on Sonjog never
stops all progress.

| Step | What | Blocked by |
|---|---|---|
| 0 | Expo project, TypeScript, navigation, **a development build installed on a real phone**, all native libraries added at once so there is one slow rebuild rather than five | — |
| 1 | `CallService` + `FakeCallService` + `CallSimulator`, shared rules in `transitions.ts` with unit tests, a temporary test harness screen | — |
| 2 | Dial pad and outgoing-call screen, driven by the fake service, with the state advancing on timers: calling → ringing → connected → ended | — |
| 3 | In-call screen: timer, mute, speaker, hang up | — |
| 4 | **Incoming-call screen as its own cold-openable route**, plus a temporary "simulate incoming call" button so the flow can be demonstrated and tested | — |
| 5 | `expo-callkit-telecom`: a real push shows the call over the lock screen with the app fully closed | A Firebase project, Q3 |
| 6 | Real SIP: replace `FakeCallService` with `SipCallService` | Q1, Q2, Q4, test extensions |
| 7 | `ApiClient` + `FakeApiClient` built from the API spec, then the real API: sign-up, verification, sign-in, number lookup. Not built earlier, because anything written before the spec arrives would be guesswork. | The API spec |
| 8 | Hardening on real networks and real handsets. Review the merged manifest and strip permissions we do not use. `READ_EXTERNAL_STORAGE` and `WRITE_EXTERNAL_STORAGE` come from the Expo template, and a voice app should not ship them. | 6 and 7 |
| 9 | **Video calls** (later phase, after voice is complete). Covers camera permission and a native rebuild, a video UI (local and remote view, camera on/off, front/back), video state in `CallService`, video codecs (VP8/H.264) enabled on the server, and bandwidth and TURN cost on mobile data. | Voice done, server video codecs |

**Sonjog has asked for the GUI first, with working navigation so the flow can be
understood.** That is steps 0 to 4, and none of them are blocked. Build the
incoming-call screen (step 4) before polishing anything — it is the one screen with a
native dependency, so it carries the only real uncertainty.

Transitions come from the navigator, not from separate animation work. Default stack
transitions plus a modal presentation for the incoming call are enough to show the flow.
Do not spend days on custom motion.

---

## Known risks

- **Hermes V1 memory regression (confirmed by `expo-doctor`).** SDK 56 ships Hermes V1 250829098.0.10, and every Hermes V1 build up to 250829098.0.15 has a known memory regression. It affects the engine itself, not only reanimated. The fix is in Expo 57.0.9+ / React Native 0.86.2+, but the webrtc plugin's compatibility table stops at SDK 56. If memory problems appear, check this first. See https://expo.dev/changelog/sdk-57#known-regressions.
- **`expo-callkit-telecom` is young (1.0.1).** Community answers will be few. When it breaks, check its GitHub issues (github.com/mfairley/expo-callkit-telecom/issues) before assuming the mistake is ours. The fallback is still `react-native-callkeep` via `@config-plugins/react-native-callkeep`.
- **`react-native-incall-manager` is untested on the New Architecture**, according to React Native Directory as reported by `expo-doctor`. If audio routing, speaker or proximity behaves oddly, suspect this library first.

---

## Debugging rules worth knowing in advance

**If the call connects and nobody hears anything, it is never SIP.** Signalling and
audio travel separately. The SIP log will look perfect. The problem is the media path,
and almost always a missing or unreachable relay.

**Bangladeshi mobile operators use CGNAT**, so two phones on mobile data usually cannot
reach each other directly. A TURN relay is effectively mandatory, not an optimisation.
Test on real mobile data, never on office Wi-Fi — Wi-Fi hides this entirely.

**SIP response codes**

| Code | Means | Usually |
|---|---|---|
| 401 / 407 | Credentials requested | Normal, every registration is challenged once |
| 403 | Rejected | Wrong password, or the extension was removed |
| 404 | No such extension | Not a Sonjog customer |
| 408 | Timeout | PBX unreachable |
| 480 | Exists but not registered | **The app is asleep.** Should trigger the wake-up, not a failure |
| 486 | Busy | |
| 488 | No common codec | A configuration fault, not a network one |
| 503 | Server error | |
| 603 | Declined | The callee pressed decline |

**Device push tokens rotate** on reinstall, data clear, or restore from backup, and a
stale token fails **silently** — no error, the push simply never arrives. Send the token
to the backend on every launch and on refresh.

**Force-stop defeats push entirely.** If a user force-stops the app from Android
settings, no push reaches it until they open it again. No app can work around this.
Swiping from recents is fine; settings-level force-stop is not. Do not spend time trying
to fix it.

---

## Working with this developer

- **He is on Windows, working alone, and this is a production project for his employer.**
  Treat mistakes as costly.
- **Small steps.** One screen or one capability per task, then he runs it on a real
  phone. Do not generate large amounts of code that has not been run — errors compound
  silently and become impossible to locate.
- **End each step by saying how to test it on a device**, with the exact command where
  one applies.
- **He verifies; you cannot.** You cannot see the screen, press buttons, or hear audio.
  Never report something as working — report it as written, and say what to check.
- **Explain in a Bangla–English mix**: technical terms in English, the explanation in
  Bangla.
- **Do not agree by default.** If he proposes something and there is a simpler or safer
  way, say so plainly and give the reason.
