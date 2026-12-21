# Modal redesign: implementation brief

Replace every dialog of the app with bottom sheets, following an approved mockup.
**Status: built on 2026-12-17, checked in a browser only.** Not tried on a phone yet.

_Written 2026-12-17, codebase at `6b4dc00` (v0.9.5)._

This brief is for an agent that hasn't seen the design discussion. Sections 3 to 5 are
the owner's decisions, except the points marked _(default)_: those were picked while
writing this brief, so change one if the code gives a good reason, and say so in the
report.

---

## 1. How to work

- Do the whole job in one go: no partial delivery and no stop for approval. The owner
  tests on a phone at the end.
- Make no commit, branch or push. Leave the changes in the working tree.
- Leave `git stash@{0}` alone: don't apply it or drop it. It's an older attempt whose
  look was rejected.
- If a detail isn't covered, follow the mockup, then the app's current behaviour, and
  list the choice in the final report.
- The project memory holds earlier decisions that still apply. Read the notes on nested
  items, the season kit, expired items, and quantities and shopping before touching those
  dialogs.

## 2. The mockup

https://claude.ai/artifact/Eig7gvc1KXYQALfWFwmDym

It's a private design canvas made from a type, so `read_artifact` refuses it. With the
`claude-artifacts` tools, call `list_files`, then `read_file` on
`project/<name>.dc.html`. If you can't open it, stop and tell the owner: it is the visual
reference.

`Main` and `Lieu` are interactive, and their scripts show the intended behaviour. The
others are still pictures. Every board has a dark version through its `dark` prop.

| Board | Screen | Replaces |
|---|---|---|
| `Main` | Add / edit an item | `AddItemDialog`, `EditItemDialog` |
| `Calendrier` | Date page of the item sheet | iOS dialog in `ExpirationField` |
| `Dans` | "Ranger dans" | `ParentPickerField`, inline dialog in `app/zone/[id].tsx` |
| `Deplacer` | "Déplacer vers" | Inline dialog in `app/zone/[id].tsx` |
| `Lieu` | New location | `CreateLocationDialog` |
| `LieuModif` | Edit location | `RenameLocationDialog`, `LocationIconPicker` |
| `ZoneNeuve`, `Zone` | New zone, edit zone | `CreateZoneDialog`, `EditZoneDialog` |
| `Couleur` | Colour page of the zone sheet | Dialog in `ColorPickerField` |
| `Inscription` | Edit a map label | `EditInscriptionDialog` |
| `Quantite` | Quantity | `QuantityDialog` |
| `Achat` | Bought | `BuyItemDialog` |
| `Manque` | Missing item | `WantedItemDialog` |
| `JeLai` | "Je l'ai" | `FulfillWantedDialog` |
| `Peremption` | Expiration list | `ExpirationOverviewDialog` |
| `Saison` | Season changeover | `SeasonChangeoverDialog` |
| `Sauvegarde` | Backup reminder | `BackupReminderDialog` |
| `Quitter` | Leave edit mode | `DiscardEditChangesDialog` |
| `Question` | Model for every small question | The `Alert.alert` confirmations in section 5 |
| `Groupe` | Delete an item that contains others | Alert in `app/zone/[id].tsx` |

The mockup is HTML: copy the look and behaviour, not its code. Names and dates in it are
sample data.

## 3. Rules for every sheet

**Look**
- White cards on a grey `#F5F5F5` background, with the app's own colours from
  `src/theme/palette.ts`. Filled buttons use `kitAction` / `onKitAction`. No mauve: it
  comes from Paper's default elevation colours. Dark mode must match the dark boards.
- Forms have "Annuler" at the top left, a centred title, and one large button pinned at
  the bottom ("Enregistrer", "Créer", …) that stays visible above the keyboard.

**Movement**
- A sheet opens at the height of its content. Sliding up opens it fully. Sliding down
  from there returns to the normal height, and sliding down again closes it. A long, fast
  swipe closes it at once.
- The sheet grows when its content grows, and scrolls once there is no room left.

**Unsaved changes**
- This applies to tapping outside, swiping down, "Annuler" and Android's back button.
- Nothing changed since opening: the sheet closes at once. Changing a value and then
  putting it back counts as nothing changed.
- Something changed: the sheet stays and asks "Enregistrer vos changements ?" with
  **Enregistrer**, **Ne pas garder** and **Continuer à éditer**.
- If "Enregistrer" isn't possible (empty name), disable it. _(default)_
- `QuantityDialog` saves on every tap today. Keep that: it only has "Fermer" and never
  asks. The same goes for other sheets with nothing to save.

**Never a dialog over a dialog**
- Zone, date, "Dans" and colour choices are pages inside the same sheet, with a back
  button named after the form ("‹ Objet", "‹ Zone"). What was typed must survive the trip.
- Android's back button on such a page returns to the form. _(default)_
- Android may keep the system date picker, which is a system window. _(default)_

## 4. Screen details

### Item (add and edit)
- Always visible: **Nom**, **Zone**, **Notes**. The notes field grows with its text, and
  the sheet grows with it.
