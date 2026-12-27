[![Build Android APK](https://github.com/Perhan35/van-storage-app/actions/workflows/build-android.yml/badge.svg?branch=main)](https://github.com/Perhan35/van-storage-app/actions/workflows/build-android.yml)

# My Inventory

A mobile-first inventory app for camper vans. It lets you draw a top-down map of your van, split it into colored zones (cupboards, drawers, garage, roof box…), and keep track of every item stored inside — so you never have to dig through three cabinets to find the headlamp again.

The app was built specifically for a **Citroën Jumpy / T&T Vans Aventourer** conversion, but the zone layout is fully editable so it works for any van.

## Features

- **Visual van map** — interactive SVG layout with pinch-to-zoom and tap-to-open zones
- **Zones** — create, name, color, move, resize, split, and delete zones directly on the map (Edit mode), with magnetic edge-snapping while dragging/resizing and a per-zone fill-opacity control
- **Items** — add items to a zone, edit them, move them between zones, attach free-text notes
- **Out-of-van tracking** — mark items as "currently outside the van" so you can see at a glance what's been unpacked, with a dedicated screen filterable by zone and season
- **Seasonal items** — tag items as summer/winter/none and switch the app's season mode from Settings; a changeover sheet walks you through what to load in and take out of the van (its Settings button shows how many of each)
- **Season kit** — a header button (snowflake / sun) opens your winter or summer kit: what's in place, what's out (put back one or all), and a list of things you still need to get (opened from a location it covers that location only, from the overview every location); "Got it" turns a missing thing into a real item in the zone you pick. Missing things also show, greyed out, in search
- **Quantities** — an item can have a quantity, shown as a "×4" badge on its row; tap the badge to change it. Each item can also have a minimum, below which it needs buying
- **Shopping list** — a header cart, shown only when there's something to buy, opens one list of everything to get: items down to their minimum, items marked "To buy" by hand, unchecked items of the checklist zones you choose, and the season kit's missing things. Ticking one asks how many you bought and puts them away, with an undo
- **Long titles** — when a location's name (or, with the cart showing, the app's) doesn't fit beside the header buttons, they fold behind ⋮; pressing it unrolls them over the title, and they fold back after 5 seconds. A title that still doesn't fit scrolls. Settings choose which buttons always stay visible
- **Checklists** — mark a zone as a checklist (e.g. a packing list) so its items can be individually checked off, with a one-tap reset for the whole zone
- **Expiration tracking** — set an expiration date and reminder lead time (in days) per item; a startup sheet surfaces anything expired or expiring soon, and Settings has a full expiration overview, its button already counting what's expired, expiring soon and up to date
- **Push notification reminders** — local notifications are scheduled automatically ahead of each item's expiration date, saying where the item is, with buttons to show it or be reminded again tomorrow (device build only, not on web or in Expo Go)
- **Swipe actions** — swipe items left/right in zone and search views to toggle out-of-van status or (in checklist zones) checked status
- **Search** — full-text search across item names and notes, with the same swipe actions as the zone view
- **Barcode scanning** — scan a product from the search screen: the app shows where it is, with buttons to open it, add one more, or take it out / put it back. A product it doesn't know opens the new-item form at once; the form can also give the barcode to an existing item. **My shopping**, from the scanner or the Shopping screen, scans everything in a row into a list, then puts it all away at once. The digits can also be typed. The new-item form has the same scanner at its top right. If you agree (it asks once, and there is a switch in Settings), the app looks up the name of an unknown product on [Open Food Facts](https://world.openfoodfacts.org/). Short codes that shops give to their own products (Lidl, Norma…) can stand for several things: the name found is then only suggested
- **App icon shortcuts** — long-press the app icon to add an item, search, see what expires, or open the shopping list
- **Local-first storage** — everything lives in a local SQLite database on the device, no account, no cloud, no network required (only the optional product name lookup goes online)
- **Backup / restore** — export and import the full inventory as JSON, for transferring between devices or keeping snapshots. A switch in Settings protects the files with a password, which the phone remembers (iPhone and Android; on the web a protected backup can be opened but not made). A forgotten password can't be recovered
- **Lending a location** — lend any location to someone nearby: pick the zones, they scan the QR code on your phone (or you pick their name and compare four digits), and their phone gets a copy over Bluetooth, with no internet. They can change its items, not its plan. When it comes back you accept or refuse each change, one card at a time, and their copy is erased (iPhone and Android, not on the web; see [docs/TODO/LOCATION_LENDING.md](docs/TODO/LOCATION_LENDING.md))
- **Light / dark / auto theme** — follows the device theme by default, overridable from Settings
- **English UI** — the UI is by default in English, available in French according to the phone's settings
- **Hidden trivia game** 🥚 — double-tap the version number at the bottom of Settings to launch a quiz mode that tests you on where your own items live, what season they belong to, and how many items are in each zone

## Tech stack

- [Expo](https://expo.dev/) SDK 57 (React Native 0.86, React 19, New Architecture enabled)
- [Expo Router](https://docs.expo.dev/router/introduction/) v57 — file-based routing under [app/](app/)
- [expo-sqlite](https://docs.expo.dev/versions/latest/sdk/sqlite/) — local database
- [expo-notifications](https://docs.expo.dev/versions/latest/sdk/notifications/) — local expiration reminders
- [React Native Paper](https://callstack.github.io/react-native-paper/) — Material 3 UI components
- [react-native-svg](https://github.com/software-mansion/react-native-svg) — van layout rendering
- [react-native-gesture-handler](https://docs.swmansion.com/react-native-gesture-handler/) + [reanimated](https://docs.swmansion.com/react-native-reanimated/) — pan / pinch / drag / swipe interactions
- [Zustand](https://zustand-demo.pmnd.rs/) — global state store
- [i18next](https://www.i18next.com/) / [react-i18next](https://react.i18next.com/) — English / French localization
- TypeScript end-to-end
- [EAS Build](https://docs.expo.dev/build/introduction/) — Android APK / AAB builds, with a GitHub Actions workflow to build and sign APKs

## Project layout

```
my-inventory-app/
├── app/                                  # Expo Router screens (file-based routing)
│   ├── _layout.tsx                       # Root stack + header (edit toggle, search, settings…)
│   ├── index.tsx                         # Van map home screen + "+" menu (item, zone, missing item)
│   ├── zone/[id].tsx                     # Zone detail (item list, checklist, expiration, swipe actions)
│   ├── search.tsx                        # Item search with swipe actions
│   ├── out-of-van.tsx                    # Items currently outside the van (zone + season filters)
│   ├── kit.tsx                           # Season kit: in place / out / still needed / all year
│   ├── shopping.tsx                      # Shopping list: to buy again + still needed for the season kit
│   ├── settings.tsx                      # Theme, season, reminders, backup/restore, expiration overview
│   └── game.tsx                          # Hidden trivia game (easter egg, see below)
├── src/
│   ├── components/
│   │   ├── VanLayoutSVG.tsx              # Main interactive van map
│   │   ├── VanOutline.tsx                # Static van outline SVG
│   │   ├── ZoneOverlay.tsx               # Read-only zone tap target
│   │   ├── ZoneEditOverlay.tsx           # Drag/resize zone in edit mode (with edge snapping)
│   │   ├── ZoomableContainer.tsx         # Pinch-zoom + pan wrapper
│   │   ├── ItemCountBadge.tsx            # Item count badge
│   │   ├── SettingsShortcutCard.tsx      # Settings button with live counts (season, expiration)
│   │   ├── Stepper.tsx                   # − / number / + control
│   │   ├── AnimatedCheckbox.tsx          # Checklist checkbox animation
│   │   ├── AnimatedCheckRow.tsx          # Row highlight when checked
│   │   ├── AnimatedOutOfVanRow.tsx       # Row highlight when marked out-of-van
│   │   ├── seasonIcon.ts / expirationIcon.ts  # Icon/color helpers for season & expiration state
│   │   ├── sheets/                       # Every modal of the app, as bottom sheets
│   │   │   ├── ItemSheet.tsx             # Item form (zone, "inside", date and reminder pages)
│   │   │   ├── EditItemSheet.tsx         # Item form on an existing item: save, move, delete
│   │   │   ├── PickPlaceSheets.tsx       # "Put in…" and "Move to"
│   │   │   ├── ParentPickList.tsx        # Items another one can be stored in
│   │   │   ├── QuantitySheet.tsx         # Change a quantity from the "×4" badge
│   │   │   ├── BuyItemSheet.tsx          # How many were bought, is the old one empty
│   │   │   ├── ZoneSheet.tsx             # Zone create/edit (color, fill, checklist)
│   │   │   ├── LocationSheet.tsx         # Location create/edit (template cards, icon grid)
│   │   │   ├── InscriptionSheet.tsx      # Rename / hide a map label
│   │   │   ├── SeasonSheet.tsx           # Guided summer/winter swap, with its progress
│   │   │   ├── WantedItemSheet.tsx       # Note / edit a thing still needed for a season kit
│   │   │   ├── FulfillWantedSheet.tsx    # "Got it": pick the zone for a newly owned thing
│   │   │   ├── ExpirationSheet.tsx       # Expired / expiring-soon / up-to-date item list
│   │   │   ├── BackupReminderSheet.tsx   # "Time to back up"
│   │   │   ├── BackupPasswordSheet.tsx   # Choose the password that protects backups
│   │   │   ├── UnlockBackupSheet.tsx     # Ask for the password of a backup being imported
│   │   │   └── base/                     # AppSheet (frame, unsaved changes), questions, undo message, form rows
│   │   ├── loans/                        # Lending a location: lend, receive, give back, review the changes
│   │   └── game/                         # Trivia game UI (HUD, question banner, answers, feedback)
│   ├── db/
│   │   ├── database.ts                   # SQLite open + types
│   │   ├── schema.ts                     # Migrations (zones, items, preferences)
│   │   ├── repository.ts                 # Queries (listing, search, export/import)
│   │   ├── loans.ts                      # Locations lent and borrowed, and merging what comes back
│   │   ├── preferences.ts                # Key/value app preferences (theme, season, reminders)
│   │   └── seed.ts                       # Default zones for first launch
│   ├── loan/                             # What two phones say to each other: Bluetooth, encryption, payload, diff
│   ├── notifications/
│   │   ├── reminders.ts                  # Schedules/cancels local expiration-reminder notifications
│   │   └── ReminderTaps.tsx              # Follows a tap on a reminder or on its buttons
│   ├── game/
│   │   └── questions.ts                  # Trivia question generation
│   ├── theme/
│   │   ├── palette.ts                    # Light/dark Paper themes + app palette
│   │   └── useAppTheme.ts                # Theme hook (auto/light/dark)
│   ├── utils/
│   │   ├── expiration.ts                 # Expiration status (ok / soon / expired)
│   │   ├── shopping.ts                   # Why an item is on the shopping list, quantity limits
│   │   ├── backup.ts                     # Export, shared by Settings and the reminder
│   │   ├── backupCrypto.ts               # Password-protected backup files (scrypt, XChaCha20-Poly1305)
│   │   ├── backupProtection.ts           # The on/off state, and the key kept in the Keychain / Keystore
│   │   ├── date.ts                       # Locale-aware date formatting
│   │   └── color.ts / colors.ts          # Color helpers
│   ├── hooks/useTextSelectionFix.ts      # Prevents cursor jumps in controlled TextInput fields
│   ├── i18n.ts                           # en/fr translation resources
│   └── store/
│       └── useAppStore.ts                # Zustand store (all data + actions)
├── assets/                               # App icons, splash screen
├── app.json                              # Expo config (name, slug, Android package, plugins)
├── eas.json                              # EAS Build profiles (preview APK, production AAB)
├── metro.config.js                       # Metro bundler config
└── package.json
```

## Data model

Four tables, defined in [src/db/schema.ts](src/db/schema.ts):

- **zones** — `id`, `name`, `color`, `geometry` (JSON: `{type, x, y, w, h}` in SVG coordinates), `sort_order`, `fill_opacity`, `checklist` (0/1), `shop_unchecked` (0/1: unchecked items go to the shopping list), timestamps
- **items** — `id`, `name`, `zone_id` (FK, cascade delete), `notes`, `out_of_van` (0/1), `season` (`summer` / `winter` / `none`), `checked` (0/1), `expiration_date`, `reminder_days`, `quantity`, `min_quantity` (null = not tracked), `to_buy` (0/1), `barcode` (null = none; not unique, the same product can be in several zones), timestamps
- **wanted_items** — `id`, `name`, `season` (`summer` / `winter`), `notes`, timestamps — things still needed for a season kit; no zone until "Got it" turns one into an item
- **loans** — `id`, `role` (`lent` / `borrowed`), `location_id` (FK, cascade delete), `person`, the key agreed when lending, what was sent, and on the owner's phone what came back and the decisions made so far
- **preferences** — simple `key`/`value` store for app-level settings (theme mode, season mode, reminders enabled, etc.)

All data is stored in a single SQLite file managed by `expo-sqlite`. There is no remote backend.

## How it works

1. On first launch the store calls [`init()`](src/store/useAppStore.ts) which opens the database, runs migrations, seeds default zones if the table is empty, and loads everything into the Zustand store.
2. The home screen ([app/index.tsx](app/index.tsx)) renders the van outline + zone overlays inside a zoomable container, with a "+" button that grows into a menu (item, zone, missing item; list or big buttons, chosen in Settings). Tapping a zone navigates to [app/zone/[id].tsx](app/zone/[id].tsx) where you can add/edit/move/check off items and see expiration status.
3. Toggling **Edit mode** from the header replaces the read-only zone overlays with draggable/resizable handles ([src/components/ZoneEditOverlay.tsx](src/components/ZoneEditOverlay.tsx)), snapping to nearby edges, and disables zoom so the layout can be freely rearranged.
4. Items with an `expiration_date` get a local notification scheduled via [src/notifications/reminders.ts](src/notifications/reminders.ts), fired `reminder_days` before the date; the store resyncs all reminders whenever items or the reminders-enabled setting change. On startup, if anything is expired or expiring soon, an overview dialog pops up automatically.
5. Zones flagged as a **checklist** let items be checked off via swipe or tap, with progress reset from the zone header once everything's been used.
6. Setting the app's **season mode** (Settings) filters/highlights seasonal items and offers a guided changeover sheet for swapping summer/winter gear.
7. Backups go through [app/settings.tsx](app/settings.tsx): export dumps all tables to a JSON file (shared via the system share sheet on device, downloaded as a file on web); import wipes the current data and replays the JSON. When protection is on, the same JSON is encrypted and put in another JSON file, next to what is needed to open it and the optional hint, which anyone can read. The phone keeps the key made from the password, not the password: a backup made with the same key opens without asking.

## Easter egg

Double-tap the version number at the bottom of the **Settings** screen to open a hidden trivia game ([app/game.tsx](app/game.tsx)): it quizzes you on which zone an item lives in (tap the zone on the map to answer), what season an item belongs to, and how many items are in a given zone — all generated live from your own inventory data ([src/game/questions.ts](src/game/questions.ts)). Tracks score and streak; close it from the header `×` button.

## Platforms

- **Android** — primary target, packaged as `com.perhan35.myinventory`; APKs are built and signed via a GitHub Actions workflow using EAS
- **iOS** — supported by the Expo toolchain (the code is platform-agnostic) but no signed build is currently produced
- **Web** — works as a PWA-style app via `react-native-web`, useful for development without a device (push notifications are disabled on this platform)

## Getting started

See [CONTRIBUTION.md](CONTRIBUTION.md) for the full list of commands to install, run, test and deploy the app — locally, with or without the Android SDK, and on a physical Android phone.

## License

Personal project — no license declared. Ask the author before reusing.
