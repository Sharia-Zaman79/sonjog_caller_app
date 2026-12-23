# 05 — Builds and releases

Last updated: 2026-12-23

## The two kinds of build

| | Development (debug) build | Release build |
|---|---|---|
| Used for | Daily development | Giving the app to testers; later the Play Store |
| JavaScript | Loaded from Metro on the PC. Changes arrive with `r`. | Bundled inside the APK. Needs no PC. |
| Speed from a push (cold start) | Slow (about 36 s on the test phone). Answering from the lock screen can fail because the server stops waiting after 25 s. | Fast. **Test lock-screen and push behaviour on a release build.** |
| JavaScript logs | In Metro | None (`__DEV__` is false). Native logs still appear in `adb logcat`. |
| Demo controls (`CallSimulator`) | Available in `fake` mode | Must never ship |

## Building a release APK

The `.env.local` values are bundled into the APK at build time. Before building, check
that `.env.local` has `EXPO_PUBLIC_CALL_SERVICE=sip` and the correct
`EXPO_PUBLIC_API_BASE_URL`. A release built in `fake` mode runs entirely on demo data.

```powershell
cd android
.\gradlew.bat app:assembleRelease -PreactNativeArchitectures=arm64-v8a --max-workers=2
cd ..
```

- The output is `android\app\build\outputs\apk\release\app-release.apk`.
- The build takes about 2–20 minutes, depending on what is cached.
- Use Wi-Fi or a wired connection, not a phone hotspot (see 02-setup).
- `arm64-v8a` covers nearly all current Android phones. Remove the flag to build all
  architectures, which gives a larger APK and needs more RAM.

Install it on a connected phone with:

```sh
adb install -r android\app\build\outputs\apk\release\app-release.apk
```

Or send the file to the tester. They must allow installs from unknown sources.

**Keep a copy of every APK you hand out**, outside `android/` (which prebuild wipes),
named with the date. Example: `SonjogCall-test-2026-12-17.apk`. Record its SHA-256 so
you can tell later which build someone has.

## Checks before handing out an APK

1. `npx tsc --noEmit` shows no errors and `npm test` passes.
2. **No secrets in the bundle.** Search the bundled JavaScript inside the APK for:
   - a known SIP password or username of the test account
   - `EXPO_PUBLIC_SIP`

   None should be found. Field names such as `sip_password` are fine; values are not.
3. Install it on a real phone and test:
   - sign-in
   - an outgoing call
   - an incoming call with the app open
   - an incoming call with the app closed and the screen locked: answer, and also
     decline
4. Bump the version code (below) if anyone already has an earlier APK.

## Signing

**Today's release APKs are signed with the development key** (`android/app/debug.keystore`,
from the Expo template). That is fine for testing, but:

- A development-key APK **cannot be uploaded to the Play Store**.
- Anyone can sign an app with that key, so it proves nothing about who built it.

**Before a real release:**

- Create a real upload key, decide who keeps it, and keep a backup. If the key is lost,
  the app can never be updated under the same listing.
- Configure signing through a config plugin or EAS, never by editing `android/` by hand.
- Keystore files (`*.jks`, `*.keystore`) and their passwords never go into git. They are
  already in `.gitignore`.

**Changing keys means reinstalling.** A phone that has the development-key build cannot
update to a real-key build: it must uninstall first, which also signs the user out.
An APK signed with the *same* key installs over the old one and keeps the user signed in.

## Version numbers

- `versionCode` is a whole number that Android uses to decide whether an APK is newer.
  **Increase it for every APK you hand out.** Today it is still `1`.
- `versionName` is what users see (`1.0.0`, from `app.json` `version`).
- Set `versionCode` in `app.json` under `android.versionCode` and run
  `npx expo prebuild --clean`. Do not edit `android/app/build.gradle`.

## Release history

| Date | File | Signed with | Notes |
|---|---|---|---|
| 2026-12-17 | `SonjogCall-test-2026-12-17.apk` (`versionCode 1`) | Development key | First test release. Includes the hang-up guard and the decline speed fix. SHA-256 `BDE514B0…3D40E3`. |

## Before the first Play Store release

1. Real upload key (see Signing).
2. Remove fakes and demo data from release builds. Today the release bundle still
   contains `FakeApiClient`'s sample data.
3. Review the merged Android manifest and remove permissions the app does not use.
   Storage permissions are already removed; the camera is blocked until video exists.
4. A privacy policy, and the Play Console *Data safety* form. This becomes more
   important once location is collected.
5. Play Store listing: name, icon, screenshots, description.
6. Test on several brands (at least Xiaomi and Samsung) on mobile data.