- Folded under **Plus d'options** (icon on a blue disc, bold; reads **Moins d'options** once open), open from the start when one of them is filled:
  - **Dans** (the item it is stored in)
  - **Quantité**
  - **Mettre dans Courses quand il en reste peu**, with its "Quand il en reste" stepper
  - **Saison**: keep today's control, a single outlined pill with "Aucune", a sun icon
    and a snowflake icon. Only the selected tint changes, from mauve to blue.
  - **Date de péremption**, then **Me prévenir** once a date is set
- Zone opens a list with each zone's colour dot and a ✓ on the current one.
- The zone can also be changed while editing. This moves the item with everything inside
  it and clears "Dans", as `moveItem` in `src/db/repository.ts` does today. The edit form
  also opens from `app/search.tsx` and `app/out-of-van.tsx`, where the item may belong to
  another location: list the zones of the item's own location.
- **Me prévenir**: buttons for the same day, 3 days, 1 week and 1 month before, plus
  "Autre", which shows a stepper. Below, show the resulting date ("Rappel le 5 janvier
  2027 à 9 h"), or a warning when that moment has already passed.
- "Supprimer l'objet" sits at the bottom of the edit form.
- Adding an item: the keyboard opens at once. From the map, the last used zone is
  preselected; from a zone's screen, that zone is. Remember it per location in
  `src/db/preferences.ts`, and fall back to the first zone if it no longer exists.
  _(per location: default)_
- Don't add an "Enregistrer et ajouter un autre" button. It was offered and turned down.

### Deleting an item
- An item with nothing inside is deleted without a question. A message with "Annuler"
  shows for about 6 seconds and brings it back exactly as it was: same id, parent, checked
  state, out-of-van state, quantity and reminder.
- An item with contents still asks: **Garder les objets** / **Tout supprimer** /
  **Annuler**.
- Things on the missing list (`app/kit.tsx`, `app/shopping.tsx`) get the same message
  instead of their alert. _(default)_
- Zones and locations still ask first.

### Location
- New: large cards in two columns, each with a drawing of the template's plan (from
  `LAYOUT_TEMPLATES` in `src/db/templates.ts`), then **Nom**, then **Icône**. "Créer" is
  disabled while the name is empty.
- Edit: name and icon.
- Tapping **Icône** shows all 30 icons at once in a grid underneath. The 14 in
  `LOCATION_ICON_OPTIONS` stay, and these MDI icons are added: `sail-boat`, `bicycle`,
  `car-outline`, `motorbike`, `bottle-wine-outline`, `tree-outline`, `desk`,
  `bed-outline`, `sofa-outline`, `shower`, `washing-machine`, `bookshelf`, `barn`, `ski`,
  `bag-suitcase-outline`, `bag-personal-outline`. Check that each one exists in the
  installed icon font.

### Zone
- Live preview at the top, then name, colour swatches with "Autre couleur…", and the
  checklist option. Editing adds fill percentage, "Envoyer dans Courses" and "Supprimer
  la zone".

### Lists and reminders
- **Expiration list**: the item's name takes the colour of its state (red when expired,
  orange when soon). Zone and date stay grey. Keep one block per location and the sticky
  headers that fold.
- **Season changeover**: shows progress ("2 sur 5 faits").
- **Backup reminder**: swiping it away means "Me rappeler demain".
- **Startup order**: the expiration list still comes first, and the backup reminder is
  only checked once that list has closed (`app/index.tsx`).

## 5. Alerts

Turn these confirmations into small bottom sheets with large buttons:

- `app/zone/[id].tsx`: reset the checklist, split a zone, delete a group, delete the zone
- `src/components/LocationsOverview.tsx`: delete a location
- `app/settings.tsx`: import, undo an import
- `src/utils/backup.ts`: confirm an export. This is a plain function, so it needs a way
  to ask from outside a component. Its web fallback (`window.confirm`) can then go.

Error and success messages keep the phone's own alert. Menus (long press, ⋮, language),
the tutorial and the game don't change.

## 6. Bugs this must fix

1. **Choosing a zone.** In `AddItemDialog`, the ▾ is a `TextInput.Icon`, which is a button
   of its own: it takes the tap and only focuses the field, so the list never opens.
   Confirmed in a browser. `ParentPickerField` uses the same pattern. The list also
   doesn't mark the current choice.
2. **Reminder days.** Entering 0 saves 7 (confirmed in a browser), and so does an empty
   field, because of `parseInt(...) || 7` and `Math.max(1, …)`. 0 is a valid value and
   means the same day. Look for the same fallback everywhere the value travels, including
   import and export.
3. **Past reminders.** `scheduleItemReminder` silently skips a moment that has passed.
   That's fine, but the form must say so.
4. **New location.** "Créer" does nothing when the name is empty, and the template labels
   are cut off.

## 7. Technical approach

