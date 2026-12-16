# Lending the van: borrower access — design notes

Give someone who borrows the van read access to its inventory, with a way to report
problems. **Status: not started.** Nothing in this document is implemented yet.

_Written 2026-12-16, codebase at `c98bd35` (v0.9.4)._

---

## 1. Why the current backup doesn't fit

- The export covers **every** location, notes and preferences included. The owner can't
  limit it to the van.
- The import is a restore: it **replaces** everything on the receiving device
  ([repository.ts](../../src/db/repository.ts), `importAllData`).
- The borrower would have to install the app.

This is separate from [ROADMAP.md, step 4](../ROADMAP.md#step-4--device-to-device-sync):
that step merges edits between two owners. Here the borrower never edits, so neither
tombstones nor merging are needed.

## 2. Decided

| Topic | Decision |
|---|---|
| Rights | Look, search and report a problem. Never edit: the owner makes the changes. |
| Opening | A link or QR code, with no app to install. |
| Transport | Support both an encrypted online copy and a file with nothing online. |
| Updates | The owner pushes them with a button. No live sync. |
| Content | The owner picks locations and zones at each share. |
| Notes | "Show notes" switch at each share, off by default. |
| Reports | Shown in a list inside My Inventory. |
| End of access | On the return date, plus a button to stop it earlier. |

## 3. User flow

**Owner**

1. Opens "Lend the van", ticks the locations and zones, sets the return date, and
   chooses whether to show notes.
2. Chooses **Link / QR code** or **File**.
3. During the loan: updates the shared copy, stops access, reads the reports.

**Borrower**

Opens a page with the van map and a search field. Tapping an item lets them report a
problem ("no gas left", "lamp broken", "put somewhere else").

## 4. The two transports

| | Link / QR code | File |
|---|---|---|
| Online | Encrypted copy | Nothing |
| Update | Same link | Send the file again |
| Reports | Arrive in the app by themselves | Borrower sends a message, owner pastes it into the app |
| End of access | Return date or button | **Cannot be enforced**: the borrower keeps the file |

Proposed order: link / QR code first, since it is the only one that covers every decision
in section 2.

### Why a QR code needs online storage

Measured on a real location with 30 zones and 646 items, stripped to the needed fields,
deflated and base64url-encoded:

| | Characters |
|---|---|
| With notes | 14,851 |
| Without notes | 10,248 |
| Maximum in one QR code | about 2,950 |

The data can't travel inside the QR code, so the code has to point to a stored copy.

### Encryption (proposed)

The app encrypts the data before upload and puts the key in the link's `#fragment`,
which browsers don't send to the server. The host only stores unreadable data. Reports
are encrypted with the same key.

## 5. Constraints

- **Opt-in only.** The README promises no account and no cloud. Nothing may be uploaded
  until the owner creates a link, and the README must be updated when this ships.
- **No push notification for reports.** The app strips the push entitlement
  ([withoutPushEntitlement.js](../../plugins/withoutPushEntitlement.js)), so reports are
  fetched when the app opens.
- **Offline reading.** The borrower's page should stay readable without network after a
  first visit, since a van often has no signal.
- **Stopping access is not erasing.** It can't remove what the borrower already saw,
  copied or kept offline.

## 6. Open points

- [ ] Approve a mockup: the owner's lending screen and the borrower's page.
- [ ] Choose the host. Cloudflare is the current idea; check its free limits first. The
      owner has to create the account.
- [ ] Test an HTML file opened from a message on an iPhone. The preview may not run
      JavaScript, which would break the search and the map.
- [ ] Decide whether the borrower's page reuses the Expo web build or is a small
      standalone page. Check first whether `expo-sqlite` on web needs special headers.
- [ ] Choose an encryption library for the app. None is installed today.
