import { create } from "zustand";
import {
  getDb,
  resetDbConnection,
  Zone,
  ZoneWithCount,
  ItemInput,
  KitSeason,
  WantedItem,
  Tag,
  Location,
  LabelSide,
  LabelDef,
  LocationLabels,
} from "../db/database";
import { getPreference, setLastItemZone, setPreference } from "../db/preferences";
import * as repo from "../db/repository";
import { applyDecisions, closeLentLoan, eraseBorrowedLoan, listLoans, Loan } from "../db/loans";
import type { DeleteItemMode, NameChange, PurchaseUndo } from "../db/repository";
import { cancelAllReminders, requestNotificationPermissions, syncReminders } from "../notifications/reminders";
import { parseSnoozes, snoozeDate } from "../utils/reminder";
import { getTemplate, Outline } from "../db/templates";
import { findTagByName, ItemTags, TagInput } from "../utils/tags";
import { ask } from "../components/sheets/base/overlayStore";
import i18n, { applyLanguage, isLanguagePreference, LanguagePreference } from "../i18n";

export type ThemeMode = "auto" | "light" | "dark";
export type AddMenuLayout = "list" | "bar";
export type SeasonMode = "summer" | "winter";

// The map header icons that can be kept out of the ⋮ button (see MapHeaderIcons).
export const PINNABLE_HEADER_ICONS = [
  "kit",
  "out",
  "search",
  "cart",
  "move", // in a location only
  "settings", // in the overview only
] as const;
export type PinnableHeaderIcon = (typeof PINNABLE_HEADER_ICONS)[number];

// A frozen picture of where every zone sat at one moment, keyed by zone id.
// The undo/redo stacks are lists of these; restoring one writes each zone
// back to its recorded geometry.
type ZoneGeometrySnapshot = Record<string, Zone["geometry"]>;

// Cap the history so a long editing session can't grow it without bound.
const MAX_HISTORY = 50;

// Cap recent searches so the list stays a quick glance, not a full log.
const MAX_RECENT_SEARCHES = 8;

// How long data may go un-backed-up before the reminder is offered.
const BACKUP_REMINDER_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

let highlightTimer: ReturnType<typeof setTimeout> | null = null;

// Bumped by every setActiveLocation call so an earlier, slower zone query can't
// overwrite a later switch's result (see setActiveLocation).
let activeLocationSeq = 0;

// Same guard for the shopping count, whose scope follows the active location.
let shoppingCountSeq = 0;

// The startup run currently in progress, so the recovery attempts (see
// retryInit) join it instead of stacking competing passes over the same tables.
let initRun: Promise<void> | null = null;

function snapshotGeometry(zones: ZoneWithCount[]): ZoneGeometrySnapshot {
  const snapshot: ZoneGeometrySnapshot = {};
  for (const zone of zones) snapshot[zone.id] = zone.geometry;
  return snapshot;
}

// True when two outlines describe the same polygon (same canvas size and the
// same points, curve control points included). Used to skip no-op outline
// writes so a drag that ends where it started doesn't record an empty
// undo step.
function outlinesEqual(a: Outline, b: Outline): boolean {
  return a.w === b.w && a.h === b.h && JSON.stringify(a.points) === JSON.stringify(b.points);
}

// Everything outline-edit can change about a location: the polygon, and where
// its inscriptions sit on it. The two share one history — they're edited in the
// same session, on the same drawing, so undo and "discard" have to treat them
// as one piece of work.
type PlanSnapshot = { outline: Outline; labels: LocationLabels };

const LABEL_SIDES: LabelSide[] = ["front", "rear", "left", "right"];

function planSnapshot(location: Location): PlanSnapshot {
  return { outline: location.outline, labels: location.labels ?? {} };
}

// Compares the fields a label carries rather than the objects, since an absent
// side and a blank one mean the same thing on the plan.
function labelsEqual(a: LocationLabels, b: LocationLabels): boolean {
  return LABEL_SIDES.every((side) => {
    const x = a[side] ?? {};
    const y = b[side] ?? {};
    return (
      (x.text ?? "") === (y.text ?? "") &&
      !!x.hidden === !!y.hidden &&
      (x.x ?? null) === (y.x ?? null) &&
      (x.y ?? null) === (y.y ?? null)
    );
  });
}

// Restores a plan snapshot. Each half is written only if it actually differs,
// so undoing a label drag doesn't rewrite the outline row (and vice versa).
async function applyPlanSnapshot(
  locationId: string,
  target: PlanSnapshot,
  current: PlanSnapshot | null
) {
  if (!current || !outlinesEqual(current.outline, target.outline)) {
    await repo.updateLocationOutline(locationId, target.outline);
  }
  if (!current || !labelsEqual(current.labels, target.labels)) {
    await repo.updateLocationLabels(locationId, target.labels);
  }
}

// Write each zone in `snapshot` back to its recorded geometry, skipping zones
// that already match (avoids needless writes) or that no longer exist.
async function applyGeometrySnapshot(
  snapshot: ZoneGeometrySnapshot,
  zones: ZoneWithCount[]
) {
  for (const zone of zones) {
    const target = snapshot[zone.id];
    if (!target) continue;
    const g = zone.geometry;
    if (g.x === target.x && g.y === target.y && g.w === target.w && g.h === target.h) {
      continue;
    }
    await repo.updateZoneGeometry(zone.id, target);
  }
}

