# Dependency Upgrades

Newest first. This app is an Expo-managed React Native project, so "latest compatible"
means the versions certified by the installed Expo SDK, not necessarily the newest tag on
npm. Native modules are pinned by `npx expo install --fix`; pure-JS libraries are bumped
to their npm-latest.

## 2026-12-18 — Expo SDK 58.0 → 58.1 (latest stable)

_App version unchanged (0.10.1). Expo SDK 59 exists only as a pre-release (`next`), so
SDK 58 is the newest stable target._

### What changed

| Package | From | To | Notes |
|---------|------|-----|-------|
| expo | 58.0.25 | 58.1.4 | SDK minor — Metro 0.88.2 |
| react-native | 0.88.1 | 0.88.2 | SDK-pinned |
| react-native-screens | 4.30.1 | 4.31.0 | SDK-pinned |
| react-native-worklets | 0.13.0 | 0.13.3 | SDK-pinned |
| expo-router | 58.0.31 | 58.1.1 | |
| expo-file-system | 58.0.13 | 58.0.18 | |
| expo-notifications | 58.1.9 | 58.1.12 | |
| expo-sharing | 58.0.23 | 58.0.24 | |
| expo-splash-screen | 58.0.14 | 58.0.15 | |
| expo-sqlite | 58.0.17 | 58.0.19 | Web worker loading reworked (see below) |
| expo-status-bar | 58.0.5 | 58.0.6 | |
| @lodev09/react-native-true-sheet | 4.2.2 | 4.2.3 | |
| @radix-ui/react-dialog | 1.3.5 | 1.3.6 | |
| @radix-ui/react-presence | 1.1.14 | 1.1.15 | |
| @types/react | 19.3.0 | 19.3.4 | |
| i18next | 27.1.2 | 27.2.15 | |
| react-i18next | 18.0.1 | 18.0.3 | |
| react-native-paper | 5.15.4 | 5.15.5 | |
| reanimated-color-picker | 5.1.3 | 5.3.0 | No API change; one CSS gradient on web / Reanimated 4.7+ |

### Code / config changes required

None. Checked against the release notes:

- **expo-sqlite 58.0.18 (web):** a *synchronous* call now throws until the WASM worker has
  loaded. The app only uses the async API (`openDatabaseAsync`, see
  [`database.ts`](../src/db/database.ts)), so it is not affected.
- **expo-router 58.1:** changes are around `Protected` guards, `removeRoutes`, external
  redirects and Screens 5 — none used here. Note: a screen navigated to again with the
  **same params** no longer re-renders.
- **expo 58.1.1:** Metro 0.88 resolution changes are opted out by Expo's default config;
  [`metro.config.js`](../metro.config.js) only adds the `wasm` asset extension.
- **reanimated-color-picker 5.1.4–5.3.0:** no breaking change for `ColorPicker`, `Panel1`,
  `HueSlider`, `ColorPickerRef`, `onChangeJS`.

### Held back — newer than Expo SDK 58 validates

`npm outdated` still lists these; Expo 58 pins the current versions, and `expo-doctor`
would fail on a mismatch. Revisit with Expo SDK 59.

| Package | Pinned | npm-latest |
|---------|--------|-----------|
| react / react-dom | 19.3.0 | 19.3.1 |
| react-native | 0.88.2 | 0.89.1 |
| react-native-reanimated | 4.7.1 | 4.8.1 |
| react-native-gesture-handler | 3.3.0 | 3.5.1 |
| react-native-svg | 15.16.0 | 15.16.2 |
| react-native-web | 0.21.4 | 0.22.0 |
| react-native-worklets | 0.13.3 | 0.14.2 |
| @react-native-community/datetimepicker | 9.2.1 | 9.3.1 |
| @react-native-community/slider | 5.2.1 | 5.2.2 |
| typescript | 6.0.3 | 7.1.2 (major, not tried) |

### Verification

