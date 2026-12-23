# 02 — Setup: from zero to a call on your phone

Last updated: 2026-12-23

This guide assumes Windows, which is what the project has been developed on. It should
work on macOS or Linux with the usual path changes.

## What you need

| Item | Notes |
|---|---|
| A Windows PC | 8 GB RAM works, but only with the low-memory build flags below. More is better. |
| **An Android phone** (Android 8.0 or newer) and a USB cable | An emulator is not enough: calls, push, the lock screen and audio must be tested on a real phone. |
| Node.js | Developed with Node 24.12.0. |
| JDK 17 | Developed with Microsoft OpenJDK 17.0.21. Set `JAVA_HOME` to it. |
| Android SDK | Install Android Studio, or just the command-line tools. Set `ANDROID_HOME` (usually `C:\Users\<you>\AppData\Local\Android\Sdk`) and add `platform-tools` to `PATH`, so `adb` works. |
| Git | |
| A Sonjog test account | An account created in Sonjog's admin panel (a number such as `10079`, plus a portal password). Ask the project owner. |

## Files you must get privately

These are **not in git** and must never be committed or shared in chat or screenshots.

| File | Where it goes | Where to get it |
|---|---|---|
| `google-services.json` | Project root | Firebase config for package `net.sonjog`. From the project owner or Sonjog's Firebase project. Without it, the build has no push: the phone will not ring while the app is closed. |
| `.env.local` | Project root | Create it yourself from `.env.example` (below). |

## Step 1 — Get the code and install

```sh
git clone <repository URL>
cd sonjog_caller_app
npm install
```

`npm install` also runs `patch-package`, which applies the patch in `patches/` to
`expo-callkit-telecom`. You should see `expo-callkit-telecom@1.0.1 ✔` at the end.

## Step 2 — Create `.env.local`

Copy `.env.example` to `.env.local` and set:

```sh
EXPO_PUBLIC_CALL_SERVICE=sip
EXPO_PUBLIC_API_BASE_URL=https://cloudpbx.sonjog.net/api/v1
```

- `sip` uses the real PBX and backend. `fake` runs the whole app on timers with demo
  controls and sample data, with no server at all. Use it to work on screens offline.
- **No passwords go in this file.** SIP credentials come from the backend after sign-in.
- Expo reads these values when Metro bundles the app. After changing them, restart
  Metro with `npx expo start --dev-client --clear`.

## Step 3 — Prepare the phone

1. Enable **Developer options** (tap *Build number* seven times in *About phone*).
2. Turn on **USB debugging**. On Xiaomi phones also turn on **Install via USB** and
   **USB debugging (Security settings)**.
3. Connect the phone and accept the "Allow USB debugging?" prompt.
4. Check that the phone is listed:

   ```sh
   adb devices
   ```

## Step 4 — Generate the native project

```sh
npx expo prebuild
```

This creates the `android/` folder from `app.json` and the config plugins. **Never edit
`android/` by hand**: the next `prebuild --clean` throws your changes away. Run
`npx expo prebuild --clean` again whenever `app.json` plugins or native packages change.

## Step 5 — Build and install the development build

On a PC with plenty of RAM:

```sh
npx expo run:android
```

**On a PC with about 8 GB of RAM**, the full build runs out of memory: the C++ compiler
crashes. Build for the phone's architecture only, with one worker, then install:

```powershell
cd android
.\gradlew.bat app:assembleDebug -PreactNativeArchitectures=arm64-v8a --max-workers=1
adb install -r app\build\outputs\apk\debug\app-debug.apk
cd ..
```

- The first build takes 15–20 minutes. Later native builds take a few minutes.
- Gradle downloads large files from Maven. Over a **phone hotspot** these downloads
  have failed with `bad_record_mac`; use a normal Wi-Fi or wired connection for native
  builds.

## Step 6 — Start Metro and open the app

```sh
npm run phone
```

This runs `adb reverse tcp:8081 tcp:8081` (the phone reaches Metro on the PC through
USB) and starts Metro. The development build opens straight into Metro. If the cable
was unplugged, run `adb reverse tcp:8081 tcp:8081` again.

## Step 7 — First run on the phone

1. Sign in with the test account (number or email, and the portal password).
2. On the dial pad, allow the permissions the app asks for:
   - microphone
   - notifications
   - Bluetooth (optional)
3. If the dial pad shows a warning icon, open **Call settings** and fix each item.
   - On Xiaomi, turn on **Autostart**.
   - Allow full-screen notifications.
4. The status at the top of the dial pad should become **Ready**.
5. Make a test call to a second test account: another phone, or Sonjog's browser
   softphone.

**Use mobile data on the phone if calls do not connect.** Some networks (including the
developer's residential-hall Wi-Fi) reset connections to `cloudpbx.sonjog.net`. If the
app keeps showing "reconnecting", try mobile data before suspecting the code.

## How a change reaches the phone

| You changed | What to do |
|---|---|
| A screen or style | Nothing: Fast Refresh applies it automatically |
| Code in `src/` (call layer, session, API) | Press `r` in the Metro terminal to reload |
| `.env.local` | Restart Metro with `--clear` |
| A native library, `app.json` plugins or permissions, `modules/` Kotlin code, or the library patch | Native rebuild (Step 5). If `app.json` plugins changed, run `npx expo prebuild --clean` first. |

## Daily checks

```sh
npx tsc --noEmit   # type check, must show no errors
npm test           # unit tests of the call-state rules (src/call/transitions.ts)
```

Only `src/call/transitions.ts` has unit tests, on purpose. Ask before adding tests
elsewhere.

## Reading logs

- **JavaScript logs** appear in the Metro terminal (debug builds only).
- **Native logs** (push, the call UI, decline, audio) come from `adb logcat`, for example:

  ```sh
  adb logcat | findstr /i "CallDecline ExpoCallKitTelecom InCallManager"
  ```

- SIP is logged in full in debug builds. When a call fails, that SIP trace is the main
  evidence.
- Push tokens and passwords must never be pasted into chats or tickets unmasked.