type AppState = {
  zones: ZoneWithCount[];
  highlightedZoneId: string | null;
  initialized: boolean;
  initError: string | null;
  editMode: boolean;
  // Layout-edit history: geometry snapshots taken *before* each move/resize.
  // Only meaningful while editMode is on; cleared whenever the set of zones
  // changes structurally (add/delete/split) so the snapshots always line up
  // with the zones that currently exist.
  undoStack: ZoneGeometrySnapshot[];
  redoStack: ZoneGeometrySnapshot[];
  // Geometry as it was the moment edit mode was entered, so "cancel all
  // changes" has a fixed target to restore to regardless of how many
  // undo/redo steps happened in between.
  editSessionSnapshot: ZoneGeometrySnapshot | null;
  themeMode: ThemeMode;
  seasonMode: SeasonMode;
  showMenuHeader: boolean;
  // Whether a zone's color washes the whole zone-detail screen (true, the
  // default) or is confined to its header (false).
  zoneColorFullScreen: boolean;
  // What the map's "+" opens into: a titled list, or a bar of big buttons.
  addMenuLayout: AddMenuLayout;
  // Buttons go to the left edge, within reach of a left thumb.
  leftHanded: boolean;
  // Which icons stay in the map header when a long location name folds the
  // others behind ⋮.
  pinnedHeaderIcons: PinnableHeaderIcon[];
  // Not stored: the map screen says when the name is too long, and the header
  // when its folded icons are showing (see MapHeaderIcons).
  headerIconsFolded: boolean;
  headerIconsOpen: boolean;
  // The user's choice, not the language actually in effect — "system" means
  // "whatever the device is set to". Read i18n.language for the resolved one.
  languagePreference: LanguagePreference;
  remindersEnabled: boolean;
  backupRemindersEnabled: boolean;
  // Whether the name of a scanned product may be asked to the internet. Null as
  // long as the user hasn't said: that counts as no (see offerProductLookup).
  productLookup: boolean | null;
  // When the last export completed (ISO), null if this install never exported.
  lastBackupAt: string | null;
  // Whether the "time to back up" modal is on screen. Decided once per launch
  // by checkBackupReminder.
  backupReminderVisible: boolean;
  expirationAlertShown: boolean;
  // The startup animation has left the screen. Sheets draw above it, so the
  // ones shown at launch wait for this.
  splashDone: boolean;
  tutorialVisible: boolean;
  recentSearches: string[];
  locations: Location[];
  // Every location's zones (with item counts), keyed by location id. Lets the
  // overview grid and setActiveLocation avoid an N+1 / blocking query per tap —
  // populated by one listAllZonesWithCounts() call and kept in sync by loadZones
  // for the active location. A location with zero zones simply has no key.
  zonesByLocation: Record<string, ZoneWithCount[]>;
  activeLocationId: string | null;
  // Whether the map screen is showing the all-locations overview (true) or a
  // single location's map (false). Lives in the store so the header (a separate
  // component in the Stack config) can hide location-only actions while it's up.
  overviewMode: boolean;
  // Sub-mode of editMode: swaps the canvas from moving/resizing zones to
  // editing the location's outline polygon (add/move/delete a vertex).
  outlineEditMode: boolean;
  // Outline-edit history, kept separate from the zone undo/redo stacks so the
  // two sub-modes each have their own undo. Each entry is a full plan snapshot
  // (outline + inscriptions) taken *before* a change; meaningful only while
  // outlineEditMode is on for the active location.
  outlineUndoStack: PlanSnapshot[];
  outlineRedoStack: PlanSnapshot[];
  // The active location's plan the moment outline-edit was entered, so "cancel"
  // can restore it regardless of how many edits happened in between.
  outlineEditSessionSnapshot: PlanSnapshot | null;
  // How many things are on the shopping list the header's cart would open:
  // the active location's, or every location's on the overview. Refreshed by
  // the map screen, the only one that shows the cart.
  shoppingCount: number;
  // In the user's order.
  tags: Tag[];
  // The tags put on each item itself (see allTagsOf for those of its groups).
  // Replaced as a whole by reloadTags, so a list that didn't change between
  // two renders keeps its identity.
  itemTags: ItemTags;
  // Locations lent to another phone or borrowed from one (see db/loans).
  loans: Loan[];
  // What the other person sees when lending. Empty until it is asked.
  firstName: string;
  // Expiration reminders for the locations of `loans`.
  loanReminders: boolean;
  init: () => Promise<void>;
  // Restarts a startup that failed or never came back (see the action).
  retryInit: () => Promise<void>;
  reloadLocations: () => Promise<void>;
  // Repopulates zonesByLocation for every location in one query. Call whenever
  // the zone set for a location other than the active one may have changed.
  reloadZonesByLocation: () => Promise<void>;
  setOverviewMode: (overview: boolean) => void;
  setActiveLocation: (locationId: string, options?: { keepOverviewMode?: boolean }) => Promise<void>;
  addLocation: (name: string, templateId: string, icon: string) => Promise<string>;
  renameLocation: (locationId: string, name: string, icon: string) => Promise<void>;
  deleteLocation: (locationId: string) => Promise<void>;
  updateLocationOutline: (locationId: string, outline: Outline) => Promise<void>;
  updateLocationLabel: (
    locationId: string,
    side: LabelSide,
    patch: Partial<LabelDef>
  ) => Promise<void>;
  resetLocationLabel: (locationId: string, side: LabelSide) => Promise<void>;
  toggleOutlineEditMode: () => void;
  enterOutlineEditMode: () => void;
  undoOutline: () => Promise<void>;
  redoOutline: () => Promise<void>;
  cancelOutlineEdit: () => Promise<void>;
  showTutorial: () => void;
  dismissTutorial: () => Promise<void>;
  setThemeMode: (mode: ThemeMode) => Promise<void>;
  reloadThemeMode: () => Promise<void>;
  setShowMenuHeader: (show: boolean) => Promise<void>;
  reloadShowMenuHeader: () => Promise<void>;
  setZoneColorFullScreen: (full: boolean) => Promise<void>;
  reloadZoneColorFullScreen: () => Promise<void>;
  setAddMenuLayout: (layout: AddMenuLayout) => Promise<void>;
  reloadAddMenuLayout: () => Promise<void>;
  setLeftHanded: (on: boolean) => Promise<void>;
  reloadLeftHanded: () => Promise<void>;
  setPinnedHeaderIcons: (icons: PinnableHeaderIcon[]) => Promise<void>;
  reloadPinnedHeaderIcons: () => Promise<void>;
  setHeaderIconsFolded: (folded: boolean) => void;
  setHeaderIconsOpen: (open: boolean) => void;
  setLanguagePreference: (preference: LanguagePreference) => Promise<void>;
  reloadLanguagePreference: () => Promise<void>;
  setSeasonMode: (mode: SeasonMode) => Promise<void>;
  reloadSeasonMode: () => Promise<void>;
  setRemindersEnabled: (enabled: boolean) => Promise<boolean>;
  reloadRemindersEnabled: () => Promise<void>;
  reconcileRemindersPermission: () => Promise<boolean>;
  setBackupRemindersEnabled: (enabled: boolean) => Promise<void>;
  reloadBackupSettings: () => Promise<void>;
  setProductLookup: (enabled: boolean) => Promise<void>;
  reloadProductLookup: () => Promise<void>;
  checkBackupReminder: () => Promise<void>;
  snoozeBackupReminder: () => Promise<void>;
  dismissBackupReminder: () => void;
  recordBackupDone: () => Promise<void>;
  setExpirationAlertShown: (shown: boolean) => void;
  setSplashDone: () => void;
  addRecentSearch: (query: string) => Promise<void>;
  removeRecentSearch: (query: string) => Promise<void>;
  reloadRecentSearches: () => Promise<void>;
  syncRemindersIfEnabled: () => Promise<void>;
  // Brings an item's reminder back tomorrow. False: it has no date any more.
  snoozeReminder: (itemId: string) => Promise<boolean>;
  reloadLoans: () => Promise<void>;
  // After a loan started, came back or ended: everything it may have changed.
  refreshAfterLoan: () => Promise<void>;
  // Ends a loan without an exchange: erases the borrowed copy, or stops
  // waiting for the one that was lent.
  endLoan: (loan: Loan) => Promise<void>;
  setFirstName: (name: string) => Promise<void>;
  setLoanReminders: (enabled: boolean) => Promise<void>;
  reloadLoanSettings: () => Promise<void>;
  loadZones: () => Promise<void>;
  // parentId stores the new item inside that one (see utils/itemTree).
  addItem: (zoneId: string, input: ItemInput, parentId?: string | null) => Promise<void>;
  // mode "keep" deletes only this item and moves what was inside it up one
  // level; "all" deletes its contents too (see repo.deleteItem).
  // Resolves to a function that puts the item back. It restores the item alone,
  // so only offer it when nothing was inside.
  deleteItem: (itemId: string, mode?: DeleteItemMode) => Promise<() => Promise<void>>;
  updateItem: (itemId: string, input: ItemInput) => Promise<void>;
  setItemQuantity: (itemId: string, quantity: number) => Promise<void>;
  setItemToBuy: (itemId: string, toBuy: boolean) => Promise<void>;
  // "YYYY-MM-DD", or null to remove the date.
  setItemExpiration: (itemId: string, date: string | null) => Promise<void>;
  reloadShoppingCount: () => Promise<void>;
  // Both resolve to a function that takes the purchase back.
  purchaseItem: (
    itemId: string,
    bought: number,
    keepOld: boolean,
    check: boolean
  ) => Promise<() => Promise<void>>;
  reloadTags: () => Promise<void>;
  // Resolves to the tags, in the order given. One whose name is already taken
  // resolves to the tag that has it.
  createTags: (inputs: TagInput[]) => Promise<Tag[]>;
  updateTag: (id: string, input: TagInput) => Promise<void>;
  deleteTag: (id: string) => Promise<void>;
  reorderTags: (ids: string[]) => Promise<void>;
  // Resolves to a function that puts the items' tags back.
  changeItemsTags: (
    itemIds: string[],
    addIds: string[],
    removeIds: string[]
  ) => Promise<() => Promise<void>>;
  // Turns name prefixes into tags. `newTags` are created along the way, under
  // the ids the changes refer to. Resolves to how many names changed.
  applyNameChanges: (changes: NameChange[], newTags: (TagInput & { id: string })[]) => Promise<number>;
  undoNameChanges: () => Promise<void>;
  // Whether to offer the first tags now: once per device, and only when there
  // is something to tag.
  checkTagSetup: () => Promise<boolean>;
  moveItem: (itemId: string, newZoneId: string) => Promise<void>;
  // Stores an item inside another one of its zone, or (null) straight in it.
  setItemParent: (itemId: string, parentId: string | null) => Promise<void>;
  setItemOutOfVan: (itemId: string, outOfVan: boolean) => Promise<void>;
  // Leaves `count` of it out (2 of 5); 0 or all works like setItemOutOfVan.
  setItemOutCount: (itemId: string, count: number) => Promise<void>;
  // Same as setItemOutOfVan for several items at once ("Tout charger").
  setItemsOutOfVan: (itemIds: string[], outOfVan: boolean) => Promise<void>;
  // Things still needed for a season's kit. They carry no zone and no count,
  // so — unlike the item mutations — there is no store state to refresh: the
  // kit and search screens read them straight from the repository.
  addWantedItem: (name: string, season: KitSeason, notes: string) => Promise<void>;
  updateWantedItem: (id: string, name: string, season: KitSeason, notes: string) => Promise<void>;
  // Resolves to a function that puts it back.
  deleteWantedItem: (id: string) => Promise<() => Promise<void>>;
  // "Je l'ai": turns a wanted item into a real item in zoneId.
  fulfillWantedItem: (
    wanted: WantedItem,
    zoneId: string,
    outOfVan: boolean,
    quantity: number
  ) => Promise<() => Promise<void>>;
  setItemChecked: (itemId: string, checked: boolean) => Promise<void>;
  resetChecklist: (zoneId: string) => Promise<void>;
  setHighlightedZoneId: (zoneId: string | null) => void;
  updateZone: (
    zoneId: string,
    name: string,
    color: string,
    fillOpacity: number,
    checklist: boolean,
    shopUnchecked: boolean
  ) => Promise<void>;
  deleteZone: (zoneId: string) => Promise<void>;
  addZone: (
    name: string,
    color: string,
    geometry: Zone["geometry"],
    checklist?: boolean
  ) => Promise<void>;
  splitZone: (zoneId: string) => Promise<string | undefined>;
  toggleEditMode: () => void;
  updateZoneGeometry: (zoneId: string, geometry: Zone["geometry"]) => Promise<void>;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  cancelEditChanges: () => Promise<void>;
  requestDiscard: () => Promise<void>;
};

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