Use [`@lodev09/react-native-true-sheet`](https://sheet.lodev09.com) 4.2.2 or a later 4.x.
Its declared peer versions fit this project, but it has **never run here**. The notes
below come from its 4.2.2 docs and source, so read the guides on dismissing, overlays,
footers, scrolling and web before coding.

Build the shared parts first, then move the screens over:

- **One sheet component** that is the only file importing the library, so it can be
  replaced. It handles header, pinned button, scrolling, pages, theme and the
  unsaved-changes rule.
- **One question component** plus a function that can be called from anywhere, for
  section 5.
- **One undo message**, shared with the existing one in `app/shopping.tsx` if practical.

Add and edit forms that are nearly the same (item, zone, location) should share their
code. Remove components that end up unused.

### Traps

- **Tapping outside isn't reported.** With `dismissible={false}`, swipes and Android's
  back button fire `onDismissAttempt`, but a tap on the dimmed area does nothing. The
  unsaved-changes question must appear there too. Suggested: while the form has changes,
  put a transparent `Pressable` in a `TrueSheetOverlay`, covering only the area above the
  sheet. It has to follow the sheet's position, including when the keyboard is open.
  Another way: `dimmed={false}` with your own backdrop at the root of the app, under the
  sheets. Outside taps then land on it, but iOS's swipe from the screen edge can leave the
  screen underneath while the sheet is open, so it must be blocked. Pick whichever proves
  simpler.
- **The guard is a state, not a callback.** A dismissal can't be refused while it is
  happening. Set `dismissible` to false as soon as the form has changes.
- **Don't stack a question on a form.** A second sheet hides the first one unless it is
  fully open, but the form must stay visible. Show the question in a `TrueSheetOverlay`
  with its own dimmed background, and close the keyboard first, because it draws above
  overlays. Make Android's back button close the question, not the form.
- **Never unmount an open sheet.** On iOS it stays on screen and blocks touches. Keep
  sheets mounted, and wait for `dismiss()` before navigating, deleting the zone on screen,
  or opening another sheet. The current code often mounts dialogs conditionally
  (`{x && <Dialog/>}`).
- **Paper's `Portal` draws behind sheets.** Inside a sheet, don't use Paper menus, dialogs
  or snackbars.
- **Heights:** `detents={['auto', 1]}` gives normal size, then full. Pass the `ScrollView`
  through `scrollableRef`.
- **Pinned button:** only a footer with `footerOptions.position: 'absolute'` rises above
  the keyboard. With `scrollableRef`, the space under it is added for you.
- **Gestures on Android:** content that uses gesture-handler needs its own
  `GestureHandlerRootView` inside the sheet, with `flexGrow: 1` rather than `flex: 1`.
- **Web** needs `@radix-ui/react-dialog`, `@radix-ui/react-presence` and the library's
  provider. The static methods (`TrueSheet.present('name')`) don't work there, so use refs.
- **iOS 26 and later** draws a sheet that isn't fully open as a floating card with side
  margins. That's the system's style. Leave it.
- Keep the Android cursor workaround in `src/hooks/useTextSelectionFix.ts` for text
  fields.

For undoing a deletion, `purchaseItem` / `undoPurchaseItem` in `src/db/repository.ts`
show the pattern: the action returns what is needed to reverse it. No function restores a
deleted row today. Run the same follow-ups as a normal change: parents' checked state,
zone counts and the reminder sync.

If the library turns out not to work, choose another one behind the same component and
explain why. `@gorhom/bottom-sheet` is the first alternative.

## 8. Project conventions

- TypeScript strict. Comments and docs are in English.
- Every new text goes in all five files of `src/locales/` (fr, en, de, es, it). French
  uses "vous", and the French wording is the mockup's. Remove keys that are no longer used.
- `ios/` and `android/` are generated and ignored by git. Don't edit them by hand.
- Buttons made of an icon alone need an accessibility label, and touch targets should be
  at least 44 pt.
- When finished, update the component list and the dialog mentions in `README.md`, and set
  this document's status line.

## 9. Checks

No simulator or emulator works on this machine, so test in a browser with `npm run web`.

1. `npx tsc --noEmit` passes.
2. In the browser, in light and dark:
   - every sheet in the table of section 2 opens, saves and closes
   - the four bugs of section 6 are gone
   - the unsaved-changes question appears for "Annuler", a tap outside and a swipe, and
     doesn't appear when nothing changed
   - deleting an item and undoing it brings back the same data
   - compare each sheet with its board
3. No create, edit or confirmation dialog still uses Paper's `Dialog` or `Alert.alert`.
   Search for both.
4. All five locale files have the same keys.

## 10. Final report

In French, short and in simple words:

- What was done, and what wasn't.
- What was checked in the browser.
- Choices made where this brief or the mockup said nothing.
- A phone checklist for the owner: swiping up, down and fast; tapping outside with and
  without changes; keyboard and pinned button; long notes; Android's back button; date
  choice; undoing a deletion; startup order. State clearly that none of this was tested on
  a phone.
- That the app needs a new native build, because the library contains native code:
  `npm run iphone` for the iPhone, `npm run android` for Android. It won't run in Expo Go.
