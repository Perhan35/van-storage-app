# Contributing & Running the App

This document lists every command you need to install, run, test and deploy **My Inventory**. It is split by what you have installed locally:

1. [Prerequisites](#prerequisites)
2. [Install](#install)
3. [Run locally — no Android SDK needed](#run-locally--no-android-sdk-needed)
4. [Run locally — with the Android SDK / emulator](#run-locally--with-the-android-sdk--emulator)
5. [Run on a physical Android phone](#run-on-a-physical-android-phone)
6. [Run on a physical iPhone — without the App Store](#run-on-a-physical-iphone--without-the-app-store)
7. [Type-checking and linting](#type-checking-and-linting)
8. [Building and deploying](#building-and-deploying)
9. [Troubleshooting](#troubleshooting)

---

## Prerequisites

Required for every workflow:

- **Node.js** ≥ 22.13 (or ≥ 24.3 / ≥ 26) — required by React Native 0.88; `node --version`
- **npm** ≥ 10 — `npm --version` (or `pnpm` / `yarn`, but the lockfile is `package-lock.json`)
- **Git** — `git --version`

Optional, depending on the workflow:

- **Expo Go** app on your phone — for the no-SDK workflow ([Android](https://play.google.com/store/apps/details?id=host.exp.exponent) / [iOS](https://apps.apple.com/app/expo-go/id982107779))
- **Android Studio** + Android SDK + an emulator — for the SDK workflow
- **EAS CLI** + an [Expo account](https://expo.dev) — for cloud builds and store deployment
- **Java JDK 17** — only if you produce a local APK without EAS

---

## Install

Clone and install dependencies:

```bash
git clone <repo-url> my-inventory-app
cd my-inventory-app
npm install
```

That's it — Expo handles native dependency linking automatically. There is no `pod install` step because we don't ship a custom iOS native module set, and no Android Gradle sync because we don't keep an `android/` folder in the repo (managed workflow).

---

## Run locally — no Android SDK needed

You have three zero-SDK options. Pick whichever fits your machine.

### Option A — Expo Go on your phone (easiest)

This is the recommended way to develop without installing Android Studio.

```bash
npm start
```

This starts the Metro bundler and prints a QR code in the terminal.

1. Make sure your phone and your computer are on the **same Wi-Fi network**.
2. Open the **Expo Go** app on the phone.
3. Scan the QR code (Android: from inside Expo Go; iOS: with the Camera app).
4. The app loads on your phone and reloads automatically on every save.

If your network blocks LAN connections, force a tunnel:

```bash
npx expo start --tunnel
```

### Option B — Web browser (fastest iteration loop)

The app fully runs in a browser via `react-native-web`, which is great for UI iteration:

```bash
npm run web
```

This opens `http://localhost:8081` in your default browser. SQLite runs in a Web Worker, so all features (zones, items, import/export) work — only native share sheets fall back to a plain file download.

### Option C — iOS Simulator (macOS only, no Android needed)

If you're on a Mac with Xcode installed:

```bash
npm run ios
```

This boots the iOS Simulator and installs the app via Expo Go. No Android SDK required at all.

---

## Run locally — with the Android SDK / emulator

If you've installed Android Studio and have an emulator (or a USB-debugging device) configured:

```bash
# 1. Make sure an emulator is running, or a device is connected:
adb devices

# 2. Boot the app on it
npm run android
```

This builds a JS bundle, opens Metro, installs Expo Go on the target, and launches the project inside it.

To explicitly target one device when several are connected:

```bash
adb devices                                  # find the serial
npx expo start --android --device <serial>
```

### Running a custom dev client (instead of Expo Go)

If you ever add a native module not bundled in Expo Go, generate a development build:

```bash
npx expo prebuild              # creates the android/ folder
npx expo run:android           # compiles and installs the dev client
```

`expo run:android` requires the Android SDK, an `ANDROID_HOME` env var, and JDK 17. After this, every subsequent run is just `npm start` + open the dev client on the device.

---

## Run on a physical Android phone

There are three ways to get the app onto a real phone, in increasing order of "production-likeness".

### 1. Expo Go (development, fastest)

Same as [Option A above](#option-a--expo-go-on-your-phone-easiest). Code changes hot-reload immediately. Best for daily development.

### 2. USB-debugging via ADB (development, with Android SDK)

Plug the phone into your computer with a USB cable, enable **Developer options → USB debugging** on the phone, then:

```bash
adb devices                    # confirm the phone shows up
npm run android                # builds + installs + launches
```

To stream logs from the device:

```bash
adb logcat | grep -i "ReactNative\|Expo\|myinventory"
```

### 3. Standalone APK (no computer needed afterwards)

This is what you want if you just need the app installed on your phone permanently, with no Metro bundler running. Two paths:

#### 3a. Cloud build with EAS (recommended — no Android SDK on your machine)

```bash
# One-time setup
npm install -g eas-cli
eas login
eas build:configure          # only if eas.json is missing — already present in this repo

# Build a preview APK in the cloud
eas build --profile preview --platform android
```

When the build finishes, EAS prints a download URL. Open it from the phone's browser and tap the APK to install (you'll need to allow "Install unknown apps" for your browser the first time).

The `preview` profile is defined in [eas.json](eas.json) and produces an APK directly installable without the Play Store.

#### 3b. Local APK build (requires Android SDK + JDK 17)

```bash
eas build --profile preview --platform android --local
```

Same APK, but built on your machine. Slower the first time, no cloud minutes used.

#### Installing the APK

```bash
# Via USB (with adb)
adb install -r path/to/my-inventory.apk

# Or transfer the APK file to the phone (email, USB, cloud drive) and tap it
```

---

## Run on a physical iPhone — without the App Store

iOS is much stricter than Android: there is no "download an `.ipa` and tap to install".
Every app must be **signed with a provisioning profile tied to your device**. What that
costs you depends on your Apple account:

| | Free Apple ID | Apple Developer Program |
| --- | --- | --- |
| Price | €0 | $99 / year |
| App expiry before it stops opening | **7 days** (re-sign to renew) | 1 year |
| Sideloaded apps at once | 3 max | unlimited |
| Over-the-air install (`.ipa` via a link) | ❌ | ✅ (Ad Hoc) |
| Build & sign in GitHub Actions | ❌ (see note below) | ✅ |

You do **not** need to pay to run the app on your own iPhone — a free Apple ID is enough,
you just re-sign every 7 days. The two options below both produce your real standalone app
(its own "My Inventory" icon), **not** Expo Go.

Both require a Mac with **Xcode** and **CocoaPods** (one-time install):

```bash
brew install cocoapods
```

### Option 1 — Direct cable install (`expo run:ios`)

Simplest path. Plug the iPhone into the Mac with a USB cable, then:

```bash
npm run iphone:release
```

Xcode compiles the app and installs it straight onto the connected phone. On the **first**
run:

1. When prompted for signing, pick your **Personal Team** (your free Apple ID) in Xcode, or
   let the CLI open Xcode so you can select it under *Signing & Capabilities*.
2. On the phone, trust the developer certificate: **Settings → General → VPN & Device
   Management → (your Apple ID) → Trust**.

The app then works for **7 days**; once it has expired, re-run the same command to renew the
signing profile and reinstall. [scripts/run-iphone.sh](scripts/run-iphone.sh) does the renewal
only when the profile is missing or expired, which plain `expo run:ios` does not do.
SQLite data is preserved across reinstalls (as long as you don't delete the app).

### Option 2 — Standalone `.ipa` + SideStore (auto-refresh, no weekly cable)

To avoid plugging in every 7 days, build an unsigned `.ipa` and let **SideStore** sign it
with your free Apple ID and **renew it automatically over Wi-Fi**. Build the file with the
helper script:

```bash
./scripts/build-ios-ipa.sh
# → dist/MyInventory-vX.Y.Z.ipa
```

The script runs `expo prebuild`, `pod install`, an unsigned Release build, and packages the
result into an `.ipa`. It does **not** sign anything — SideStore does that on the device.
Then:

1. Install **SideStore** on the iPhone following the official bootstrap at
   [sidestore.io](https://sidestore.io) (pairing file + anisette server — the exact steps
   depend on your iOS version, hence the link to the always-current source). This is the only
   step that needs a computer, once.
2. In SideStore: **My Apps → +** → pick your `MyInventory-vX.Y.Z.ipa` → SideStore signs
   and installs it.
3. SideStore renews the 7-day certificate on its own before it expires, as long as the phone
   can reach its anisette server over Wi-Fi.

> **Simpler alternative: [AltStore](https://altstore.io).** Same idea and easier to set up,
> but its background refresh needs your **Mac to stay awake on the same Wi-Fi**. SideStore
> refreshes without the Mac, which is why it's the better fit for a set-and-forget install.

Rebuild the `.ipa` and re-import it in SideStore only when you ship a new app version — the
weekly renewal is handled for you.

### Note — why there is no iOS GitHub Actions build

Unlike the [Android CI workflow](#github-actions--automated-apk-build--shareable-release),
iOS can't be built-and-shipped from GitHub Actions on a free account: free certificates last
only 7 days, can't be exported for a headless runner, and Ad Hoc / over-the-air distribution
requires the paid Apple Developer Program. A cloud-built `.ipa` therefore couldn't be
installed on your phone anyway. The paid path (macOS runner + Ad Hoc signing secrets +
`itms-services://` OTA install) is the equivalent of the Android workflow — see the
[iOS build section](#ios) for the EAS-based route.

---

## Type-checking and linting

The project ships with TypeScript but no test runner or linter is currently configured.

```bash
# Type-check the whole project
npx tsc --noEmit
```

There is no `npm test` script — if you add tests, wire them up in [package.json](package.json) under `scripts`.

---

## Building and deploying

### EAS build profiles

The `--profile` flag passed to `eas build` selects a profile defined under `"build"` in [eas.json](eas.json). This project currently defines two:

| Profile | Output | Use case |
| --- | --- | --- |
| `preview` | Android **APK** | Sideload onto a phone for testing without the Play Store |
| `production` | Android **AAB** (App Bundle) | Upload to the Play Console for release |

Pass whichever you want with `--profile`:

```bash
eas build --platform android --profile preview      # APK for direct install
eas build --platform android --profile production   # AAB for the Play Store
```

Profile names are **not fixed** — they're just keys in `eas.json`. The Expo defaults from `eas build:configure` are `development`, `preview`, and `production`, but you can rename them or add your own (e.g. `staging`, `qa`, `internal`) and reference them the same way:

```jsonc
// eas.json
{
  "build": {
    "preview":    { "android": { "buildType": "apk" } },
    "staging":    { "android": { "buildType": "apk" }, "channel": "staging" },
    "production": { "android": { "buildType": "app-bundle" } }
  }
}
```

```bash
eas build --platform android --profile staging
```

See the [Expo docs on build profiles](https://docs.expo.dev/build/eas-json/) for the full list of available options (env vars, channels, resource class, distribution, etc.).

### Android — Play Store (AAB)

The `production` profile in [eas.json](eas.json) builds an Android App Bundle, which is the format the Play Store expects:

```bash
eas build --profile production --platform android
```

To submit the resulting AAB to the Play Console automatically:

```bash
eas submit --platform android --latest
```

You'll need to have configured a service account in `eas.json` under a `submit` section the first time.

### Bumping the version

Update both fields before producing a release build:

- `version` in [package.json](package.json)
- `version` in [app.json](app.json) (Expo also auto-increments `versionCode` per EAS build)

### iOS

No iOS build profile is defined yet. To add one, extend [eas.json](eas.json) with an `ios` block under `production` and run:

```bash
eas build --profile production --platform ios
```

You'll need an Apple Developer account.

### GitHub Actions — automated APK build & shareable Release

Pushing a version tag builds a signed Android APK on a GitHub-hosted runner (no EAS cloud) and
attaches it to a GitHub Release, giving you a stable download link you can share with anyone
(e.g. for sideloading onto a family member's phone). Workflow: [.github/workflows/build-android.yml](.github/workflows/build-android.yml).

#### One-time setup — signing keystore & secrets

Android refuses to install an update if it's signed with a different key than the currently
installed app, so CI must always sign with the same keystore. Pick **one** of the two options
below depending on whether a phone already has a build installed from EAS.

**Option 1 — generate a brand-new keystore** (only if no app is installed anywhere yet, or you're
fine reinstalling on every device):

```bash
keytool -genkeypair -v -keystore release.jks -alias my-inventory \
  -keyalg RSA -keysize 2048 -validity 10000 -storetype JKS
base64 -i release.jks | pbcopy   # macOS: copies base64 to the clipboard
```

**Option 2 — reuse the existing EAS keystore** (required if a phone already has a build installed
from `eas build`, so future GitHub Actions builds can install as updates instead of conflicting):

```bash
eas credentials -p android
# → select build profile "preview" (or whichever profile was used to build the installed app)
# → "credentials.json: Upload/Download credentials between EAS servers and local json"
# → Download
```

This writes `credentials.json` plus the keystore file (path shown inside `credentials.json`,
e.g. `credentials/android/keystore.jks`) to your project directory. Read the file to get the
values you need:

```bash
cat credentials.json
# {
#   "android": {
#     "keystore": {
#       "keystorePath": "credentials/android/keystore.jks",
#       "keystorePassword": "...",
#       "keyAlias": "...",
#       "keyPassword": "..."
#     }
#   }
# }
base64 -i credentials/android/keystore.jks | pbcopy   # macOS: copies base64 to the clipboard
```

Use `keystorePassword`, `keyAlias`, and `keyPassword` from that file as the corresponding secret
values below. Once the secrets are saved in GitHub, delete the local copies —
they contain plaintext passwords and must never be committed:

```bash
rm -rf credentials.json credentials/
```

With either option, back up the keystore file itself somewhere safe (e.g. a password manager or
encrypted drive) — if it's lost, no future build can update an existing install. It must stay out
of git (`.gitignore` already ignores `*.jks`).

In **GitHub → Settings → Secrets and variables → Actions**, add these repository secrets:

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | base64 content of the keystore file (copied above) |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore password (chosen, or from `credentials.json`) |
| `ANDROID_KEY_ALIAS` | the key alias (chosen, or `keyAlias` from `credentials.json`) |
| `ANDROID_KEY_PASSWORD` | the key password (chosen, or `keyPassword` from `credentials.json`) |

#### Triggering a build

The app version lives in `expo.version` in [app.json](app.json) — it's the single source of
truth: the app displays it in Settings, and CI reads the same field to name the APK and to derive
the Android `versionCode`.

```bash
# Run from the repo root, on main. Replace 0.x.x with the new version.

# 1. Bump the version (package.json + package-lock.json, then app.json)
npm version 0.x.x --no-git-tag-version
sed -i '' -E 's/("version": )"[^"]+"/\1"0.x.x"/' app.json

# 2. Commit and tag
git commit -m "chore: bump version to 0.x.x" app.json package.json package-lock.json
git tag -a v0.x.x -m v0.x.x

# 3. Push the commit and the tag — the tag triggers the build
git push origin main v0.x.x
```

A few minutes later a GitHub Release `v0.x.x` appears with `my-inventory-v0.x.x.apk`
attached — share that release page's link. Anyone with the link can download the APK and
install it directly (allowing "install unknown apps" the first time).

You can also trigger a test build without cutting a tag, using the **Run workflow** button on
the Actions tab (`workflow_dispatch`); this uploads the APK as a build artifact instead of
creating a Release.

### Web

To produce a static web bundle (deployable to Netlify, Vercel, GitHub Pages, …):

```bash
npx expo export --platform web
# output goes to dist/
```

---

## Troubleshooting

**`Error: Cannot find module 'expo'`** — run `npm install` from the project root.

**Metro is stuck on "Loading..." on the phone** — your phone and computer aren't on the same network, or a firewall is blocking port 8081. Use `npx expo start --tunnel`.

**`adb: device unauthorized`** — unplug, replug, and tap "Allow USB debugging" in the prompt that appears on the phone screen.

**`SDK location not found`** — set `ANDROID_HOME` (e.g. `export ANDROID_HOME=$HOME/Library/Android/sdk` on macOS) or run the no-SDK workflow above.

**Build fails on EAS with "Invalid project ID"** — the `eas.projectId` in [app.json](app.json) is tied to a specific Expo account. Run `eas init` to claim a new project ID for your own account.

**Database doesn't reset between builds** — SQLite data is stored on the device; uninstall the app or clear its app data from Android settings to start fresh.

**Web SQLite worker crashes on second launch** — see the comment in [src/db/schema.ts](src/db/schema.ts): column additions are handled via `PRAGMA table_info` checks rather than `ALTER TABLE` retries because the worker doesn't surface duplicate-column errors as catchable exceptions.
