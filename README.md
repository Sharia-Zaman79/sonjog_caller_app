# Sonjog Call

Sonjog Call is an Android app that lets Sonjog's customers call each other by voice over
the internet, like WhatsApp or Messenger calling. It runs on Sonjog's own telephony
platform: each user's phone number is an extension on Sonjog's PBX, not a number on the
public phone network.

The app is built with Expo (SDK 56) and React Native, in TypeScript. Android only for
now.

## Start here

Read these in order:

1. [docs/01-overview.md](docs/01-overview.md): what the app does and how the whole system fits together.
2. [docs/07-status-roadmap.md](docs/07-status-roadmap.md): what works today, what is broken, what comes next.
3. [CLAUDE.md](CLAUDE.md): the project's rules, decisions and open questions. It is written as instructions for the AI assistant used on this project, but every rule in it applies to people too.

## Documentation

| File | Contents |
|---|---|
| [docs/01-overview.md](docs/01-overview.md) | The product, the server side, and how the parts talk to each other |
| [docs/02-setup.md](docs/02-setup.md) | Setting up a Windows PC and a phone from zero |
| docs/03-code-guide.md *(to be written)* | Folder by folder: what each part of the code does |
| docs/04-flows.md *(to be written)* | Sign-in, outgoing call, incoming call, decline and sign-out, step by step |
| [docs/05-build-release.md](docs/05-build-release.md) | Debug and release builds, APKs, signing |
| docs/06-troubleshooting.md *(to be written)* | Problems already met and how they were solved |
| [docs/07-status-roadmap.md](docs/07-status-roadmap.md) | Current status, known problems, plans |
| docs/08-decisions.md *(to be written)* | Important decisions and why they were made |
| [tools/local-pbx/README.md](tools/local-pbx/README.md) | The local test PBX used before the CloudPBX was available |

## Rules you must know on day one

- **The app cannot run in Expo Go, or in a web browser.** It needs native calling and
  audio libraries. Development uses a *development build* installed on a real Android
  phone. An emulator is not enough for calls.
- **Never edit the `android/` folder by hand.** `npx expo prebuild` regenerates it and
  your changes are lost. Native settings go into `app.json` through config plugins.
- **Secrets are not in git.** `google-services.json`, `.env.local` and signing keys are
  gitignored and are handed over privately. SIP and login credentials come from the
  backend at sign-in, never from the code.
- **Every dependency is pinned to an exact version.** The Expo SDK,
  `react-native-webrtc` and `@config-plugins/react-native-webrtc` must match the
  compatibility table in that plugin's README. Do not upgrade one alone.
- **`npm install` also applies a patch** to `expo-callkit-telecom` (from `patches/`,
  through `patch-package`). If you upgrade that library, re-check the patch.

## Quick start

Full instructions are in [docs/02-setup.md](docs/02-setup.md). In short, with the Android SDK installed
and a phone connected over USB with USB debugging on:

```sh
npm install
npx expo prebuild
npx expo run:android
```

The first native build takes a long time. After that, for daily work:

```sh
npm run phone
```

This re-creates the USB port forward to Metro (`adb reverse tcp:8081 tcp:8081`, lost
whenever the cable is unplugged) and opens the app on the phone.

Unit tests (only the call-state rules are unit-tested): `npm test`.
Type check: `npx tsc --noEmit`.