- `npx tsc --noEmit` — passes.
- `npx expo-doctor` — **20/20 checks pass**; `npx expo install --check` — up to date.
- `npx expo export --platform all` — iOS, Android and web bundle successfully.
- Web, side by side with the old dependencies: the 8 screens render the same
  accessibility tree (the game screen differs only by its random question) and show the
  same console errors — only the pre-existing web warning
  "`<button>` cannot contain a nested `<button>`" (from react-native-paper's `FAB.Group`
  on the map: it gives `accessibilityRole="button"` to both the action wrapper and the
  FAB's container; web only, left as is on purpose). Tried on the new version: add an item
  (×5, Summer) and reload, take 2 of 5 out ("2 of 5 out" in zone, search, Items Out),
  search → result opens the map with the zone highlighted, Items Out → item opens its
  zone, the zone colour picker. `npx expo config --type introspect` runs all config
  plugins without error; `npm ls` shows no invalid or missing (non-optional) dependency.
- Possibly better: over 6 reloads of a zone page, the SQLite web error
  "createSyncAccessHandle … another open Access Handle" appeared once on the old version
  and not on the new one. Consistent with the expo-sqlite 58.0.18 web-worker rework, but
  not proven by so few tries.
- **Not verified:** native iOS / Android builds on a device or simulator.

## 2026-07-08 — Expo SDK 55 → 57

_Upgrade date: 2026-07-08. App version bumped **1.2.0 → 2.0.0** (major)._

This app is an Expo-managed React Native project, so "latest compatible" means the
versions certified by the installed Expo SDK, not necessarily the newest tag on npm.
Native modules are pinned by `npx expo install --fix`; pure-JS libraries are bumped to
their npm-latest.

### What changed

| Package | From | To | Notes |
|---------|------|-----|-------|
| expo | 55.0.18 | 57.0.4 | Two-major SDK jump |
| react-native | 0.83.6 | 0.86.0 | SDK-pinned |
| react | 19.2.0 | 19.2.3 | SDK-pinned |
| react-dom | 19.2.0 | 19.2.3 | SDK-pinned |
| react-native-reanimated | 4.2.1 | 4.5.0 | SDK-pinned |
| react-native-worklets | 0.7.4 | 0.10.0 | SDK-pinned |
| react-native-screens | 4.23.0 | 4.25.2 | SDK-pinned |
| react-native-safe-area-context | 5.6.0 | 5.7.0 | SDK-pinned |
| react-native-svg | 15.15.3 | 15.15.4 | SDK-pinned |
| expo-* modules | 55.x | 57.x | SDK-pinned |
| expo-splash-screen | — | 0.x (SDK 57) | **Newly added** (see config migration) |
| typescript | 5.9.2 | 6.0.3 | Major — compiles clean |
| @types/react | 19.2.10 | 19.2.17 | |
| @react-native-community/slider | 5.1.2 | 5.2.0 | |
| i18next | 26.0.8 | 26.3.4 | |
| react-i18next | 17.0.6 | 17.0.8 | |
| react-native-paper | 5.15.1 | 5.15.3 | |
| reanimated-color-picker | 4.2.0 | 5.1.2 | Major — no code impact (below) |
| zustand | 5.0.12 | 5.0.14 | |

### Code / config changes required by the upgrade

SDK 57 tightened the `app.json` schema. Migrated in [`app.json`](../app.json):

- Removed `newArchEnabled` — the New Architecture is the default in SDK 57.
- Removed `android.edgeToEdgeEnabled` — edge-to-edge is now the default.
- Moved the top-level `splash` block into the **`expo-splash-screen` config plugin**
  (the standalone `splash` key was removed). Installed `expo-splash-screen` to support it.

`reanimated-color-picker` v5 breaking changes (`adaptiveSpectrum` default flip, RGB
`SliderProps` rename, PascalCase ColorKit types) do **not** touch this app's usage in
[`ZoneSheet.tsx`](../src/components/sheets/ZoneSheet.tsx) — it only uses
`ColorPicker`, `Panel1`, `HueSlider`, `ColorPickerRef` and `onChangeJS`, all unchanged.

No other source changes were needed. `react-native-gesture-handler`'s modern
`Gesture`/`GestureDetector` API is identical between v2 and v3.

### ⚠️ Known problem — held back

### react-native-gesture-handler: stuck at 2.32.0 (npm-latest is 3.0.2)

`react-native-gesture-handler@3.0.2` was installed and tested. It **type-checks and
bundles fine** (the app's API usage is compatible), but Expo SDK 57 requires `~2.32.0`
and `expo-doctor` fails with a **major version mismatch** — v3 is not yet validated
against SDK 57's native layer. Since this is a native/SDK constraint that cannot be
resolved by application code, it was **rolled back to the SDK-pinned `~2.32.0`**.

**Revisit** when a future Expo SDK bumps its pinned gesture-handler to v3, then run
`npx expo install react-native-gesture-handler`.

The other packages `npm outdated` still lists (react 19.2.7, reanimated 4.5.1,
safe-area-context 5.8.0, svg 15.15.5, worklets 0.10.2) are the same situation — newer
patches exist on npm but Expo SDK 57 validates the pinned versions above. They are
intentionally left at the SDK-pinned versions.

### Verification

- `npx tsc --noEmit` — passes (TypeScript 6).
- `npx expo-doctor` — **20/20 checks pass**.
- `npx expo export --platform ios` — bundles successfully (full module graph resolves).