let reminderSyncTimer: ReturnType<typeof setTimeout> | null = null;
// Collapses a burst of item add/edit/delete calls (e.g. an import, or several
// quick edits) into a single reminder resync instead of a full
// cancel-every-notification-and-reschedule pass per mutation. Not awaited by
// its callers — the resync happens in the background after the debounce
// window, well after the mutation that triggered it has already returned.
const REMINDER_SYNC_DEBOUNCE_MS = 500;

function scheduleReminderSync(get: () => AppState): void {
  if (reminderSyncTimer) clearTimeout(reminderSyncTimer);
  reminderSyncTimer = setTimeout(() => {
    reminderSyncTimer = null;
    get()
      .syncRemindersIfEnabled()
      .catch((err) => console.warn("Reminder sync failed", err));
  }, REMINDER_SYNC_DEBOUNCE_MS);
}

// For changes that can touch a location other than the active one (the kit,
// search and shopping screens span them all): every location's tiles, then the
// active zones.
async function refreshAllZones(get: () => AppState): Promise<void> {
  await get().reloadZonesByLocation();
  await get().loadZones();
}

// The user's own locations, without those borrowed from another phone.
export function ownLocations(state: Pick<AppState, "locations" | "loans">): Location[] {
  const borrowed = new Set(
    state.loans.filter((loan) => loan.role === "borrowed").map((loan) => loan.locationId)
  );
  return borrowed.size === 0
    ? state.locations
    : state.locations.filter((l) => !borrowed.has(l.id));
}

// Null for the user's own locations.
export function borrowedLoanOf(loans: Loan[], locationId: string | null): Loan | null {
  return loans.find((l) => l.role === "borrowed" && l.locationId === locationId) ?? null;
}

