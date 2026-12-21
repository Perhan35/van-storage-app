# Lending a location over Bluetooth — design notes

Lend any location (van, house, garage, cellar…) to someone nearby: their phone gets a
copy they can edit, and hands the changes back when they return it.
**Status: tried between an iPhone and an Android. Lending works both ways (QR code and first
name), and so does returning from the iPhone. Returning from the Android still fails: the same
fix should cure it, to be tried with a new Android build.** What is left is in [section 8](#8-next-steps).

_Written 2026-12-16, rewritten 2026-12-18 (codebase at `b1bc400`, v0.10.1), Bluetooth fixes and QR code 2026-12-19. The 18
December decisions replace the earlier design; see [section 7](#7-dropped-from-the-first-design)._

---

## 1. Decided

| Topic | Decision |
|---|---|
| Scope | Any location. UI text uses the location's name, never "van". |
| Wording | "Prêter" / "Prêté à Léa" / "Rendre". |
| Devices | My Inventory is installed on both phones, iPhone or Android. |
| Transport | Directly from phone to phone. No internet, no server, no account. |
| When | Both phones are side by side when lending and when returning. Nothing is exchanged in between. |
| Where it starts | A "Prêts" tile next to "Nouveau lieu", the ⋮ of each location, and Settings. |
| Pairing | The borrower scans a QR code on the lender's phone. Without a camera: pick the borrower by first name, then check that both screens show the same 4-digit code. |
| After the scan | The lender has nothing to tap. The borrower sees what is offered and accepts. |
| Content | The owner picks the location, its zones, and whether notes are included (off by default). |
| Hidden zones | Not sent at all. The borrower can't tell they exist. |
| Borrower's rights | Adds, moves, edits and deletes items in their own copy. Zones and the map are locked. |
| Borrower's view | Listed with their own locations, with a "Prêté par …" badge. Found by search. Left out of their backups. |
| Owner's rights | Can keep editing the location during the loan. |
| Return | The owner reviews the changes one card at a time (accept / refuse). |
| Changed on both phones | The owner keeps their version, the other one, or both together (2026-12-21). |
| Many changes | "Accept the rest" button, and the review can be paused and resumed. Conflicts are always decided by hand. |
| End of loan | The borrower's copy is erased automatically after the return exchange. |
| No return exchange | The borrower can erase the copy after a warning. The owner can close the loan without receiving changes. |
| Expiration reminders | On both phones by default. A setting on each phone turns off reminders for lent and borrowed locations. |
| Shopping list | Borrowed items show in the borrower's "Courses", with the location's name. |
| Season kit | Borrowed items never show in the borrower's kit. |

## 2. User flow

**Lending.** The owner opens "Prêter ce lieu", ticks the zones and sets the notes switch.
The borrower opens "Recevoir un lieu", scans the code on the owner's phone and accepts. Or the
owner taps the borrower's name, both check the digits, the owner sends and the borrower accepts.

**During the loan.** Each phone works alone, offline.

**Returning.** The owner opens the loan and taps "Recevoir le retour", the borrower taps
"Rendre". No code this time: the key agreed when lending proves who is who. The copy travels
back, the owner's phone saves it and confirms, and only then does the borrower's phone erase
it. The owner reviews the cards right away or later.

Screens are in [src/components/loans/](../../src/components/loans/).

## 3. Transport: Bluetooth Low Energy

The payload is small: a real location with 30 zones and 646 items is about 11 KB once
compressed, notes included. Measured from an iPhone 15 to a Mac: 2.5 seconds for 646 items.

| Option | iPhone ↔ Android | Verdict |
|---|---|---|
| BLE (GATT) | Yes | **Chosen** |
| Google Nearby Connections | [Wi-Fi LAN is the only medium on iOS](https://github.com/google/nearby/blob/main/connections/README.md) | No: ties it to a Wi-Fi network |
| Wi-Fi Aware | iOS 26+; [developers report failures with Android](https://developer.apple.com/forums/thread/790195) | Too early |
| Apple Multipeer | iOS only | No |
| Wi-Fi Direct | No iOS API | No |

Library: [`munim-bluetooth`](https://github.com/munimtechnologies/munim-bluetooth) 0.11.1 and
`react-native-nitro-modules`, both pinned. Only
[transport.ts](../../src/loan/transport.ts) knows them; `transport.web.ts` hides the feature
in a browser.

- **Roles.** The phone that receives waits and is visible; the one that sends scans. Lending:
  the borrower waits. Returning: the owner waits.
- **Names.** Read from a characteristic after connecting, never advertised: passing a
  `localName` renames the phone's Bluetooth adapter on Android.
- **Code.** X25519 key exchange where the lender commits to its key first, so nobody in the
  middle can pick a key that gives the same 4 digits. Everything after is sealed with
  ChaCha20-Poly1305 and numbered.
- **QR code.** It holds a random 16-byte secret and nothing else; the location still goes over
  Bluetooth. Once it is read, the borrower's phone advertises an id derived from the secret
  instead of the app's, which is how the lender's phone knows which one to connect to. The
  secret is also part of the keys, so there are no digits to compare. See
  [qr.ts](../../src/loan/qr.ts). Only the advertised id changes: the services are not touched,
  for the Android reason below.
- **Cuts.** A message that stops arriving for 8 seconds ends the exchange. Sent again, a
  loan replaces the first copy.
- **Nothing is written to a characteristic that notifies.** The library sends it straight
  back, in the middle of the answers. Conversations are opened on a characteristic of their own.
- **Android is given a second between publishing the services and advertising.** Asked earlier,
  the library closes its server and opens another. Android keeps a trace of the closed one and
  hands it every request: the phone is visible but never answers. That trace outlives the app and
  its updates: the phone has to be restarted. Turning Bluetooth off and on did not clear it
  (measured on a Samsung, Android 17). Version 0.11.0 left such traces; 0.11.1 no longer does,
  even when closed while waiting.
- **Reconnecting waits for the end of the previous connection.** The phone that looks around
  connects twice: to read who waits, then to talk. The end of the first connection is reported a
  moment later, with only the phone's id, and passed for the end of the second one. Returning
  always failed, as nothing happens between the two; lending failed now and then. See `leave` in
  [transport.ts](../../src/loan/transport.ts).
- **A phone that no longer answers doesn't hold up the others.** Android changes address each time
  it becomes visible. The old one is tried once, for 6 seconds, then goes to the back of the queue.
- **Foreground only.** [withForegroundBluetoothOnly.js](../../plugins/withForegroundBluetoothOnly.js)
  removes the background service the library adds on Android. The screen is kept on.
- Both apps must be rebuilt. Bluetooth permission on both phones; Android 11 and older also
  ask for location.

## 4. Merging the changes back

[ROADMAP step 4](../ROADMAP.md#step-4--device-to-device-sync) says merging needs tombstones.
Lending doesn't: the owner's phone **keeps the exact snapshot it sent**, which allows a
three-way comparison per item (snapshot / borrower's copy / owner's current data).

| Snapshot | Borrower | Owner now | Result |
|---|---|---|---|
| present | changed | unchanged | Card: modified or moved |
| present | missing | unchanged | Card: deleted |
| missing | present | — | Card: added |
| present | unchanged | anything | No card, the owner's version stays |
| present | changed or missing | changed or missing | Conflict card, unless both ended up the same (the quantity aside, see below) |

**Keeping both** ([merge.ts](../../src/loan/merge.ts), decided 2026-12-21). What only one of them
changed is kept. Where both changed the same thing:

- **Quantity:** both changes count. 10, then 8 on one phone and 7 on the other, makes 5. The
  same new number on both phones is still a conflict: 10, then 8 and 8, makes 6.
- **Notes:** one, the other, both, or a new text written from them.
- **Tags:** whenever the two versions differ, even if only one phone changed them, the owner
  ticks which to keep. Ticked at first: added by either, minus removed by either.
- **Name, place, expiration, season, minimum, taken out:** the owner picks, for that line only.

It isn't offered when one of them deleted the item, or when it would only give one of the two
versions again. Nothing is locked on the owner's phone during a loan, quantities included.

Compare values, not `updated_at`: the two phones' clocks may differ.

Traps:

- **Notes left out.** The diff must not read a note that was never sent as a deleted note.
- **Nested items.** Refusing an added group while accepting an item inside it would leave
  that item without a parent. Put such an item directly in its zone.
- **Deleted groups.** The card must say what happens to the contents, as `deleteItem` does.
- **Zones that no longer exist.** The owner may have deleted the zone a change points to;
  ask for another one.

## 5. Storage

- **Loan record (owner):** borrower's name, date, zones sent, notes on/off, snapshot, then
  the returned copy and review progress. Must survive an app restart.
- **Origin marker (borrower):** which locations are borrowed and from whom.
- **Tags:** `tags.name_key` is unique across the whole app. Match the owner's tags to the
  borrower's by `name_key` on the way out, and back again on return.
- **Ids:** every loan has its own short ones (`z0`, `i12`). The real ones can't be reused:
  a fresh install seeds its van with the same zone ids on every phone. The owner's loan
  record maps them back; the borrower's rows are named `<loan>:i12`.
- **Backups:** leave borrowed locations out of `exportAllData` and of the backup-reminder
  fingerprint.
- **Restoring a backup:** `importAllData` wipes everything. It must not silently drop a
  borrowed location, or the owner's loan records.
- **Expiration reminders:** erasing the copy must also cancel the reminders scheduled for it.
- **Erasing:** only after the owner's phone confirms it has saved the returned copy. If the
  connection drops before that, nothing is erased and the return can be retried.

## 6. Known limits

- The owner can't end a loan remotely. If the return exchange never happens, the copy stays
  on the borrower's phone until they erase it.
- Erasing is done by the app. It can't undo a screenshot or anything copied elsewhere.

## 7. Dropped from the first design

The 16 December version used an encrypted online copy opened from a link or QR code (not the
QR code of section 3, which only pairs the phones).
Dropped: the online copy and its host, the borrower's web page, the file transport,
look-and-report only access, the owner's update button, the reports list, the return date
and the stop button.

## 8. Next steps

- [x] [Mockup](https://claude.ai/artifact/KGiAuYhTZDY3tYgg1ViTi7) approved (2026-12-18).
- [x] Transport, encryption, storage, merge and screens. The separate Bluetooth test app was
      skipped: the real app is the test.
- [x] First try on two phones (2026-12-19): failed both ways. Two causes, both fixed, see
      [section 3](#3-transport-bluetooth-low-energy).
- [x] iPhone with a Mac as the other phone, running the app's own lending code: lends and
      borrows.
- [x] "Prêts" tile, ⋮ on each location, buttons in Settings and QR code
      ([mockup](https://claude.ai/artifact/CL46mEyqTduP6BnbcDvWBm), 2026-12-19). Tried between two
      browsers with Bluetooth and the camera replaced: lend by code, refuse, lend by name, return.
- [x] New builds for both phones (0.11.1). The camera is a native module: run `npx expo prebuild
      --platform ios` before an iPhone build.
- [x] iPhone ↔ Android (2026-12-19): Android lends; iPhone lends by QR code and by first name;
      iPhone returns. The last three needed the reconnection fix, on the iPhone.
- [ ] Android returns to the iPhone: needs an Android build with the same fix. Phones that had
      0.11.0 must be restarted once.
- [ ] Cut halfway, and a first use without a saved first name.
- [ ] Move this file out of `TODO/` once it has worked on two phones.
