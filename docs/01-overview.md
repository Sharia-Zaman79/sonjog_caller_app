# 01 — Overview

Last updated: 2026-12-23

## What the app does

Sonjog Call lets two Sonjog customers talk by voice over the internet. The user dials a
number (or, later, picks a contact), the other phone rings, and they talk. It should feel
like WhatsApp or Messenger calling.

- **Both people need the app** (or another client registered on Sonjog's platform, such
  as Sonjog's browser softphone).
- **The phone must ring even when the app is closed, in the background, or the screen
  is locked.** This is the core requirement.
- **Voice only for now.** Video calls are a planned later phase. Chat and file transfer
  are out of scope.
- **Android only for now.** iOS is a later phase.

## Who uses it

Sonjog's customers, on Android phones. Today, accounts are created by Sonjog in its
admin panel and the user signs in with them. Sign-up inside the app is planned but
waits for Sonjog's sign-up API.

## Numbers and identities

A user has two different identifiers. Do not mix them up.

| Identifier | Example | Used for |
|---|---|---|
| **DID** (the user's number) | `096XXXXXXXX` in production; short test numbers such as `10079` | What people dial. What the user signs in with (or their email). |
| **SIP username** | `usr_xxxxxxxx` | What the app registers with on the PBX. The user never sees it. |

Real DIDs are IPTSP numbers (`096…`), never mobile numbers. Numbers are not routed over
the public phone network for app-to-app calls. Dialling a real mobile number *does* go
out to the phone network and is charged; whether the app should allow that is still an
open business decision.

## The system

```
                      HTTPS (sign-in, device info, decline, sign-out)
   ┌────────────┐ ───────────────────────────────────────────────▶ ┌─────────────────┐
   │ Sonjog Call│                                                   │ Backend         │
   │ app        │                                                   │ FastAPI + MySQL │
   │ (Android)  │  SIP over secure WebSocket (WSS)                  │ + Redis         │
   │            │ ──────────────────────────────▶ ┌──────────────┐  └─────────────────┘
   │            │                                 │ Kamailio     │
   │            │ ◀── FCM push (wake up, ring) ── │ (SIP core)   │──▶ Asterisk
   │            │        via Google Firebase      └──────────────┘    (prompts,
   │            │                                        │             voicemail)
   │            │  Encrypted audio (DTLS-SRTP)   ┌──────────────────┐
   │            │ ◀────────────────────────────▶ │ RTPEngine + TURN │
   └────────────┘                                │ (Coturn)         │
                                                 └──────────────────┘
```

**The one sentence that explains it:** the backend knows *who* a customer is; the PBX
knows *where* they can be reached right now.

| Part | Owner | What it does |
|---|---|---|
| **The app** | This repository | Screens, sign-in, registration with the PBX, placing and answering calls, audio |
| **Backend** (FastAPI) | Sonjog | Accounts and sign-in. Gives the app its SIP credentials and TURN servers. Accepts declines and push-token removal. |
| **Kamailio** | Sonjog | The SIP server: registers phones, routes calls, checks passwords, bans brute-force attempts |
| **Push (Kamailio + Firebase)** | Sonjog + Google | When the callee's app is asleep, Kamailio holds the call and sends a push through Firebase Cloud Messaging to wake it |
| **RTPEngine** | Sonjog | Carries and encrypts the call audio between the two phones |
| **Coturn (TURN)** | Sonjog | Relays audio when phones cannot reach each other directly (common on Bangladeshi mobile data, which uses CGNAT) |
| **Asterisk** | Sonjog | Only voice prompts (for example "no balance") and voicemail. It does not route calls. |
| **Billing** | Sonjog | Prepaid, per minute. A call is cut when the balance runs out. App-to-app calls are currently charged too. |

**The app never touches the PBX's admin interface.** Accounts are created and looked up
through the backend only, so decompiling the app does not give anyone control of the
PBX.

## How a call reaches a sleeping phone

This is the hardest part of the system and the reason push exists.

1. The caller's app sends the call (a SIP `INVITE`) to Kamailio.
2. Kamailio finds no live connection for the callee: the app is asleep.
3. Kamailio holds the call for up to 25 seconds and sends a high-priority push through
   Firebase to the callee's phone.
4. Android wakes the app. The app shows the system's incoming-call screen (on the lock
   screen if needed) and connects to Kamailio.
5. Kamailio delivers the held call. The phone rings for up to another 25 seconds.
6. If the user answers, audio flows. If they decline, the app tells the backend, and the
   caller hears "declined".

End to end this takes about 2–5 seconds. WhatsApp works the same way, for the same
reason: a closed app keeps no connection of its own, and a push is the only way to
reach it.

When the app is open and connected, steps 2–4 are skipped and the phone rings in about a
second.

**One limit no app can avoid:** if the user *force-stops* the app from Android settings,
no push reaches it until they open it again. Swiping it away from recent apps is fine.

## Servers and environments

| Environment | Status | Notes |
|---|---|---|
| **CloudPBX** (`cloudpbx.sonjog.net`) | Used today. Live system with real customers. | WebSocket `wss://cloudpbx.sonjog.net/ws`, API `https://cloudpbx.sonjog.net/api/v1`. Treat the admin panel as read-only. |
| **Dedicated server** | Planned | Sonjog will move to its own backend, server and PBX under the **same domain**, so the app's addresses should not change. Re-test everything after the move. |
| **Local test PBX** | Retired | An Asterisk 20 in WSL on the developer's PC, used before the CloudPBX was available. See `tools/local-pbx/README.md`. |

The server addresses come from configuration and from the backend at sign-in, never
from hard-coded values, so a server move needs no code change.

## How the app is built (short version)

The detailed code guide will be in docs/03-code-guide.md. The key ideas:

- **Expo with development builds**, Expo Router for screens. Each screen is a file in
  `app/`. The incoming-call screen `app/incoming.tsx` is reachable as the deep link
  `sonjog://incoming`, so its path must not change.
- **Call logic is kept out of the screens.** A `CallService` interface owns registration
  state, call state, mute and speaker. `SipCallService` is the real one (JsSIP +
  react-native-webrtc). `FakeCallService` drives the screens on timers for demos. No
  screen imports a SIP or WebRTC library.
- **The backend is behind an `ApiClient` interface** in the same way: `HttpApiClient` is
  real, `FakeApiClient` has sample data.
- **Native calling UI and push** come from `expo-callkit-telecom`, which uses Android's
  Telecom framework. It shows the incoming call before JavaScript has even started.
- **Two small native modules of our own** in `modules/`: `call-decline` (sends a decline
  to the backend even when the app is not running) and `device-settings` (checks and
  opens the phone settings that calls depend on).

## Main libraries

| Need | Library |
|---|---|
| Framework | Expo 56.0.24, React Native 0.85.3 (New Architecture) |
| Screens and navigation | Expo Router |
| SIP signalling | JsSIP 3.14 |
| Audio and media | react-native-webrtc 124 |
| Incoming-call UI and push | expo-callkit-telecom 1.0.1 (+ expo-notifications) |
| Earpiece, speaker, proximity sensor | react-native-incall-manager |
| Session storage | expo-secure-store |

Exact versions are pinned in `package.json`.