export const useAppStore = create<AppState>((set, get) => ({
  zones: [],
  highlightedZoneId: null,
  initialized: false,
  initError: null,
  editMode: false,
  undoStack: [],
  redoStack: [],
  editSessionSnapshot: null,
  shoppingCount: 0,
  tags: [],
  itemTags: new Map(),
  loans: [],
  firstName: "",
  loanReminders: true,
  themeMode: "auto",
  seasonMode: "summer",
  showMenuHeader: true,
  zoneColorFullScreen: true,
  addMenuLayout: "list",
  leftHanded: false,
  pinnedHeaderIcons: [],
  headerIconsFolded: false,
  headerIconsOpen: false,
  languagePreference: "system",
  remindersEnabled: false,
  backupRemindersEnabled: true,
  productLookup: null,
  lastBackupAt: null,
  backupReminderVisible: false,
  expirationAlertShown: false,
  splashDone: false,
  tutorialVisible: false,
  recentSearches: [],
  locations: [],
  zonesByLocation: {},
  activeLocationId: null,
  overviewMode: false,
  outlineEditMode: false,
  outlineUndoStack: [],
  outlineRedoStack: [],
  outlineEditSessionSnapshot: null,

  init: async () => {
    if (get().initialized) return;
    // Called on mount and again by every recovery attempt (focus, foreground,
    // pull-to-refresh): join the pass already running rather than starting a
    // competing one.
    if (initRun) return initRun;
    const run = (async () => {
      set({ initError: null });
      try {
        await getDb();
        // First, so everything loaded below — and any string this pass writes
        // to the database — sees the language the user actually chose. On a
        // fresh install there's no stored preference yet, which resolves to
        // the device language, matching what getDb() just seeded.
        await get().reloadLanguagePreference();
        await get().reloadThemeMode();
        await get().reloadShowMenuHeader();
        await get().reloadZoneColorFullScreen();
        await get().reloadAddMenuLayout();
        await get().reloadLeftHanded();
        await get().reloadPinnedHeaderIcons();
        await get().reloadSeasonMode();
        await get().reloadRemindersEnabled();
        await get().reloadBackupSettings();
        await get().reloadProductLookup();
        await get().reloadRecentSearches();
        // Both queries are needed regardless (locations + all zones), so doing
        // them here up front populates zonesByLocation for every location and
        // means the resolved active location's zones below come from cache
        // rather than a second, redundant query.
        await get().reloadLocations();
        await get().reloadZonesByLocation();
        await get().reloadTags();
        await get().reloadLoanSettings();
        await get().reloadLoans();

        // The backup reminder measures "how long has it been" from the last
        // export — an install that never exported has nothing to measure from,
        // so first launch is recorded as the starting point.
        if (!(await getPreference("firstLaunchAt"))) {
          await setPreference("firstLaunchAt", new Date().toISOString());
        }

        // Resolve which location is active: the persisted preference if it
        // still exists, otherwise the first location (e.g. right after the
        // one-time migration created the default "Van" location).
        const locations = get().locations;
        const storedId = await getPreference("activeLocationId");
        const resolvedId =
          (storedId && locations.some((l) => l.id === storedId) ? storedId : null) ??
          locations[0]?.id ??
          null;
        set({ activeLocationId: resolvedId });
        if (resolvedId && resolvedId !== storedId) {
          await setPreference("activeLocationId", resolvedId);
        }

        // Start on the all-locations overview, unless there's exactly one
        // location — then land directly inside it (no reason to show a one-tile
        // overview). Migrated single-"Van" installs therefore behave as before.
        set({ overviewMode: locations.length !== 1 });

        // zonesByLocation was just populated above, so this is a cache read,
        // not a third query.
        set((s) => ({ zones: resolvedId ? s.zonesByLocation[resolvedId] ?? [] : [] }));
        // First launch: no "tutorialShown" preference yet → surface the guided
        // tour. Dismissing it records the preference so it never auto-opens again.
        const tutorialShown = await getPreference("tutorialShown");
        set({ initialized: true, tutorialVisible: tutorialShown !== "yes" });
        // Those scheduled by an older version have neither the place nor the
        // buttons.
        scheduleReminderSync(get);
      } catch (err) {
        set({ initError: err instanceof Error ? err.message : String(err) });
      }
    })();
    initRun = run;
    // Only clears its own registration: a retry that gave up on this run has
    // already replaced it, and must not be unregistered by the run it replaced.
    run.finally(() => {
      if (initRun === run) initRun = null;
    });
    return run;
  },

  // Startup that never finished — an error, or a pass still hanging on a
  // database call that will never come back — used to mean a blank main screen
  // for the life of the process, since nothing ever asked again. This is the
  // way back: throw away whatever the last attempt was waiting on and start a
  // clean one. Safe to call at any time; it's a no-op once startup succeeded.
  retryInit: async () => {
    if (get().initialized) return;
    resetDbConnection();
    initRun = null;
    await get().init();
  },

  reloadLocations: async () => {
    const locations = await repo.listLocations();
    set({ locations });
  },

  reloadZonesByLocation: async () => {
    const all = await repo.listAllZonesWithCounts();
    const grouped: Record<string, ZoneWithCount[]> = {};
    for (const zone of all) {
      (grouped[zone.location_id] ??= []).push(zone);
    }
    set({ zonesByLocation: grouped });
  },

  setOverviewMode: (overview) => set({ overviewMode: overview }),

  setActiveLocation: async (locationId, options) => {
    const seq = ++activeLocationSeq;
    const cached = get().zonesByLocation[locationId];
    // Deletion switches the active location while staying on the overview —
    // touching overviewMode there would flip it false and back on separate
    // renders, flashing the location view in between (#deleteLocation).
    const overviewPatch = options?.keepOverviewMode ? {} : { overviewMode: false };

    if (cached) {
      // Cache hit: switch synchronously, on the same tick as the tap, so a
      // flight animation kicked off right after this call starts on the very
      // next frame instead of waiting on a DB round-trip. Location and zones
      // still land in one set() — the invariant that guards against a frame of
      // the new outline over stale zones (see the fallback path below) holds
      // here too, since both come from the same cache entry.
      set({ activeLocationId: locationId, zones: cached, ...overviewPatch });
      // Reconcile against the DB in the background in case the cache is stale
      // (e.g. another device's export just got restored). Silently dropped if
      // a newer switch has since taken over, or if it fails outright — the
      // cached data already rendered and stays as the fallback.
      repo
        .listZonesWithCounts(locationId)
        .then((zones) => {
          if (seq !== activeLocationSeq) return;
          set((s) => ({
            zones,
            zonesByLocation: { ...s.zonesByLocation, [locationId]: zones },
          }));
        })
        .catch((err) => console.warn("Reconciling active location's zones failed", err));
      await setPreference("activeLocationId", locationId);
      return;
    }

    // No cache entry yet (e.g. a location just created this session). Fetch
    // the new location's zones *before* switching. Committing the id first
    // would render one frame of the new outline against the previous
    // location's zones (they only arrive when the query resolves) — the map
    // visibly flashed the old layout before snapping to the right one.
    const zones = await repo.listZonesWithCounts(locationId);
    // A newer switch started while this query was in flight (fast taps in the
    // overview): its result is the one that must win, so drop this one.
    if (seq !== activeLocationSeq) return;
    // Location, its zones and leaving the overview land in a single render, so
    // the first frame of the new map is already the correct one.
    set((s) => ({
      activeLocationId: locationId,
      zones,
      ...overviewPatch,
      zonesByLocation: { ...s.zonesByLocation, [locationId]: zones },
    }));
    await setPreference("activeLocationId", locationId);
  },

  addLocation: async (name, templateId, icon) => {
    const template = getTemplate(templateId);
    const id = generateId();
    await repo.insertLocation(id, name, template.outline, icon);
    await repo.instantiateTemplate(id, template);
    await get().reloadLocations();
    await get().setActiveLocation(id);
    // Reminders name the location once there are several.
    scheduleReminderSync(get);
    return id;
  },

  renameLocation: async (locationId, name, icon) => {
    await repo.updateLocation(locationId, name, icon);
    await get().reloadLocations();
    scheduleReminderSync(get);
  },

  deleteLocation: async (locationId) => {
    const { activeLocationId } = get();
    // Never delete the last remaining location — there must always be
    // somewhere for zones/items to live. A borrowed one will go.
    if (ownLocations(get()).length <= 1) return;
    await repo.deleteLocation(locationId);
    await get().reloadLocations();
    await get().reloadLoans();
    scheduleReminderSync(get);
    set((s) => {
      if (!(locationId in s.zonesByLocation)) return {};
      const next = { ...s.zonesByLocation };
      delete next[locationId];
      return { zonesByLocation: next };
    });
    if (activeLocationId === locationId) {
      const next = get().locations[0];
      // Deletion is only ever triggered from the all-locations overview —
      // stay there rather than following setActiveLocation into the deleted
      // location's replacement (keepOverviewMode avoids even a one-frame
      // flash of the location view while switching).
      if (next) await get().setActiveLocation(next.id, { keepOverviewMode: true });
    }
  },

  updateLocationOutline: async (locationId, outline) => {
    const loc = get().locations.find((l) => l.id === locationId);
    // A drag that ends where it started (or a discrete edit that changes
    // nothing) is a no-op — don't write it or push an empty undo step.
    if (loc && outlinesEqual(loc.outline, outline)) return;
    await repo.updateLocationOutline(locationId, outline);
    // While editing the outline, record how the plan stood *before* this change
    // so it can be undone (mirrors updateZoneGeometry for zones). Edits made
    // outside outline-edit mode don't feed the history.
    set((s) =>
      s.outlineEditMode && loc
        ? {
            outlineUndoStack: [...s.outlineUndoStack, planSnapshot(loc)].slice(-MAX_HISTORY),
            outlineRedoStack: [],
          }
        : {}
    );
    await get().reloadLocations();
  },

  updateLocationLabel: async (locationId, side, patch) => {
    const loc = get().locations.find((l) => l.id === locationId);
    if (!loc) return;
    // Merge the patch onto the existing side so a drag ({x,y}) keeps the text
    // and a rename keeps a dragged position.
    const prev = loc.labels?.[side] ?? {};
    const merged = { ...prev, ...patch };
    const text = merged.text?.trim() ?? "";
    const hasPos = merged.x != null && merged.y != null;
    const next = { ...(loc.labels ?? {}) };
    // A side carries information if it has custom text, is hidden, OR sits at a
    // custom (dragged) position. Only when none of these hold is it dropped so
    // front/rear fall back to their default and left/right disappear.
    if (!text && !merged.hidden && !hasPos) {
      delete next[side];
    } else {
      next[side] = {
        ...(text ? { text } : {}),
        ...(merged.hidden ? { hidden: true } : {}),
        ...(hasPos ? { x: Math.round(merged.x!), y: Math.round(merged.y!) } : {}),
      };
    }
    // A rename that changes nothing, or a drag that lands where it started,
    // shouldn't cost an undo step.
    if (labelsEqual(loc.labels ?? {}, next)) return;
    const before = planSnapshot(loc);
    await repo.updateLocationLabels(locationId, next);
    // Inscriptions are only editable inside outline-edit, and they're part of
    // the same drawing as the outline — so they go on the same history, and
    // "discard" puts them back too.
    set((s) =>
      s.outlineEditMode
        ? {
            outlineUndoStack: [...s.outlineUndoStack, before].slice(-MAX_HISTORY),
            outlineRedoStack: [],
          }
        : {}
    );
    await get().reloadLocations();
  },

  resetLocationLabel: async (locationId, side) => {
    const loc = get().locations.find((l) => l.id === locationId);
    if (!loc?.labels?.[side]) return;
    // Full clear: text, hidden and any custom position all go, returning the
    // side to its default text at its default anchor.
    const next = { ...loc.labels };
    delete next[side];
    const before = planSnapshot(loc);
    await repo.updateLocationLabels(locationId, next);
    set((s) =>
      s.outlineEditMode
        ? {
            outlineUndoStack: [...s.outlineUndoStack, before].slice(-MAX_HISTORY),
            outlineRedoStack: [],
          }
        : {}
    );
    await get().reloadLocations();
  },

  showTutorial: () => set({ tutorialVisible: true }),

  dismissTutorial: async () => {
    set({ tutorialVisible: false });
    await setPreference("tutorialShown", "yes");
  },

  setThemeMode: async (mode) => {
    set({ themeMode: mode });
    await setPreference("themeMode", mode);
  },

  // Reads the persisted themeMode into in-memory state without writing back
  // to the DB. Used on startup and after an import (whose row is already in
  // the DB) so the UI reflects the stored/restored theme.
  reloadThemeMode: async () => {
    const storedMode = await getPreference("themeMode");
    if (storedMode === "auto" || storedMode === "light" || storedMode === "dark") {
      set({ themeMode: storedMode });
    }
  },

  setShowMenuHeader: async (show) => {
    set({ showMenuHeader: show });
    await setPreference("showMenuHeader", show ? "on" : "off");
  },

  // Mirrors reloadThemeMode. Absence of a stored preference means "on" (the
  // default), so only an explicit "off" flips it.
  reloadShowMenuHeader: async () => {
    const stored = await getPreference("showMenuHeader");
    set({ showMenuHeader: stored !== "off" });
  },

  setZoneColorFullScreen: async (full) => {
    set({ zoneColorFullScreen: full });
    await setPreference("zoneColorFullScreen", full ? "on" : "off");
  },

  // Mirrors reloadShowMenuHeader. Absence of a stored preference means "on"
  // (the default), so only an explicit "off" flips it.
  reloadZoneColorFullScreen: async () => {
    const stored = await getPreference("zoneColorFullScreen");
    set({ zoneColorFullScreen: stored !== "off" });
  },

  setAddMenuLayout: async (layout) => {
    set({ addMenuLayout: layout });
    await setPreference("addMenuLayout", layout);
  },

  reloadAddMenuLayout: async () => {
    const stored = await getPreference("addMenuLayout");
    set({ addMenuLayout: stored === "bar" ? "bar" : "list" });
  },

  setLeftHanded: async (on) => {
    set({ leftHanded: on });
    await setPreference("leftHanded", on ? "on" : "off");
  },

  reloadLeftHanded: async () => {
    const stored = await getPreference("leftHanded");
    set({ leftHanded: stored === "on" });
  },

  setPinnedHeaderIcons: async (icons) => {
    set({ pinnedHeaderIcons: icons });
    await setPreference("pinnedHeaderIcons", icons.join(","));
  },

  // Absence of a stored preference means none is pinned (the default).
  reloadPinnedHeaderIcons: async () => {
    const stored = (await getPreference("pinnedHeaderIcons"))?.split(",") ?? [];
    set({ pinnedHeaderIcons: PINNABLE_HEADER_ICONS.filter((icon) => stored.includes(icon)) });
  },

  setHeaderIconsFolded: (folded) => set({ headerIconsFolded: folded }),
  setHeaderIconsOpen: (open) => set({ headerIconsOpen: open }),

  setLanguagePreference: async (preference) => {
    set({ languagePreference: preference });
    await applyLanguage(preference);
    await setPreference("language", preference);
    scheduleReminderSync(get);
  },

  // Mirrors reloadThemeMode, plus the side effect of actually switching i18n:
  // the app renders in the device language until this runs (the preference
  // lives in SQLite, which isn't open yet at i18n init), so startup and
  // post-import both need it to apply the stored choice, not just record it.
  reloadLanguagePreference: async () => {
    const stored = await getPreference("language");
    const preference: LanguagePreference = isLanguagePreference(stored) ? stored : "system";
    set({ languagePreference: preference });
    await applyLanguage(preference);
  },

  setSeasonMode: async (mode) => {
    set({ seasonMode: mode });
    await setPreference("seasonMode", mode);
  },

  // Mirrors reloadShowMenuHeader: absence of a stored preference means the
  // default ("summer"), so this always sets a value rather than leaving
  // whatever was in memory before the read — important after an import,
  // where the preferences table was just cleared and re-seeded from the
  // backup (see importAllData).
  reloadSeasonMode: async () => {
    const storedMode = await getPreference("seasonMode");
    set({ seasonMode: storedMode === "winter" ? "winter" : "summer" });
  },

  setRemindersEnabled: async (enabled) => {
    if (!enabled) {
      set({ remindersEnabled: false });
      await setPreference("remindersEnabled", "off");
      await cancelAllReminders();
      return true;
    }
    const granted = await requestNotificationPermissions();
    set({ remindersEnabled: granted });
    await setPreference("remindersEnabled", granted ? "on" : "off");
    if (granted) await get().syncRemindersIfEnabled();
    return granted;
  },

  // Mirrors reloadThemeMode: reads the persisted preference into in-memory
  // state without writing back, for startup and post-import refresh.
  reloadRemindersEnabled: async () => {
    const stored = await getPreference("remindersEnabled");
    set({ remindersEnabled: stored === "on" });
  },

  // After an import the "reminders on" preference comes from the backup, i.e.
  // possibly from another device. If this device hasn't granted notification
  // permission (asks once if never asked; iOS answers "denied" without a
  // prompt when already refused), switch reminders off and persist it so the
  // switch tells the truth. Returns true when it had to turn them off.
  reconcileRemindersPermission: async () => {
    if (!get().remindersEnabled) return false;
    if (await requestNotificationPermissions()) return false;
    set({ remindersEnabled: false });
    await setPreference("remindersEnabled", "off");
    return true;
  },

  setBackupRemindersEnabled: async (enabled) => {
    set({ backupRemindersEnabled: enabled });
    await setPreference("backupRemindersEnabled", enabled ? "on" : "off");
  },

  // Mirrors reloadThemeMode for the backup section: absence of a stored
  // preference means "on" (reminders are opt-out), so only an explicit "off"
  // disables them.
  reloadBackupSettings: async () => {
    const [stored, lastBackupAt] = await Promise.all([
      getPreference("backupRemindersEnabled"),
      getPreference("lastBackupAt"),
    ]);
    set({ backupRemindersEnabled: stored !== "off", lastBackupAt });
  },

  setProductLookup: async (enabled) => {
    set({ productLookup: enabled });
    await setPreference(repo.PRODUCT_LOOKUP_KEY, enabled ? "on" : "off");
  },

  // Off unless turned on: it is the only thing that uses the internet.
  reloadProductLookup: async () => {
    const stored = await getPreference(repo.PRODUCT_LOOKUP_KEY);
    set({ productLookup: stored ? stored === "on" : null });
  },

  // Decides once per launch whether to prompt for a backup. All three of the
  // conditions must hold: reminders on, nothing exported for a week, and data
  // that has actually moved since the last export — nagging about a backup
  // that would be byte-identical to the last one is just noise.
  checkBackupReminder: async () => {
    if (!get().backupRemindersEnabled) return;

    // "Remind me tomorrow" parks the prompt until the stored moment passes.
    const snoozedUntil = await getPreference("backupReminderSnoozeUntil");
    if (snoozedUntil && Date.now() < Date.parse(snoozedUntil)) return;

    // An install with no items has nothing worth losing yet.
    const { fingerprint, itemCount } = await repo.getDataFingerprint();
    if (itemCount === 0) return;
    if (fingerprint === (await getPreference("lastBackupFingerprint"))) return;

    const reference =
      (await getPreference("lastBackupAt")) ?? (await getPreference("firstLaunchAt"));
    const referenceMs = reference ? Date.parse(reference) : NaN;
    if (Number.isNaN(referenceMs)) return;
    if (Date.now() - referenceMs < BACKUP_REMINDER_DAYS * DAY_MS) return;

    set({ backupReminderVisible: true });
  },

  snoozeBackupReminder: async () => {
    set({ backupReminderVisible: false });
    await setPreference(
      "backupReminderSnoozeUntil",
      new Date(Date.now() + DAY_MS).toISOString()
    );
  },

  dismissBackupReminder: () => set({ backupReminderVisible: false }),

  // Records the data as safely exported: the moment, and the fingerprint it had
  // at that moment, so the reminder stays quiet until something actually
  // changes. Any pending snooze is cleared — it was about a backup that has
  // now happened.
  recordBackupDone: async () => {
    const now = new Date().toISOString();
    const { fingerprint } = await repo.getDataFingerprint();
    set({ lastBackupAt: now, backupReminderVisible: false });
    await setPreference("lastBackupAt", now);
    await setPreference("lastBackupFingerprint", fingerprint);
    await setPreference("backupReminderSnoozeUntil", "");
  },

  setExpirationAlertShown: (shown) => set({ expirationAlertShown: shown }),

  setSplashDone: () => set({ splashDone: true }),

  addRecentSearch: async (query) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    const withoutDupes = get().recentSearches.filter(
      (s) => s.toLowerCase() !== trimmed.toLowerCase()
    );
    const next = [trimmed, ...withoutDupes].slice(0, MAX_RECENT_SEARCHES);
    set({ recentSearches: next });
    await setPreference("recentSearches", JSON.stringify(next));
  },

  removeRecentSearch: async (query) => {
    const next = get().recentSearches.filter(
      (s) => s.toLowerCase() !== query.toLowerCase()
    );
    set({ recentSearches: next });
    await setPreference("recentSearches", JSON.stringify(next));
  },

  // Mirrors reloadThemeMode: reads the persisted preference into in-memory
  // state without writing back, for startup. Guards against missing/malformed
  // stored data since it's free-form JSON rather than a fixed enum.
  reloadRecentSearches: async () => {
    const stored = await getPreference("recentSearches");
    try {
      const parsed = JSON.parse(stored ?? "[]");
      if (Array.isArray(parsed)) {
        set({ recentSearches: parsed.filter((s) => typeof s === "string") });
      }
    } catch {
      // Leave the default [] in place.
    }
  },

  syncRemindersIfEnabled: async () => {
    if (!get().remindersEnabled) return;
    const items = await repo.listAllItems();
    const snoozes = parseSnoozes(await getPreference(repo.REMINDER_SNOOZES_KEY));
    // Once it is back, a lent location is the owner's again, whatever is left
    // to review.
    const muted = new Set(
      get().loanReminders
        ? []
        : get()
            .loans.filter((loan) => !loan.returned)
            .map((loan) => loan.locationId)
    );
    await syncReminders(items, {
      snoozes,
      mutedLocations: muted,
      showLocation: get().locations.length > 1,
    });
  },

  snoozeReminder: async (itemId) => {
    const expires = (await repo.getItemPlace(itemId))?.expiration_date;
    if (!expires) return false;
    const stored = parseSnoozes(await getPreference(repo.REMINDER_SNOOZES_KEY));
    // Those already past are done with.
    const snoozes = Object.fromEntries(
      Object.entries(stored).filter(([, snooze]) => snooze.at > Date.now())
    );
    snoozes[itemId] = { at: snoozeDate().getTime(), expires };
    await setPreference(repo.REMINDER_SNOOZES_KEY, JSON.stringify(snoozes));
    // Still starting: the pass at the end of startup takes it in.
    if (get().initialized) await get().syncRemindersIfEnabled();
    return true;
  },

  reloadLoans: async () => {
    let loans = await listLoans();
    // Back, with nothing (left) to decide: what was decided applies, and the
    // loan is over.
    const finished = loans.filter((loan) => loan.returned && loan.toReview === 0);
    if (finished.length > 0) {
      for (const loan of finished) await applyDecisions(loan.id);
      loans = await listLoans();
      await get().reloadTags();
      await refreshAllZones(get);
    }
    set({ loans });
  },

  refreshAfterLoan: async () => {
    await get().reloadLoans();
    await get().reloadLocations();
    await get().reloadTags();
    await get().reloadZonesByLocation();
    const { locations, activeLocationId } = get();
    if (!locations.some((l) => l.id === activeLocationId) && locations[0]) {
      // The erased copy was the open location.
      set({ overviewMode: true });
      await get().setActiveLocation(locations[0].id, { keepOverviewMode: true });
    } else {
      await get().loadZones();
    }
    scheduleReminderSync(get);
  },

  endLoan: async (loan) => {
    await (loan.role === "borrowed" ? eraseBorrowedLoan(loan.id) : closeLentLoan(loan.id));
    await get().refreshAfterLoan();
  },

  setFirstName: async (name) => {
    set({ firstName: name });
    await setPreference("firstName", name.trim());
  },

  setLoanReminders: async (enabled) => {
    set({ loanReminders: enabled });
    await setPreference("loanReminders", enabled ? "on" : "off");
    await get().syncRemindersIfEnabled();
  },

  // Mirrors reloadBackupSettings: reminders are on unless turned off.
  reloadLoanSettings: async () => {
    const [firstName, reminders] = await Promise.all([
      getPreference("firstName"),
      getPreference("loanReminders"),
    ]);
    set({ firstName: firstName ?? "", loanReminders: reminders !== "off" });
  },

  loadZones: async () => {
    const locationId = get().activeLocationId;
    if (!locationId) {
      set({ zones: [] });
      return;
    }
    const zones = await repo.listZonesWithCounts(locationId);
    // Every zone mutation stays within the active location, so refreshing its
    // zonesByLocation entry here (rather than a full reloadZonesByLocation) is
    // enough to keep the overview grid's tiles in sync too.
    set((s) => ({ zones, zonesByLocation: { ...s.zonesByLocation, [locationId]: zones } }));
  },

  addItem: async (zoneId, input, parentId = null) => {
    await repo.insertItem(generateId(), zoneId, input, parentId);
    const inZone = (z: Zone) => z.id === zoneId;
    // A scanned product can go to another location than the open one.
    if (get().zones.some(inZone)) await get().loadZones();
    else await refreshAllZones(get);
    if (input.tagIds.length > 0) await get().reloadTags();
    scheduleReminderSync(get);
    const locationId = Object.values(get().zonesByLocation).flat().find(inZone)?.location_id;
    // Only a convenience for next time: the item itself is saved.
    if (locationId) {
      setLastItemZone(locationId, zoneId).catch((e) =>
        console.warn("Remembering the zone failed", e)
      );
    }
  },

  deleteItem: async (itemId, mode = "all") => {
    const deleted = await repo.deleteItem(itemId, mode);
    await refreshAllZones(get);
    scheduleReminderSync(get);
    return async () => {
      if (!deleted) return;
      await repo.restoreItem(deleted);
      await refreshAllZones(get);
      await get().reloadTags();
      scheduleReminderSync(get);
    };
  },

  updateItem: async (itemId, input) => {
    await repo.updateItem(itemId, input);
    // All locations: its quantity may change the ring of a zone elsewhere.
    await refreshAllZones(get);
    await get().reloadTags();
    scheduleReminderSync(get);
  },

  // Zones count pieces for the map's "still in the van" ring. Every
  // location: search and Courses can change an item outside the active one.
  setItemQuantity: async (itemId, quantity) => {
    await repo.setItemQuantity(itemId, quantity);
    await refreshAllZones(get);
    scheduleReminderSync(get);
  },

  setItemToBuy: async (itemId, toBuy) => {
    await repo.setItemToBuy(itemId, toBuy);
  },

  setItemExpiration: async (itemId, date) => {
    await repo.setItemExpiration(itemId, date);
    scheduleReminderSync(get);
  },

  reloadShoppingCount: async () => {
    const seq = ++shoppingCountSeq;
    const { overviewMode, activeLocationId } = get();
    const shoppingCount = await repo.countShopping(overviewMode ? null : activeLocationId);
    if (seq === shoppingCountSeq) set({ shoppingCount });
  },

  purchaseItem: async (itemId, bought, keepOld, check) => {
    const undo: PurchaseUndo = await repo.purchaseItem(itemId, bought, keepOld, check);
    await refreshAllZones(get);
    scheduleReminderSync(get);
    return async () => {
      await repo.undoPurchaseItem(undo);
      await refreshAllZones(get);
      scheduleReminderSync(get);
    };
  },

  reloadTags: async () => {
    const tags = await repo.listTags();
    const links = await repo.listItemTagLinks();
    const idsByItem = new Map<string, Set<string>>();
    for (const { item_id, tag_id } of links) {
      const ids = idsByItem.get(item_id);
      if (ids) ids.add(tag_id);
      else idsByItem.set(item_id, new Set([tag_id]));
    }
    const itemTags = new Map<string, Tag[]>();
    for (const [itemId, ids] of idsByItem) {
      itemTags.set(itemId, tags.filter((tag) => ids.has(tag.id)));
    }
    set({ tags, itemTags });
  },

  createTags: async (inputs) => {
    await repo.insertTags(inputs.map((input) => ({ ...input, id: generateId() })));
    await get().reloadTags();
    return inputs.flatMap((input) => findTagByName(get().tags, input.name) ?? []);
  },

  updateTag: async (id, input) => {
    await repo.updateTag(id, input);
    await get().reloadTags();
  },

  deleteTag: async (id) => {
    await repo.deleteTag(id);
    await get().reloadTags();
  },

  reorderTags: async (ids) => {
    await repo.reorderTags(ids);
    await get().reloadTags();
  },

  changeItemsTags: async (itemIds, addIds, removeIds) => {
    const before = await repo.changeItemsTags(itemIds, addIds, removeIds);
    await get().reloadTags();
    return async () => {
      await repo.setItemsTags(before);
      await get().reloadTags();
    };
  },

  applyNameChanges: async (changes, newTags) => {
    const count = await repo.applyNameChanges(changes, newTags);
    await get().reloadTags();
    scheduleReminderSync(get);
    return count;
  },

  undoNameChanges: async () => {
    await repo.undoNameChanges();
    await get().reloadTags();
    scheduleReminderSync(get);
  },

  checkTagSetup: async () => {
    const { tags, zonesByLocation } = get();
    if (tags.length > 0) return false;
    if (!Object.values(zonesByLocation).some((zones) => zones.some((z) => z.item_count > 0))) {
      return false;
    }
    if ((await getPreference(repo.TAG_SETUP_SEEN_KEY)) === "yes") return false;
    await setPreference(repo.TAG_SETUP_SEEN_KEY, "yes");
    return true;
  },

  moveItem: async (itemId, newZoneId) => {
    await repo.moveItem(itemId, newZoneId);
    await refreshAllZones(get);
    scheduleReminderSync(get);
  },

  // Stays within one zone, so no zone count changes: nothing to refresh.
  setItemParent: async (itemId, parentId) => {
    await repo.setItemParent(itemId, parentId);
    scheduleReminderSync(get);
  },

  // Every location, not just the active one: the map's "still in the van"
  // ring changes, and search or Objets sortis can move an item of any place.
  setItemOutOfVan: async (itemId, outOfVan) => {
    await repo.setItemOutOfVan(itemId, outOfVan);
    await refreshAllZones(get);
  },

  setItemOutCount: async (itemId, count) => {
    await repo.setItemOutCount(itemId, count);
    await refreshAllZones(get);
  },

  setItemsOutOfVan: async (itemIds, outOfVan) => {
    if (itemIds.length === 0) return;
    await repo.setItemsOutOfVan(itemIds, outOfVan);
    await refreshAllZones(get);
  },

  addWantedItem: async (name, season, notes) => {
    await repo.insertWantedItem(generateId(), name, season, notes);
  },

  updateWantedItem: async (id, name, season, notes) => {
    await repo.updateWantedItem(id, name, season, notes);
  },

  deleteWantedItem: async (id) => {
    const deleted = await repo.deleteWantedItem(id);
    return async () => {
      if (deleted) await repo.restoreWantedItem(deleted);
    };
  },

  fulfillWantedItem: async (wanted, zoneId, outOfVan, quantity) => {
    const itemId = generateId();
    await repo.fulfillWantedItem(wanted.id, itemId, zoneId, outOfVan, quantity);
    await refreshAllZones(get);
    return async () => {
      await repo.undoFulfillWantedItem(itemId, wanted);
      await refreshAllZones(get);
    };
  },

  // Neither of these can change a zone's item_count or geometry — the only
  // things zonesByLocation/zones carry — so unlike the other item mutations
  // there's nothing here for loadZones to refresh. The zone screen updates its
  // own item list directly (see handleToggleChecked/handleResetChecklist).
  setItemChecked: async (itemId, checked) => {
    await repo.setItemChecked(itemId, checked);
  },

  resetChecklist: async (zoneId) => {
    await repo.resetChecklistItems(zoneId);
  },

  setHighlightedZoneId: (zoneId) => {
    if (highlightTimer) {
      clearTimeout(highlightTimer);
      highlightTimer = null;
    }
    set({ highlightedZoneId: zoneId });
    if (zoneId !== null) {
      highlightTimer = setTimeout(() => {
        highlightTimer = null;
        set({ highlightedZoneId: null });
      }, 6000);
    }
  },

  updateZone: async (zoneId, name, color, fillOpacity, checklist, shopUnchecked) => {
    await repo.updateZone(zoneId, name, color, fillOpacity, checklist, shopUnchecked);
    await get().loadZones();
    scheduleReminderSync(get);
  },

  deleteZone: async (zoneId) => {
    await repo.deleteZone(zoneId);
    scheduleReminderSync(get);
    // Structural change: past geometry snapshots no longer match the zone set.
    set({ undoStack: [], redoStack: [] });
    await get().loadZones();
  },

  addZone: async (name, color, geometry, checklist = false) => {
    const locationId = get().activeLocationId;
    if (!locationId) return;
    const id = generateId();
    await repo.insertZone(id, name, color, geometry, locationId, checklist);
    set({ undoStack: [], redoStack: [] });
    await get().loadZones();
  },

  splitZone: async (zoneId) => {
    const zone = get().zones.find((z) => z.id === zoneId);
    if (!zone) return undefined;

    const { x, y, w, h } = zone.geometry;
    const gap = 4;
    let geom1: Zone["geometry"], geom2: Zone["geometry"];
    let suffix1: string, suffix2: string;

    if (w >= h) {
      const halfW = (w - gap) / 2;
      geom1 = { type: "rect", x, y, w: halfW, h };
      geom2 = { type: "rect", x: x + halfW + gap, y, w: halfW, h };
      suffix1 = i18n.t("zone.split_suffix_left");
      suffix2 = i18n.t("zone.split_suffix_right");
    } else {
      const halfH = (h - gap) / 2;
      geom1 = { type: "rect", x, y, w, h: halfH };
      geom2 = { type: "rect", x, y: y + halfH + gap, w, h: halfH };
      suffix1 = i18n.t("zone.split_suffix_top");
      suffix2 = i18n.t("zone.split_suffix_bottom");
    }

    const id1 = generateId();
    const id2 = generateId();

    await repo.splitZoneInDb(zone, id1, id2, geom1, geom2, suffix1, suffix2);
    scheduleReminderSync(get);

    set({ undoStack: [], redoStack: [] });
    await get().loadZones();
    return id1;
  },

  // Toggling edit mode starts (or ends) a fresh editing session, so any
  // pending undo/redo history from before is dropped. Entering also records
  // a snapshot of the current geometry as the "cancel all changes" target.
  toggleEditMode: () =>
    set((s) => {
      const turningOn = !s.editMode;
      // The plan of a borrowed location belongs to its owner.
      if (turningOn && borrowedLoanOf(s.loans, s.activeLocationId)) return {};
      return {
        editMode: turningOn,
        outlineEditMode: false,
        undoStack: [],
        redoStack: [],
        editSessionSnapshot: turningOn ? snapshotGeometry(s.zones) : null,
        outlineUndoStack: [],
        outlineRedoStack: [],
        outlineEditSessionSnapshot: null,
      };
    }),

  // Entering outline-edit records the current outline as the "cancel" target
  // and starts a fresh history; leaving it (the "ok" path) keeps whatever edits
  // were committed and just clears the session state, returning to zone editing.
  toggleOutlineEditMode: () =>
    set((s) => {
      const turningOn = !s.outlineEditMode;
      const active = s.locations.find((l) => l.id === s.activeLocationId);
      return {
        outlineEditMode: turningOn,
        outlineUndoStack: [],
        outlineRedoStack: [],
        outlineEditSessionSnapshot: turningOn && active ? planSnapshot(active) : null,
      };
    }),

  // Enter outline editing directly from the map (long-press on a location),
  // spinning up a zone-edit session around it too so the usual "ok/cancel"
  // controls are present and zones stay safe while the outline is reshaped.
  enterOutlineEditMode: () =>
    set((s) => {
      if (borrowedLoanOf(s.loans, s.activeLocationId)) return {};
      const active = s.locations.find((l) => l.id === s.activeLocationId);
      return {
        editMode: true,
        editSessionSnapshot: snapshotGeometry(s.zones),
        undoStack: [],
        redoStack: [],
        outlineEditMode: true,
        outlineUndoStack: [],
        outlineRedoStack: [],
        outlineEditSessionSnapshot: active ? planSnapshot(active) : null,
      };
    }),

  undoOutline: async () => {
    const { outlineUndoStack, activeLocationId, locations } = get();
    if (outlineUndoStack.length === 0 || !activeLocationId) return;
    const loc = locations.find((l) => l.id === activeLocationId);
    const current = loc ? planSnapshot(loc) : null;
    const target = outlineUndoStack[outlineUndoStack.length - 1];
    await applyPlanSnapshot(activeLocationId, target, current);
    set((s) => ({
      outlineUndoStack: s.outlineUndoStack.slice(0, -1),
      outlineRedoStack: current
        ? [...s.outlineRedoStack, current].slice(-MAX_HISTORY)
        : s.outlineRedoStack,
    }));
    await get().reloadLocations();
  },

  redoOutline: async () => {
    const { outlineRedoStack, activeLocationId, locations } = get();
    if (outlineRedoStack.length === 0 || !activeLocationId) return;
    const loc = locations.find((l) => l.id === activeLocationId);
    const current = loc ? planSnapshot(loc) : null;
    const target = outlineRedoStack[outlineRedoStack.length - 1];
    await applyPlanSnapshot(activeLocationId, target, current);
    set((s) => ({
      outlineRedoStack: s.outlineRedoStack.slice(0, -1),
      outlineUndoStack: current
        ? [...s.outlineUndoStack, current].slice(-MAX_HISTORY)
        : s.outlineUndoStack,
    }));
    await get().reloadLocations();
  },

  // Discards every outline and inscription change made this session, restoring
  // the plan to how it looked when outline-edit was entered, then returns to
  // zone editing (editMode itself, and the zones, are left untouched).
  cancelOutlineEdit: async () => {
    const { outlineEditSessionSnapshot, activeLocationId, locations } = get();
    if (outlineEditSessionSnapshot && activeLocationId) {
      const loc = locations.find((l) => l.id === activeLocationId);
      await applyPlanSnapshot(
        activeLocationId,
        outlineEditSessionSnapshot,
        loc ? planSnapshot(loc) : null
      );
      await get().reloadLocations();
    }
    set({
      outlineEditMode: false,
      outlineUndoStack: [],
      outlineRedoStack: [],
      outlineEditSessionSnapshot: null,
    });
  },

  updateZoneGeometry: async (zoneId, geometry) => {
    const zones = get().zones;
    const prev = zones.find((z) => z.id === zoneId)?.geometry;
    // A drag/resize that ends exactly where it started (or snapped back) is a
    // no-op — don't record an empty step the user would have to undo twice.
    const unchanged =
      prev &&
      prev.x === geometry.x &&
      prev.y === geometry.y &&
      prev.w === geometry.w &&
      prev.h === geometry.h;
    if (unchanged) return;
    // Record where things stood *before* this move/resize, so it can be undone.
    const before = snapshotGeometry(zones);
    await repo.updateZoneGeometry(zoneId, geometry);
    set((s) => ({
      undoStack: [...s.undoStack, before].slice(-MAX_HISTORY),
      redoStack: [],
    }));
    await get().loadZones();
  },

  undo: async () => {
    const { undoStack, zones } = get();
    if (undoStack.length === 0) return;
    const target = undoStack[undoStack.length - 1];
    const current = snapshotGeometry(zones);
    await applyGeometrySnapshot(target, zones);
    set((s) => ({
      undoStack: s.undoStack.slice(0, -1),
      redoStack: [...s.redoStack, current].slice(-MAX_HISTORY),
    }));
    await get().loadZones();
  },

  redo: async () => {
    const { redoStack, zones } = get();
    if (redoStack.length === 0) return;
    const target = redoStack[redoStack.length - 1];
    const current = snapshotGeometry(zones);
    await applyGeometrySnapshot(target, zones);
    set((s) => ({
      redoStack: s.redoStack.slice(0, -1),
      undoStack: [...s.undoStack, current].slice(-MAX_HISTORY),
    }));
    await get().loadZones();
  },

  // Discards every move/resize made this editing session, restoring zones to
  // how they sat when edit mode was entered, then leaves edit mode.
  cancelEditChanges: async () => {
    const { editSessionSnapshot, zones } = get();
    if (editSessionSnapshot) {
      await applyGeometrySnapshot(editSessionSnapshot, zones);
    }
    set({
      editMode: false,
      outlineEditMode: false,
      undoStack: [],
      redoStack: [],
      editSessionSnapshot: null,
      outlineUndoStack: [],
      outlineRedoStack: [],
      outlineEditSessionSnapshot: null,
    });
    await get().loadZones();
  },

  // Asks to leave the current edit session — from the header's ✕ or from the
  // Android back button. Which session that is depends on the sub-mode: in
  // outline-edit only the outline is at stake, otherwise it's the whole
  // editing session.
  requestDiscard: async () => {
    const { editMode, outlineEditMode, undoStack, outlineUndoStack } = get();
    if (!editMode) return;
    // The undo stacks are empty exactly while the current state still matches
    // the one the session started from — nothing to discard, nothing to ask,
    // so leaving is immediate.
    const hasChanges = (outlineEditMode ? outlineUndoStack : undoStack).length > 0;
    if (!hasChanges) {
      if (outlineEditMode) await get().cancelOutlineEdit();
      else await get().cancelEditChanges();
      return;
    }
    const answer = await ask({
      title: i18n.t(outlineEditMode ? "nav.discard_outline_title" : "nav.discard_edit_title"),
      message: i18n.t(outlineEditMode ? "nav.discard_outline_body" : "nav.discard_edit_body"),
      buttons: [
        { key: "save", label: i18n.t("nav.discard_save"), tone: "primary" },
        { key: "discard", label: i18n.t("sheet.unsaved_discard"), tone: "plainDanger" },
        { key: "stay", label: i18n.t("sheet.unsaved_stay"), tone: "plain" },
      ],
      cancelKey: "stay",
    });
    // Every change is already stored, so keeping them is just leaving.
    if (answer === "save") {
      if (outlineEditMode) get().toggleOutlineEditMode();
      else get().toggleEditMode();
    } else if (answer === "discard") {
      if (outlineEditMode) await get().cancelOutlineEdit();
      else await get().cancelEditChanges();
    }
  },
}));
