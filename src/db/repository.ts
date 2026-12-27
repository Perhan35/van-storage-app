import {
  withDb,
  Zone,
  Item,
  ItemInput,
  ZoneWithCount,
  Season,
  KitSeason,
  Location,
  LocationLabels,
  Tag,
  WantedItem,
} from "./database";
import { DEFAULT_LOCATION_ICON, LayoutTemplate, Outline } from "./templates";
import i18n from "../i18n";
import { DEFAULT_ZONE_COLOR, sanitizeHex } from "../utils/color";
import { normalizeBarcode } from "../utils/barcode";
import { normalizeForSearch, matchesSearch } from "../utils/search";
import { toSqliteTimestamp } from "../utils/date";
import { canAddInto, canNestInto } from "../utils/itemTree";
import { sanitizeReminderDays } from "../utils/reminder";
import { sanitizeMinQuantity, sanitizeOutCount, sanitizeQuantity } from "../utils/shopping";
import {
  allTagsOf,
  DEFAULT_TAG_COLOR,
  DEFAULT_TAG_ICON,
  ItemTags,
  matchesTagFilter,
  TagFilter,
  TagInput,
  tagKey,
} from "../utils/tags";
import type { SQLiteDatabase } from "expo-sqlite";

export const DEFAULT_FILL_OPACITY = 0.4;

// The locations borrowed from another phone: in the lists and the search like
// any other, but left out of backups and of the season kit, which are about
// the user's own things.
const BORROWED = "SELECT location_id FROM loans WHERE role = 'borrowed'";
const NOT_BORROWED_LOCATION = `id NOT IN (${BORROWED})`;
const NOT_BORROWED_ZONE = `(location_id IS NULL OR location_id NOT IN (${BORROWED}))`;
const NOT_BORROWED_ITEM = `zone_id NOT IN (SELECT id FROM zones WHERE location_id IN (${BORROWED}))`;

// Starts the id of every borrowed location. The rest is the id of its loan.
export const BORROWED_LOCATION_PREFIX = "loan-";

// Set once the app has offered to create the first tags (see checkTagSetup).
export const TAG_SETUP_SEEN_KEY = "tagSetupSeen";
// Reminders put off until the next day (see utils/reminder).
export const REMINDER_SNOOZES_KEY = "reminderSnoozes";

// Whether backups are protected by a password (see utils/backupProtection.ts).
export const PRODUCT_LOOKUP_KEY = "productLookup";

export const BACKUP_PROTECTED_KEY = "backupProtected";

export function isValidOutline(o: unknown): o is Outline {
  if (typeof o !== "object" || o === null) return false;
  const { w, h, points } = o as Record<string, unknown>;
  if (typeof w !== "number" || !Number.isFinite(w)) return false;
  if (typeof h !== "number" || !Number.isFinite(h)) return false;
  if (!Array.isArray(points) || points.length < 3) return false;
  return points.every(
    (p) =>
      typeof p === "object" &&
      p !== null &&
      typeof (p as Record<string, unknown>).x === "number" &&
      typeof (p as Record<string, unknown>).y === "number"
  );
}

export function sanitizeFillOpacity(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1
    ? v
    : DEFAULT_FILL_OPACITY;
}

export function isValidGeometry(g: unknown): g is Zone["geometry"] {
  if (typeof g !== "object" || g === null) return false;
  const { type, x, y, w, h } = g as Record<string, unknown>;
  return (
    type === "rect" &&
    typeof x === "number" &&
    Number.isFinite(x) &&
    typeof y === "number" &&
    Number.isFinite(y) &&
    typeof w === "number" &&
    Number.isFinite(w) &&
    typeof h === "number" &&
    Number.isFinite(h)
  );
}

export function listZonesWithCounts(locationId: string): Promise<ZoneWithCount[]> {
  return queryZonesWithCounts("", "WHERE z.location_id = ?", [locationId]);
}

// Zones across every location, with each zone's location icon, used by the
// game screen's question pool so quiz subjects aren't limited to whichever
// location is currently active.
export function listAllZonesWithCounts(): Promise<(ZoneWithCount & { location_icon: string })[]> {
  return queryZonesWithCounts(
    ", l.icon as location_icon",
    "JOIN locations l ON z.location_id = l.id",
    []
  );
}

// utils/outOfVan's outCountOf, in SQL: how many pieces of item i are out.
const OUT_PIECES_SQL = `CASE
  WHEN i.out_of_van = 0 THEN 0
  WHEN i.out_count IS NULL THEN MAX(1, i.quantity)
  ELSE MIN(MAX(1, i.quantity), MAX(1, i.out_count))
END`;

function queryZonesWithCounts<T extends ZoneWithCount = ZoneWithCount>(
  extraSelect: string,
  joinAndWhere: string,
  params: string[]
): Promise<T[]> {
  return withDb(async (db) => {
    // A correlated scalar subquery instead of a LEFT JOIN against a
    // "GROUP BY zone_id over every item in the database" derived table: the
    // old form aggregated the whole items table even when joinAndWhere
    // restricts z to one location. This scopes the count to each selected
    // zone and rides idx_items_zone.
    const rows = await db.getAllAsync<T & { geometry: string }>(
      `SELECT z.*,
         (SELECT COUNT(*) FROM items i WHERE i.zone_id = z.id) as item_count,
         (SELECT COALESCE(SUM(MAX(1, i.quantity)), 0) FROM items i WHERE i.zone_id = z.id) as piece_count,
         (SELECT COALESCE(SUM(${OUT_PIECES_SQL}), 0) FROM items i WHERE i.zone_id = z.id) as out_piece_count${extraSelect}
       FROM zones z
       ${joinAndWhere}
       ORDER BY z.sort_order`,
      params
    );
    return rows.flatMap((r) => {
      let geometry: unknown;
      try {
        geometry = JSON.parse(r.geometry as string);
      } catch {
        console.warn(`Skipping zone ${r.id}: invalid geometry JSON`);
        return [];
      }
      if (!isValidGeometry(geometry)) {
        console.warn(`Skipping zone ${r.id}: invalid geometry shape`);
        return [];
      }
      // An empty or malformed color (seen in real backups: "") would leave
      // edit handles, borders and chips invisible wherever the raw value is
      // used, so it is normalised once here for every consumer.
      const color = sanitizeHex((r as { color?: string }).color, DEFAULT_ZONE_COLOR);
      return [{ ...r, geometry, color }];
    });
  });
}

export function listItemsForZone(zoneId: string): Promise<Item[]> {
  return withDb((db) =>
    db.getAllAsync<Item>(
      "SELECT * FROM items WHERE zone_id = ? ORDER BY checked ASC, name COLLATE NOCASE",
      [zoneId]
    )
  );
}

// The given items plus everything stored inside them, at any depth. UNION
// (not UNION ALL) drops repeats, so even a corrupt parent_id cycle ends. The
// seeds go through one IN (...) rather than one SELECT per id, which would hit
// SQLite's 500-term limit on compound selects for a big "Tout charger".
function subtreeCte(seedCount: number): string {
  const placeholders = Array.from({ length: seedCount }, () => "?").join(", ");
  return `WITH RECURSIVE subtree(id) AS (
    SELECT id FROM items WHERE id IN (${placeholders})
    UNION SELECT i.id FROM items i JOIN subtree s ON i.parent_id = s.id
  )`;
}

// Checklist rule, walking up from `parentId`: an item whose contents are all
// checked is checked, one with anything unchecked inside is not. An item left
// with nothing inside keeps its own state. Takes the `db` it is handed — never
// call withDb from here (see the INVARIANT on withDb).
export async function syncAncestorsChecked(db: SQLiteDatabase, parentId: string | null): Promise<void> {
  const seen = new Set<string>();
  let currentId = parentId;
  while (currentId && !seen.has(currentId)) {
    seen.add(currentId);
    const stats = await db.getFirstAsync<{ total: number; done: number }>(
      "SELECT COUNT(*) as total, COALESCE(SUM(checked), 0) as done FROM items WHERE parent_id = ?",
      [currentId]
    );
    const parent = await db.getFirstAsync<{ checked: number; parent_id: string | null }>(
      "SELECT checked, parent_id FROM items WHERE id = ?",
      [currentId]
    );
    if (!parent) return;
    if (stats && stats.total > 0) {
      const checked = stats.done === stats.total ? 1 : 0;
      if (checked !== parent.checked) {
        await db.runAsync(
          "UPDATE items SET checked = ?, updated_at = datetime('now') WHERE id = ?",
          [checked, currentId]
        );
      }
    }
    currentId = parent.parent_id;
  }
}

export function insertItem(
  id: string,
  zoneId: string,
  input: ItemInput,
  parentId: string | null = null
): Promise<void> {
  return withDb(async (db) => {
    await db.withTransactionAsync(async () => {
      // An item always lives in the same zone as the one it's stored in.
      let targetZoneId = zoneId;
      let targetParentId: string | null = null;
      // Added inside a Trousse that is out of the van: it is out too.
      let outOfVan = 0;
      if (parentId) {
        const zoneItems = await db.getAllAsync<Item>(
          "SELECT * FROM items WHERE zone_id = (SELECT zone_id FROM items WHERE id = ?)",
          [parentId]
        );
        const parent = zoneItems.find((i) => i.id === parentId);
        if (parent && canAddInto(parentId, zoneItems)) {
          targetZoneId = parent.zone_id;
          targetParentId = parentId;
          outOfVan = parent.out_of_van ? 1 : 0;
        }
      }
      await db.runAsync(
        "INSERT INTO items (id, name, zone_id, notes, season, expiration_date, reminder_days, quantity, min_quantity, barcode, parent_id, out_of_van) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
          id,
          input.name,
          targetZoneId,
          input.notes,
          input.season,
          input.expirationDate,
          input.reminderDays,
          input.quantity,
          input.minQuantity,
          input.barcode,
          targetParentId,
          outOfVan,
        ]
      );
      await linkTags(db, id, input.tagIds);
      // A new, unchecked thing inside a checked Trousse unchecks it.
      await syncAncestorsChecked(db, targetParentId);
    });
  });
}

// "all" deletes the item and everything inside it; "keep" deletes only the
// item and moves its contents up one level (into the item's own parent, or
// straight into the zone).
export type DeleteItemMode = "all" | "keep";

// The row, whole, and the links that went with it.
export type DeletedItem = { item: Item; tagIds: string[] };

// Resolves to what restoreItem needs to put the item back. That covers the
// item alone, not what was inside it.
export function deleteItem(
  itemId: string,
  mode: DeleteItemMode = "all"
): Promise<DeletedItem | null> {
  return withDb(async (db) => {
    let deleted: DeletedItem | null = null;
    await db.withTransactionAsync(async () => {
      const item = await db.getFirstAsync<Item>("SELECT * FROM items WHERE id = ?", [itemId]);
      if (!item) return;
      deleted = { item, tagIds: await tagIdsOf(db, itemId) };
      if (mode === "keep") {
        await db.runAsync(
          "UPDATE items SET parent_id = ?, updated_at = datetime('now') WHERE parent_id = ?",
          [item.parent_id, itemId]
        );
        await db.runAsync("DELETE FROM items WHERE id = ?", [itemId]);
      } else {
        await db.runAsync(
          `${subtreeCte(1)} DELETE FROM items WHERE id IN (SELECT id FROM subtree)`,
          [itemId]
        );
      }
      await syncAncestorsChecked(db, item.parent_id);
    });
    return deleted;
  });
}

// Puts a row back exactly as it was read, whatever columns it has.
async function insertRow(
  db: SQLiteDatabase,
  table: "items" | "wanted_items",
  row: object
): Promise<void> {
  const columns = Object.keys(row);
  await db.runAsync(
    `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
    Object.values(row)
  );
}

// Takes a deletion back. The item returns to the one it was stored in if that
// one is still there, else straight to its zone.
export function restoreItem({ item, tagIds }: DeletedItem): Promise<void> {
  return withDb(async (db) => {
    await db.withTransactionAsync(async () => {
      const parent = item.parent_id
        ? await db.getFirstAsync<{ zone_id: string }>("SELECT zone_id FROM items WHERE id = ?", [
            item.parent_id,
          ])
        : null;
      await insertRow(db, "items", {
        ...item,
        parent_id: parent ? item.parent_id : null,
        zone_id: parent?.zone_id ?? item.zone_id,
      });
      await linkTags(db, item.id, tagIds);
      await syncAncestorsChecked(db, parent ? item.parent_id : null);
    });
  });
}

export function updateItem(itemId: string, input: ItemInput): Promise<void> {
  return withDb(async (db) => {
    await db.withTransactionAsync(async () => {
      await db.runAsync(
        "UPDATE items SET name = ?, notes = ?, season = ?, expiration_date = ?, reminder_days = ?, quantity = ?, min_quantity = ?, barcode = ?, updated_at = datetime('now') WHERE id = ?",
        [
          input.name,
          input.notes,
          input.season,
          input.expirationDate,
          input.reminderDays,
          input.quantity,
          input.minQuantity,
          input.barcode,
          itemId,
        ]
      );
      await db.runAsync("DELETE FROM item_tags WHERE item_id = ?", [itemId]);
      await linkTags(db, itemId, input.tagIds);
    });
  });
}

export function setItemQuantity(itemId: string, quantity: number): Promise<void> {
  return withDb(async (db) => {
    await db.runAsync(
      "UPDATE items SET quantity = ?, updated_at = datetime('now') WHERE id = ?",
      [quantity, itemId]
    );
  });
}

// Gives the barcode of a product to an item already there.
export function setItemBarcode(itemId: string, barcode: string): Promise<void> {
  return withDb(async (db) => {
    await db.runAsync(
      "UPDATE items SET barcode = ?, updated_at = datetime('now') WHERE id = ?",
      [barcode, itemId]
    );
  });
}

export function setItemToBuy(itemId: string, toBuy: boolean): Promise<void> {
  return withDb(async (db) => {
    await db.runAsync(
      "UPDATE items SET to_buy = ?, updated_at = datetime('now') WHERE id = ?",
      [toBuy ? 1 : 0, itemId]
    );
  });
}

// Moves the item, and everything inside it, to another zone. It leaves the
// item it was stored in (that one stays behind in the old zone).
export function moveItem(itemId: string, newZoneId: string): Promise<void> {
  return withDb(async (db) => {
    await db.withTransactionAsync(async () => {
      const item = await db.getFirstAsync<{ parent_id: string | null }>(
        "SELECT parent_id FROM items WHERE id = ?",
        [itemId]
      );
      if (!item) return;
      await db.runAsync(
        `${subtreeCte(1)} UPDATE items SET zone_id = ?, updated_at = datetime('now') WHERE id IN (SELECT id FROM subtree)`,
        [itemId, newZoneId]
      );
      await db.runAsync("UPDATE items SET parent_id = NULL WHERE id = ?", [itemId]);
      await syncAncestorsChecked(db, item.parent_id);
    });
  });
}

// Stores the item (with everything inside it) inside `parentId`, or straight
// in its zone when null. Refused silently when it would go deeper than
// MAX_ITEM_DEPTH or into itself — the pickers never offer such a target.
export function setItemParent(itemId: string, parentId: string | null): Promise<void> {
  return withDb(async (db) => {
    await db.withTransactionAsync(async () => {
      const zoneItems = await db.getAllAsync<Item>(
        "SELECT * FROM items WHERE zone_id = (SELECT zone_id FROM items WHERE id = ?)",
        [itemId]
      );
      const item = zoneItems.find((i) => i.id === itemId);
      if (!item || item.parent_id === parentId) return;
      if (parentId && !canNestInto(itemId, parentId, zoneItems)) return;
      await db.runAsync(
        "UPDATE items SET parent_id = ?, updated_at = datetime('now') WHERE id = ?",
        [parentId, itemId]
      );
      await syncAncestorsChecked(db, item.parent_id);
      await syncAncestorsChecked(db, parentId);
    });
  });
}

// What an item is stored in, for showing "Zone › Sac › Trousse". Two levels
// up is all there can be (MAX_ITEM_DEPTH is 3), so two joins cover it.
export type ItemParentNames = {
  parent_name: string | null;
  grandparent_name: string | null;
  grandparent_id: string | null;
};

const PARENT_NAMES_SELECT =
  "p.name as parent_name, gp.name as grandparent_name, p.parent_id as grandparent_id";
const PARENT_NAMES_JOIN = `
  LEFT JOIN items p ON i.parent_id = p.id
  LEFT JOIN items gp ON p.parent_id = gp.id
`;

// Outermost first: ["Sac", "Trousse"] for the Brosse à dent.
export function parentPath(item: ItemParentNames): string[] {
  return [item.grandparent_name, item.parent_name].filter((n): n is string => !!n);
}

export type SearchResultItem = Item &
  ItemParentNames & {
    zone_name: string;
    zone_checklist: number;
    location_id: string;
    location_name: string;
    location_icon: string;
    // 1 when something is stored inside it.
    has_contents: number;
  };

const SEARCH_ITEM_QUERY = `
  SELECT i.*, z.name as zone_name, z.checklist as zone_checklist, l.id as location_id, l.name as location_name, l.icon as location_icon, ${PARENT_NAMES_SELECT},
    EXISTS (SELECT 1 FROM items c WHERE c.parent_id = i.id) as has_contents
  FROM items i
  JOIN zones z ON i.zone_id = z.id
  JOIN locations l ON z.location_id = l.id
  ${PARENT_NAMES_JOIN}
`;

// Matching happens in JS (see normalizeForSearch) rather than with SQL LIKE,
// whose case folding is ASCII-only: "Éponge" would miss "Eponge". An inventory
// is a few hundred rows, so loading the candidates and filtering is cheap.
//
// An item is also found by the name of its tags. An empty query keeps
// everything the tag filter lets through. locationId null = every location.
export function searchItems(
  query: string,
  locationId: string | null,
  itemTags: ItemTags,
  tagFilter: TagFilter
): Promise<SearchResultItem[]> {
  return withDb(async (db) => {
    const rows = await db.getAllAsync<SearchResultItem>(
      `${SEARCH_ITEM_QUERY} ${locationId ? "WHERE l.id = ?" : ""}`,
      locationId ? [locationId] : []
    );
    const q = normalizeForSearch(query);
    return rows
      .filter((r) => {
        const tags = allTagsOf(r, itemTags);
        return (
          matchesTagFilter(tags, tagFilter) &&
          matchesSearch(q, r.name, r.notes, ...tags.map((tag) => tag.name))
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  });
}

// Every item with this barcode, those of `locationId` first.
export function findItemsByBarcode(
  barcode: string,
  locationId: string | null
): Promise<SearchResultItem[]> {
  return withDb((db) =>
    db.getAllAsync<SearchResultItem>(
      `${SEARCH_ITEM_QUERY} WHERE i.barcode = ?
       ORDER BY l.id = ? DESC, l.sort_order, z.sort_order, i.name COLLATE NOCASE`,
      [barcode, locationId ?? ""]
    )
  );
}

// Taking the Trousse out of the van takes everything inside it too (and
// putting it back brings it all back).
export function setItemOutOfVan(itemId: string, outOfVan: boolean): Promise<void> {
  return setItemsOutOfVan([itemId], outOfVan);
}

export function setItemsOutOfVan(itemIds: string[], outOfVan: boolean): Promise<void> {
  if (itemIds.length === 0) return Promise.resolve();
  return withDb(async (db) => {
    await db.runAsync(
      `${subtreeCte(itemIds.length)} UPDATE items SET out_of_van = ?, out_count = NULL, updated_at = datetime('now') WHERE id IN (SELECT id FROM subtree)`,
      [...itemIds, outOfVan ? 1 : 0]
    );
  });
}

// Leaves `count` of it out of the van (2 of 5 gourdes). None or all of it
// works like setItemOutOfVan, what's inside included; anything in between
// changes the item alone (see outOfVanMove: only items with nothing inside
// are ever split).
export function setItemOutCount(itemId: string, count: number): Promise<void> {
  return withDb(async (db) => {
    const item = await db.getFirstAsync<{ quantity: number }>(
      "SELECT quantity FROM items WHERE id = ?",
      [itemId]
    );
    if (!item) return;
    if (count <= 0 || count >= item.quantity) {
      await db.runAsync(
        `${subtreeCte(1)} UPDATE items SET out_of_van = ?, out_count = NULL, updated_at = datetime('now') WHERE id IN (SELECT id FROM subtree)`,
        [itemId, count > 0 ? 1 : 0]
      );
      return;
    }
    await db.runAsync(
      "UPDATE items SET out_of_van = 1, out_count = ?, updated_at = datetime('now') WHERE id = ?",
      [Math.floor(count), itemId]
    );
  });
}

// Checks (or unchecks) the item and everything inside it, then updates the
// items it is stored in (see syncAncestorsChecked).
export function setItemChecked(itemId: string, checked: boolean): Promise<void> {
  return withDb(async (db) => {
    await db.withTransactionAsync(async () => {
      const item = await db.getFirstAsync<{ parent_id: string | null }>(
        "SELECT parent_id FROM items WHERE id = ?",
        [itemId]
      );
      if (!item) return;
      await db.runAsync(
        `${subtreeCte(1)} UPDATE items SET checked = ?, updated_at = datetime('now') WHERE id IN (SELECT id FROM subtree)`,
        [itemId, checked ? 1 : 0]
      );
      await syncAncestorsChecked(db, item.parent_id);
    });
  });
}

// `date` is "YYYY-MM-DD", null to leave the item without one.
export function setItemExpiration(itemId: string, date: string | null): Promise<void> {
  return withDb(async (db) => {
    await db.runAsync(
      "UPDATE items SET expiration_date = ?, updated_at = datetime('now') WHERE id = ?",
      [date, itemId]
    );
  });
}

export function resetChecklistItems(zoneId: string): Promise<void> {
  return withDb(async (db) => {
    await db.runAsync(
      "UPDATE items SET checked = 0, updated_at = datetime('now') WHERE zone_id = ? AND checked = 1",
      [zoneId]
    );
  });
}

export type OutOfVanItem = Item &
  ItemParentNames & {
    zone_name: string;
    zone_color: string;
    location_id: string;
    location_name: string;
    location_icon: string;
    // 1 when something is stored inside it, out or not.
    has_contents: number;
  };

const OUT_OF_VAN_ITEM_QUERY = `
  SELECT i.*, z.name as zone_name, z.color as zone_color, l.id as location_id, l.name as location_name, l.icon as location_icon, ${PARENT_NAMES_SELECT},
    EXISTS (SELECT 1 FROM items c WHERE c.parent_id = i.id) as has_contents
  FROM items i
  JOIN zones z ON i.zone_id = z.id
  JOIN locations l ON z.location_id = l.id
  ${PARENT_NAMES_JOIN}
`;

export function getOutOfVanItems(locationId: string): Promise<OutOfVanItem[]> {
  return withDb((db) =>
    db.getAllAsync<OutOfVanItem>(
      `${OUT_OF_VAN_ITEM_QUERY} WHERE i.out_of_van = 1 AND l.id = ? ORDER BY i.name COLLATE NOCASE`,
      [locationId]
    )
  );
}

export function getAllOutOfVanItems(): Promise<OutOfVanItem[]> {
  return withDb((db) =>
    db.getAllAsync<OutOfVanItem>(
      `${OUT_OF_VAN_ITEM_QUERY} WHERE i.out_of_van = 1 ORDER BY i.name COLLATE NOCASE`
    )
  );
}

export function sanitizeSeason(v: unknown): Season {
  return v === "summer" || v === "winter" ? v : "none";
}

export type SeasonalItem = Item & {
  zone_name: string;
  location_name: string;
  location_icon: string;
};

export function listSeasonalItems(): Promise<SeasonalItem[]> {
  return withDb((db) =>
    db.getAllAsync<SeasonalItem>(
      `SELECT i.*, z.name as zone_name, l.name as location_name, l.icon as location_icon
       FROM items i
       JOIN zones z ON i.zone_id = z.id
       JOIN locations l ON z.location_id = l.id
       WHERE i.season != 'none' AND l.${NOT_BORROWED_LOCATION}
       ORDER BY i.name COLLATE NOCASE`
    )
  );
}

export function sanitizeKitSeason(v: unknown): KitSeason {
  return v === "summer" ? "summer" : "winter";
}

// Every item (any season) with where it lives, plus every wanted item — the
// whole picture the kit screen derives its groups from, in one queue slot.
export type KitItem = SeasonalItem & { location_id: string };
export type KitData = { items: KitItem[]; wanted: WantedItem[] };

export function getKitData(): Promise<KitData> {
  return withDb(async (db) => {
    const items = await db.getAllAsync<KitItem>(
      `SELECT i.*, z.name as zone_name, l.id as location_id, l.name as location_name, l.icon as location_icon
       FROM items i
       JOIN zones z ON i.zone_id = z.id
       JOIN locations l ON z.location_id = l.id
       WHERE l.${NOT_BORROWED_LOCATION}
       ORDER BY i.name COLLATE NOCASE`
    );
    const wanted = await db.getAllAsync<WantedItem>(
      "SELECT id, name, season, notes, created_at FROM wanted_items ORDER BY name COLLATE NOCASE"
    );
    return { items, wanted };
  });
}

export function insertWantedItem(
  id: string,
  name: string,
  season: KitSeason,
  notes: string
): Promise<void> {
  return withDb(async (db) => {
    await db.runAsync(
      "INSERT INTO wanted_items (id, name, season, notes) VALUES (?, ?, ?, ?)",
      [id, name, season, notes]
    );
  });
}

export function updateWantedItem(
  id: string,
  name: string,
  season: KitSeason,
  notes: string
): Promise<void> {
  return withDb(async (db) => {
    await db.runAsync(
      "UPDATE wanted_items SET name = ?, season = ?, notes = ?, updated_at = datetime('now') WHERE id = ?",
      [name, season, notes, id]
    );
  });
}

// Resolves to the deleted row, for restoreWantedItem.
export function deleteWantedItem(id: string): Promise<WantedItem | null> {
  return withDb(async (db) => {
    const row = await db.getFirstAsync<WantedItem>("SELECT * FROM wanted_items WHERE id = ?", [id]);
    await db.runAsync("DELETE FROM wanted_items WHERE id = ?", [id]);
    return row;
  });
}

export function restoreWantedItem(row: WantedItem): Promise<void> {
  return withDb((db) => insertRow(db, "wanted_items", row));
}

// An item that has to be bought, with what the shopping list needs to say why
// (see shopReason in utils/shopping) and where it lives.
export type ShoppingItem = Item & {
  zone_name: string;
  zone_checklist: number;
  zone_shop_unchecked: number;
  has_contents: number;
  grandparent_id: string | null;
  location_id: string;
  location_name: string;
};
export type ShoppingData = { items: ShoppingItem[]; wanted: WantedItem[] };

const HAS_CONTENTS = "EXISTS (SELECT 1 FROM items c WHERE c.parent_id = i.id)";

// The SQL side of shopReason: keep the two in step. A group (Trousse) gets its
// checked state from its contents, so only what's inside it counts as missing.
const SHOPPING_FROM = `
  FROM items i
  JOIN zones z ON i.zone_id = z.id
  JOIN locations l ON z.location_id = l.id
  LEFT JOIN items p ON i.parent_id = p.id
  WHERE (
    i.to_buy = 1
    OR (i.min_quantity IS NOT NULL AND i.quantity <= i.min_quantity)
    OR (z.checklist = 1 AND z.shop_unchecked = 1 AND i.checked = 0 AND NOT ${HAS_CONTENTS})
  )
`;

// locationId null = every location. Wanted items have no location: always all.
export function getShoppingData(locationId: string | null): Promise<ShoppingData> {
  return withDb(async (db) => {
    const items = await db.getAllAsync<ShoppingItem>(
      `SELECT i.*, z.name as zone_name, z.checklist as zone_checklist, z.shop_unchecked as zone_shop_unchecked,
         ${HAS_CONTENTS} as has_contents, p.parent_id as grandparent_id, l.id as location_id, l.name as location_name
       ${SHOPPING_FROM} ${locationId ? "AND l.id = ?" : ""}
       ORDER BY l.sort_order, i.name COLLATE NOCASE`,
      locationId ? [locationId] : []
    );
    const wanted = await db.getAllAsync<WantedItem>(
      "SELECT id, name, season, notes, created_at FROM wanted_items ORDER BY name COLLATE NOCASE"
    );
    return { items, wanted };
  });
}

export function countShopping(locationId: string | null): Promise<number> {
  return withDb(async (db) => {
    const row = await db.getFirstAsync<{ c: number }>(
      `SELECT (SELECT COUNT(*) ${SHOPPING_FROM} ${locationId ? "AND l.id = ?" : ""})
         + (SELECT COUNT(*) FROM wanted_items) as c`,
      locationId ? [locationId] : []
    );
    return row?.c ?? 0;
  });
}

// What a purchase changed on the item, so it can be undone.
export type PurchaseUndo = Pick<Item, "id" | "quantity" | "to_buy" | "checked">;

// Adds what was bought to what was left (keepOld), or replaces it, and takes
// the item off the list. `check`: it was there because it wasn't checked.
export function purchaseItem(
  itemId: string,
  bought: number,
  keepOld: boolean,
  check: boolean
): Promise<PurchaseUndo> {
  return withDb(async (db) => {
    let before: (PurchaseUndo & { parent_id: string | null }) | null = null;
    await db.withTransactionAsync(async () => {
      before = await db.getFirstAsync<PurchaseUndo & { parent_id: string | null }>(
        "SELECT id, quantity, to_buy, checked, parent_id FROM items WHERE id = ?",
        [itemId]
      );
      if (!before) throw new Error("Item not found");
      await db.runAsync(
        "UPDATE items SET quantity = ?, to_buy = 0, checked = ?, updated_at = datetime('now') WHERE id = ?",
        [sanitizeQuantity((keepOld ? before.quantity : 0) + bought), check ? 1 : before.checked, itemId]
      );
      if (check) await syncAncestorsChecked(db, before.parent_id);
    });
    return before!;
  });
}

export function undoPurchaseItem(undo: PurchaseUndo): Promise<void> {
  return withDb(async (db) => {
    await db.withTransactionAsync(async () => {
      await db.runAsync(
        "UPDATE items SET quantity = ?, to_buy = ?, checked = ?, updated_at = datetime('now') WHERE id = ?",
        [undo.quantity, undo.to_buy, undo.checked, undo.id]
      );
      const item = await db.getFirstAsync<{ parent_id: string | null }>(
        "SELECT parent_id FROM items WHERE id = ?",
        [undo.id]
      );
      await syncAncestorsChecked(db, item?.parent_id ?? null);
    });
  });
}

// "Je l'ai": the wanted row becomes a real item in the chosen zone, keeping
// its name, season and notes. One transaction, so a failure never leaves the
// thing both wanted and owned (or neither). It lands checked in a zone that
// sends its unchecked items to the shopping list: it was just bought.
export function fulfillWantedItem(
  wantedId: string,
  newItemId: string,
  zoneId: string,
  outOfVan: boolean,
  quantity: number
): Promise<void> {
  return withDb(async (db) => {
    await db.withTransactionAsync(async () => {
      const wanted = await db.getFirstAsync<WantedItem>(
        "SELECT id, name, season, notes, created_at FROM wanted_items WHERE id = ?",
        [wantedId]
      );
      if (!wanted) throw new Error("Wanted item not found");
      await db.runAsync(
        `INSERT INTO items (id, name, zone_id, notes, season, out_of_van, quantity, checked)
         VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE((SELECT checklist = 1 AND shop_unchecked = 1 FROM zones WHERE id = ?), 0))`,
        [newItemId, wanted.name, zoneId, wanted.notes, wanted.season, outOfVan ? 1 : 0, quantity, zoneId]
      );
      await db.runAsync("DELETE FROM wanted_items WHERE id = ?", [wantedId]);
    });
  });
}

// Takes a "Je l'ai" back: the item goes, the wanted row returns as it was.
export function undoFulfillWantedItem(itemId: string, wanted: WantedItem): Promise<void> {
  return withDb(async (db) => {
    await db.withTransactionAsync(async () => {
      await db.runAsync("DELETE FROM items WHERE id = ?", [itemId]);
      await db.runAsync(
        "INSERT INTO wanted_items (id, name, season, notes, created_at) VALUES (?, ?, ?, ?, ?)",
        [wanted.id, wanted.name, wanted.season, wanted.notes, wanted.created_at]
      );
    });
  });
}

// Wanted items aren't tied to a location, so search shows them from any
// screen. Same accent-insensitive JS matching as searchItems.
export function searchWantedItems(query: string): Promise<WantedItem[]> {
  return withDb(async (db) => {
    const rows = await db.getAllAsync<WantedItem>(
      "SELECT id, name, season, notes, created_at FROM wanted_items"
    );
    const q = normalizeForSearch(query);
    return rows
      .filter((r) => matchesSearch(q, r.name, r.notes))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  });
}

export type ItemWithExpiration = Item & {
  zone_name: string;
  location_id: string;
  location_name: string;
  location_icon: string;
};

export function listItemsWithExpiration(): Promise<ItemWithExpiration[]> {
  return withDb((db) =>
    db.getAllAsync<ItemWithExpiration>(
      `SELECT i.*, z.name as zone_name, l.id as location_id, l.name as location_name, l.icon as location_icon
       FROM items i
       JOIN zones z ON i.zone_id = z.id
       JOIN locations l ON z.location_id = l.id
       WHERE i.expiration_date IS NOT NULL
       ORDER BY l.sort_order, i.expiration_date ASC`
    )
  );
}

// Where an item is right now; null once it is gone.
export function getItemPlace(
  itemId: string
): Promise<{ zone_id: string; location_id: string; expiration_date: string | null } | null> {
  return withDb((db) =>
    db.getFirstAsync<{ zone_id: string; location_id: string; expiration_date: string | null }>(
      `SELECT i.zone_id, z.location_id, i.expiration_date
       FROM items i
       JOIN zones z ON i.zone_id = z.id
       WHERE i.id = ?`,
      [itemId]
    )
  );
}

export function listAllItems(): Promise<ItemWithExpiration[]> {
  return withDb((db) =>
    db.getAllAsync<ItemWithExpiration>(
      `SELECT i.*, z.name as zone_name, z.location_id as location_id, l.name as location_name,
              l.icon as location_icon
       FROM items i
       JOIN zones z ON i.zone_id = z.id
       JOIN locations l ON z.location_id = l.id
       ORDER BY i.name COLLATE NOCASE`
    )
  );
}

export function updateZone(
  zoneId: string,
  name: string,
  color: string,
  fillOpacity: number,
  checklist: boolean,
  shopUnchecked: boolean
): Promise<void> {
  return withDb(async (db) => {
    await db.runAsync(
      "UPDATE zones SET name = ?, color = ?, fill_opacity = ?, checklist = ?, shop_unchecked = ?, updated_at = datetime('now') WHERE id = ?",
      [name, sanitizeHex(color, DEFAULT_ZONE_COLOR), fillOpacity, checklist ? 1 : 0, shopUnchecked ? 1 : 0, zoneId]
    );
  });
}

export function deleteZone(zoneId: string): Promise<void> {
  return withDb(async (db) => {
    await db.runAsync("DELETE FROM zones WHERE id = ?", [zoneId]);
  });
}

export function insertZone(
  id: string,
  name: string,
  color: string,
  geometry: Zone["geometry"],
  locationId: string,
  checklist: boolean = false
): Promise<void> {
  return withDb(async (db) => {
    await db.withTransactionAsync(async () => {
      const maxOrder = await db.getFirstAsync<{ m: number }>(
        "SELECT COALESCE(MAX(sort_order), 0) as m FROM zones WHERE location_id = ?",
        [locationId]
      );
      const order = (maxOrder?.m ?? 0) + 1;
      await db.runAsync(
        "INSERT INTO zones (id, name, color, geometry, sort_order, checklist, location_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [id, name, sanitizeHex(color, DEFAULT_ZONE_COLOR), JSON.stringify(geometry), order, checklist ? 1 : 0, locationId]
      );
    });
  });
}

export function splitZoneInDb(
  zone: ZoneWithCount,
  id1: string,
  id2: string,
  geom1: Zone["geometry"],
  geom2: Zone["geometry"],
  suffix1: string,
  suffix2: string
): Promise<void> {
  return withDb(async (db) => {
    await db.withTransactionAsync(async () => {
      const maxOrder = await db.getFirstAsync<{ m: number }>(
        "SELECT COALESCE(MAX(sort_order), 0) as m FROM zones WHERE location_id = ?",
        [zone.location_id]
      );
      const order = (maxOrder?.m ?? 0) + 1;

      await db.runAsync(
        "INSERT INTO zones (id, name, color, geometry, sort_order, fill_opacity, checklist, shop_unchecked, location_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [id1, zone.name + suffix1, zone.color, JSON.stringify(geom1), order, zone.fill_opacity, zone.checklist, zone.shop_unchecked, zone.location_id]
      );
      await db.runAsync(
        "INSERT INTO zones (id, name, color, geometry, sort_order, fill_opacity, checklist, shop_unchecked, location_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [id2, zone.name + suffix2, zone.color, JSON.stringify(geom2), order + 1, zone.fill_opacity, zone.checklist, zone.shop_unchecked, zone.location_id]
      );

      // Move all items to the first new zone
      await db.runAsync("UPDATE items SET zone_id = ? WHERE zone_id = ?", [
        id1,
        zone.id,
      ]);

      // Delete original zone
      await db.runAsync("DELETE FROM zones WHERE id = ?", [zone.id]);
    });
  });
}

export function updateZoneGeometry(
  zoneId: string,
  geometry: Zone["geometry"]
): Promise<void> {
  return withDb(async (db) => {
    await db.runAsync(
      "UPDATE zones SET geometry = ?, updated_at = datetime('now') WHERE id = ?",
      [JSON.stringify(geometry), zoneId]
    );
  });
}

// --- Tags ---

// These two take the `db` they are handed, to run inside another function's
// transaction (see the INVARIANT on withDb).
async function tagIdsOf(db: SQLiteDatabase, itemId: string): Promise<string[]> {
  const rows = await db.getAllAsync<{ tag_id: string }>(
    "SELECT tag_id FROM item_tags WHERE item_id = ?",
    [itemId]
  );
  return rows.map((r) => r.tag_id);
}

// Adds to the tags the item already has. One deleted in the meantime is
// skipped: the foreign key would fail the whole save for it.
export async function linkTags(db: SQLiteDatabase, itemId: string, tagIds: string[]): Promise<void> {
  for (const tagId of tagIds) {
    await db.runAsync(
      "INSERT OR IGNORE INTO item_tags (item_id, tag_id) SELECT ?, id FROM tags WHERE id = ?",
      [itemId, tagId]
    );
  }
}

// Links have no date of their own: the item's is what tells the backup
// reminder that something changed.
async function touchItem(db: SQLiteDatabase, itemId: string): Promise<void> {
  await db.runAsync("UPDATE items SET updated_at = datetime('now') WHERE id = ?", [itemId]);
}

export function listTags(): Promise<Tag[]> {
  return withDb((db) => db.getAllAsync<Tag>("SELECT * FROM tags ORDER BY sort_order, name_key"));
}

export type ItemTagLink = { item_id: string; tag_id: string };

export function listItemTagLinks(): Promise<ItemTagLink[]> {
  return withDb((db) => db.getAllAsync<ItemTagLink>("SELECT item_id, tag_id FROM item_tags"));
}

// Adds the tags at the end of the list. A name that exists already, whatever
// its case or accents, is left as it is rather than created twice.
export function insertTags(newTags: (TagInput & { id: string })[]): Promise<void> {
  return withDb(async (db) => {
    await db.withTransactionAsync(() => insertTagRows(db, newTags));
  });
}

export async function insertTagRows(
  db: SQLiteDatabase,
  newTags: (TagInput & { id: string })[]
): Promise<void> {
  for (const tag of newTags) {
    await db.runAsync(
      `INSERT OR IGNORE INTO tags (id, name, name_key, color, icon, sort_order)
       VALUES (?, ?, ?, ?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM tags))`,
      [tag.id, tag.name, tagKey(tag.name), sanitizeHex(tag.color, DEFAULT_TAG_COLOR), tag.icon]
    );
  }
}

export function updateTag(id: string, input: TagInput): Promise<void> {
  return withDb(async (db) => {
    await db.runAsync(
      "UPDATE tags SET name = ?, name_key = ?, color = ?, icon = ?, updated_at = datetime('now') WHERE id = ?",
      [input.name, tagKey(input.name), sanitizeHex(input.color, DEFAULT_TAG_COLOR), input.icon, id]
    );
  });
}

// The items keep everything else (the links go by cascade).
export function deleteTag(id: string): Promise<void> {
  return withDb(async (db) => {
    await db.runAsync("DELETE FROM tags WHERE id = ?", [id]);
  });
}

export function reorderTags(ids: string[]): Promise<void> {
  return withDb(async (db) => {
    await db.withTransactionAsync(async () => {
      for (const [index, id] of ids.entries()) {
        await db.runAsync(
          "UPDATE tags SET sort_order = ?, updated_at = datetime('now') WHERE id = ?",
          [index + 1, id]
        );
      }
    });
  });
}

// Puts tags on several items and takes others off, leaving the rest of their
// tags alone. Resolves to what each item had before, for setItemsTags.
export function changeItemsTags(
  itemIds: string[],
  addIds: string[],
  removeIds: string[]
): Promise<Map<string, string[]>> {
  return withDb(async (db) => {
    const before = new Map<string, string[]>();
    await db.withTransactionAsync(async () => {
      for (const itemId of itemIds) {
        before.set(itemId, await tagIdsOf(db, itemId));
        for (const tagId of removeIds) {
          await db.runAsync("DELETE FROM item_tags WHERE item_id = ? AND tag_id = ?", [
            itemId,
            tagId,
          ]);
        }
        await linkTags(db, itemId, addIds);
        await touchItem(db, itemId);
      }
    });
    return before;
  });
}

// Gives each item exactly these tags. One deleted since is skipped.
export function setItemsTags(tagIdsByItem: Map<string, string[]>): Promise<void> {
  return withDb(async (db) => {
    await db.withTransactionAsync(async () => {
      for (const [itemId, tagIds] of tagIdsByItem) {
        const exists = await db.getFirstAsync("SELECT 1 FROM items WHERE id = ?", [itemId]);
        if (!exists) continue;
        await db.runAsync("DELETE FROM item_tags WHERE item_id = ?", [itemId]);
        await linkTags(db, itemId, tagIds);
        await touchItem(db, itemId);
      }
    });
  });
}

// Every item with just enough to find its name's prefix and its tags.
export type ItemOutline = Pick<Item, "id" | "name" | "parent_id"> & {
  grandparent_id: string | null;
};

export function listItemOutlines(): Promise<ItemOutline[]> {
  return withDb((db) =>
    db.getAllAsync<ItemOutline>(
      `SELECT i.id, i.name, i.parent_id, p.parent_id as grandparent_id
       FROM items i LEFT JOIN items p ON i.parent_id = p.id
       ORDER BY i.name COLLATE NOCASE`
    )
  );
}

export type NameChange = { id: string; from: string; to: string; tagId: string };

// The last names shortened, kept on the device so they can be put back later.
// `linked`: the tag wasn't on the item before.
type RenameUndo = { changes: (NameChange & { linked: boolean })[]; newTagIds: string[] };

const RENAME_UNDO_KEY = "tagRenameUndo";

// Turns name prefixes into tags ("FOOD: Riz" → "Riz" + Nourriture), creating
// the tags that don't exist yet. An item renamed meanwhile is left alone.
// Resolves to how many names changed.
export function applyNameChanges(
  changes: NameChange[],
  newTags: (TagInput & { id: string })[]
): Promise<number> {
  return withDb(async (db) => {
    const done: RenameUndo["changes"] = [];
    await db.withTransactionAsync(async () => {
      await insertTagRows(db, newTags);
      for (const change of changes) {
        const renamed = await db.runAsync(
          "UPDATE items SET name = ?, updated_at = datetime('now') WHERE id = ? AND name = ?",
          [change.to, change.id, change.from]
        );
        if (renamed.changes === 0) continue;
        const linked = !(await tagIdsOf(db, change.id)).includes(change.tagId);
        await linkTags(db, change.id, [change.tagId]);
        done.push({ ...change, linked });
      }
      const undo: RenameUndo = { changes: done, newTagIds: newTags.map((tag) => tag.id) };
      await db.runAsync("INSERT OR REPLACE INTO preferences (key, value) VALUES (?, ?)", [
        RENAME_UNDO_KEY,
        JSON.stringify(undo),
      ]);
    });
    return done.length;
  });
}

async function readRenameUndo(db: SQLiteDatabase): Promise<RenameUndo | null> {
  const row = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM preferences WHERE key = ?",
    [RENAME_UNDO_KEY]
  );
  if (!row) return null;
  try {
    return JSON.parse(row.value) as RenameUndo;
  } catch {
    return null;
  }
}

// How many names undoNameChanges would put back: those not edited since.
export function countNameChangesToUndo(): Promise<number> {
  return withDb(async (db) => {
    const undo = await readRenameUndo(db);
    if (!undo) return 0;
    const rows = await db.getAllAsync<{ id: string; name: string }>("SELECT id, name FROM items");
    const names = new Map(rows.map((r) => [r.id, r.name]));
    return undo.changes.filter((change) => names.get(change.id) === change.to).length;
  });
}

// Puts the old names back and takes off the tags that came with the change.
export function undoNameChanges(): Promise<void> {
  return withDb(async (db) => {
    const undo = await readRenameUndo(db);
    if (!undo) return;
    await db.withTransactionAsync(async () => {
      for (const change of undo.changes) {
        const restored = await db.runAsync(
          "UPDATE items SET name = ?, updated_at = datetime('now') WHERE id = ? AND name = ?",
          [change.from, change.id, change.to]
        );
        if (restored.changes === 0 || !change.linked) continue;
        await db.runAsync("DELETE FROM item_tags WHERE item_id = ? AND tag_id = ?", [
          change.id,
          change.tagId,
        ]);
      }
      // A tag made only for this goes too, unless it is in use by now.
      for (const tagId of undo.newTagIds) {
        await db.runAsync(
          "DELETE FROM tags WHERE id = ? AND NOT EXISTS (SELECT 1 FROM item_tags WHERE tag_id = ?)",
          [tagId, tagId]
        );
      }
      await db.runAsync("DELETE FROM preferences WHERE key = ?", [RENAME_UNDO_KEY]);
    });
  });
}

export function listLocations(): Promise<Location[]> {
  return withDb(async (db) => {
    const rows = await db.getAllAsync<Location & { outline: string }>(
      "SELECT * FROM locations ORDER BY sort_order"
    );
    return rows.flatMap((r) => {
      let outline: unknown;
      try {
        outline = JSON.parse(r.outline as unknown as string);
      } catch {
        console.warn(`Skipping location ${r.id}: invalid outline JSON`);
        return [];
      }
      if (!isValidOutline(outline)) {
        console.warn(`Skipping location ${r.id}: invalid outline shape`);
        return [];
      }
      let labels: LocationLabels | undefined;
      const rawLabels = (r as { labels?: string | null }).labels;
      if (rawLabels) {
        try {
          const parsed = JSON.parse(rawLabels);
          if (parsed && typeof parsed === "object") labels = parsed;
        } catch {
          // A corrupt labels blob just falls back to defaults, never a skip.
          console.warn(`Location ${r.id}: invalid labels JSON, using defaults`);
        }
      }
      return [{ ...r, outline, labels }];
    });
  });
}

export function insertLocation(
  id: string,
  name: string,
  outline: Outline,
  icon: string
): Promise<void> {
  return withDb(async (db) => {
    const maxOrder = await db.getFirstAsync<{ m: number }>(
      "SELECT COALESCE(MAX(sort_order), 0) as m FROM locations"
    );
    const order = (maxOrder?.m ?? 0) + 1;
    await db.runAsync(
      "INSERT INTO locations (id, name, outline, icon, sort_order) VALUES (?, ?, ?, ?, ?)",
      [id, name, JSON.stringify(outline), icon, order]
    );
  });
}

export function updateLocation(id: string, name: string, icon: string): Promise<void> {
  return withDb(async (db) => {
    await db.runAsync(
      "UPDATE locations SET name = ?, icon = ?, updated_at = datetime('now') WHERE id = ?",
      [name, icon, id]
    );
  });
}

export function updateLocationOutline(id: string, outline: Outline): Promise<void> {
  return withDb(async (db) => {
    await db.runAsync(
      "UPDATE locations SET outline = ?, updated_at = datetime('now') WHERE id = ?",
      [JSON.stringify(outline), id]
    );
  });
}

export function updateLocationLabels(id: string, labels: LocationLabels): Promise<void> {
  return withDb(async (db) => {
    await db.runAsync(
      "UPDATE locations SET labels = ?, updated_at = datetime('now') WHERE id = ?",
      [JSON.stringify(labels), id]
    );
  });
}

export function deleteLocation(id: string): Promise<void> {
  return withDb(async (db) => {
    await db.runAsync("DELETE FROM locations WHERE id = ?", [id]);
  });
}

export function instantiateTemplate(
  locationId: string,
  template: LayoutTemplate
): Promise<void> {
  return withDb(async (db) => {
    await db.withTransactionAsync(async () => {
      for (const zone of template.zones) {
        const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
        // Resolved here, once: the name is stored as plain text, so renaming a
        // zone later — or switching the app's language — leaves it alone.
        await db.runAsync(
          "INSERT INTO zones (id, name, color, geometry, sort_order, location_id) VALUES (?, ?, ?, ?, ?, ?)",
          [
            id,
            i18n.t(zone.nameKey),
            zone.color,
            JSON.stringify(zone.geometry),
            zone.sort_order,
            locationId,
          ]
        );
      }
    });
  });
}

export type DataFingerprint = { fingerprint: string; itemCount: number };

// A cheap stand-in for "has anything worth backing up changed?": the row count
// of each table plus the most recent updated_at in it. Edits bump updated_at,
// additions and deletions move the counts — so any change to locations, zones
// or items produces a different string, without instrumenting every mutation.
// Preferences are deliberately left out: switching theme or season isn't data
// worth re-exporting for.
export function getDataFingerprint(): Promise<DataFingerprint> {
  return withDb(async (db) => {
    const row = await db.getFirstAsync<{
      location_count: number;
      zone_count: number;
      item_count: number;
      wanted_count: number;
      locations_at: string;
      zones_at: string;
      items_at: string;
      wanted_at: string;
      tag_count: number;
      item_tag_count: number;
      tags_at: string;
    }>(
      `SELECT
         (SELECT COUNT(*) FROM locations WHERE ${NOT_BORROWED_LOCATION}) AS location_count,
         (SELECT COUNT(*) FROM zones WHERE ${NOT_BORROWED_ZONE}) AS zone_count,
         (SELECT COUNT(*) FROM items WHERE ${NOT_BORROWED_ITEM}) AS item_count,
         (SELECT COUNT(*) FROM wanted_items) AS wanted_count,
         (SELECT COALESCE(MAX(updated_at), '') FROM locations WHERE ${NOT_BORROWED_LOCATION}) AS locations_at,
         (SELECT COALESCE(MAX(updated_at), '') FROM zones WHERE ${NOT_BORROWED_ZONE}) AS zones_at,
         (SELECT COALESCE(MAX(updated_at), '') FROM items WHERE ${NOT_BORROWED_ITEM}) AS items_at,
         (SELECT COALESCE(MAX(updated_at), '') FROM wanted_items) AS wanted_at,
         (SELECT COUNT(*) FROM tags) AS tag_count,
         (SELECT COUNT(*) FROM item_tags
           WHERE item_id IN (SELECT id FROM items WHERE ${NOT_BORROWED_ITEM})) AS item_tag_count,
         (SELECT COALESCE(MAX(updated_at), '') FROM tags) AS tags_at`
    );
    if (!row) return { fingerprint: "", itemCount: 0 };
    const parts: (string | number)[] = [
      row.location_count,
      row.zone_count,
      row.item_count,
      row.locations_at,
      row.zones_at,
      row.items_at,
    ];
    // Only added once the wanted list has ever held something, so a device
    // that never used it keeps the exact fingerprint it had before the table
    // existed — otherwise updating the app alone would look like a data change
    // and wake the backup reminder.
    if (row.wanted_count > 0) parts.push(row.wanted_count, row.wanted_at);
    // Same for tags.
    if (row.tag_count > 0) parts.push(row.tag_count, row.item_tag_count, row.tags_at);
    return {
      fingerprint: parts.join("|"),
      itemCount: row.item_count,
    };
  });
}

export type ExportedData = {
  appVersion: string;
  exportedAt: string;
  locations: unknown[];
  zones: unknown[];
  items: unknown[];
  // Optional: backups made before the season kit existed don't have it.
  wantedItems?: unknown[];
  // Optional too: missing from backups made before tags.
  tags?: unknown[];
  itemTags?: unknown[];
  preferences: unknown[];
};

// Importing empties most tables. This reads, before that, what it would take
// away from the loans, and returns the way to put it back: the tags of borrowed
// items, and the loans of the user's own locations that are in the backup too.
// Takes the `db` of the caller's transaction, like the tag helpers.
async function holdLoans(db: SQLiteDatabase): Promise<() => Promise<void>> {
  const lent = await db.getAllAsync<Record<string, string | null>>(
    "SELECT * FROM loans WHERE role = 'lent'"
  );
  const tags = await db.getAllAsync<Tag & { item_id: string }>(
    `SELECT t.*, it.item_id FROM item_tags it
     JOIN tags t ON t.id = it.tag_id
     JOIN items i ON i.id = it.item_id
     WHERE NOT (i.${NOT_BORROWED_ITEM})`
  );
  return async () => {
    for (const loan of lent) {
      const columns = Object.keys(loan);
      await db.runAsync(
        `INSERT INTO loans (${columns.join(", ")})
         SELECT ${columns.map(() => "?").join(", ")} WHERE EXISTS (SELECT 1 FROM locations WHERE id = ?)`,
        [...Object.values(loan), loan.location_id]
      );
    }
    for (const tag of tags) {
      // The backup may have the same tag under another id.
      await insertTagRows(db, [tag]);
      await db.runAsync(
        "INSERT OR IGNORE INTO item_tags (item_id, tag_id) SELECT ?, id FROM tags WHERE name_key = ?",
        [tag.item_id, tag.name_key]
      );
    }
  };
}

// What only makes sense on this device, left out of backups: which location is
// open, whether the tags were already offered, the names to put back, and whether
// backups are protected, which only works with the key this phone holds.
const LAST_ZONE_OF_LOAN = `lastItemZone:${BORROWED_LOCATION_PREFIX}`;
const DEVICE_PREFERENCES = [
  "activeLocationId",
  TAG_SETUP_SEEN_KEY,
  RENAME_UNDO_KEY,
  REMINDER_SNOOZES_KEY,
  BACKUP_PROTECTED_KEY,
  PRODUCT_LOOKUP_KEY,
];

export function exportAllData(appVersion: string): Promise<ExportedData> {
  return withDb(async (db) => {
    const locations = await db.getAllAsync(
      `SELECT * FROM locations WHERE ${NOT_BORROWED_LOCATION} ORDER BY sort_order`
    );
    const zones = await db.getAllAsync(
      `SELECT * FROM zones WHERE ${NOT_BORROWED_ZONE} ORDER BY sort_order`
    );
    const items = await db.getAllAsync(
      `SELECT * FROM items WHERE ${NOT_BORROWED_ITEM} ORDER BY name`
    );
    const wantedItems = await db.getAllAsync("SELECT * FROM wanted_items ORDER BY name");
    const tags = await db.getAllAsync("SELECT * FROM tags ORDER BY sort_order");
    const itemTags = await db.getAllAsync(
      `SELECT item_id, tag_id FROM item_tags
       WHERE item_id IN (SELECT id FROM items WHERE ${NOT_BORROWED_ITEM})`
    );
    const preferences = (
      await db.getAllAsync<{ key: string; value: string }>("SELECT * FROM preferences")
    ).filter(
      (p) => !DEVICE_PREFERENCES.includes(p.key) && !p.key.startsWith(LAST_ZONE_OF_LOAN)
    );
    return {
      appVersion,
      exportedAt: new Date().toISOString(),
      locations,
      zones,
      items,
      wantedItems,
      tags,
      itemTags,
      preferences,
    };
  });
}

export function importAllData(
  rawLocations: Record<string, unknown>[],
  rawZones: Record<string, unknown>[],
  rawItems: Record<string, unknown>[],
  rawPreferences: Record<string, unknown>[],
  rawWantedItems: Record<string, unknown>[] = [],
  rawTags: Record<string, unknown>[] = [],
  rawItemTags: Record<string, unknown>[] = []
): Promise<void> {
  return withDb(async (db) => {
    await db.withTransactionAsync(async () => {
      const putLoansBack = await holdLoans(db);
      // An older backup has no wanted list: importing it leaves an empty one,
      // the same "replace everything" rule as every other table.
      await db.runAsync("DELETE FROM wanted_items");
      // Same for tags; their links go with them.
      await db.runAsync("DELETE FROM tags");
      // A backup is about the user's own locations: borrowed ones stay.
      await db.runAsync(`DELETE FROM items WHERE ${NOT_BORROWED_ITEM}`);
      await db.runAsync(`DELETE FROM zones WHERE ${NOT_BORROWED_ZONE}`);
      await db.runAsync(`DELETE FROM locations WHERE ${NOT_BORROWED_LOCATION}`);
      // Preferences whose value equals the app's default are never written to
      // the DB (see reloadShowMenuHeader etc.), so a backup made without ever
      // touching a setting simply omits that key. Without clearing first,
      // INSERT OR REPLACE below would leave the device's own stale value in
      // place instead of falling back to the default the backup implies.
      // Only three things about this device are kept: the offer to set tags up,
      // made once, whether its backups are protected, and whether products may
      // be looked up on the internet.
      await db.runAsync("DELETE FROM preferences WHERE key NOT IN (?, ?, ?)", [
        TAG_SETUP_SEEN_KEY,
        BACKUP_PROTECTED_KEY,
        PRODUCT_LOOKUP_KEY,
      ]);

      for (const location of rawLocations) {
        await db.runAsync(
          "INSERT INTO locations (id, name, outline, icon, labels, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
          [
            location.id as string,
            location.name as string,
            location.outline as string,
            (location.icon as string) ?? DEFAULT_LOCATION_ICON,
            // Orientation inscriptions: exported as a JSON string via SELECT *;
            // null on older backups leaves the plan on its built-in defaults.
            (location.labels as string) ?? null,
            (location.sort_order as number) ?? 0,
            toSqliteTimestamp(location.created_at),
            toSqliteTimestamp(location.updated_at),
          ]
        );
      }

      for (const zone of rawZones) {
        await db.runAsync(
          "INSERT INTO zones (id, name, color, geometry, fill_opacity, checklist, shop_unchecked, sort_order, location_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          [
            zone.id as string,
            zone.name as string,
            sanitizeHex(zone.color as string, DEFAULT_ZONE_COLOR),
            zone.geometry as string,
            sanitizeFillOpacity(zone.fill_opacity),
            zone.checklist ? 1 : 0,
            zone.shop_unchecked ? 1 : 0,
            (zone.sort_order as number) ?? 0,
            zone.location_id as string,
            toSqliteTimestamp(zone.created_at),
            toSqliteTimestamp(zone.updated_at),
          ]
        );
      }

      // parent_id is set in a second pass below: a child can come before
      // its parent in the file, and the foreign key would refuse it.
      for (const item of rawItems) {
        await db.runAsync(
          "INSERT INTO items (id, name, zone_id, notes, out_of_van, season, checked, expiration_date, reminder_days, quantity, min_quantity, to_buy, out_count, barcode, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          [
            item.id as string,
            item.name as string,
            item.zone_id as string,
            (item.notes as string) ?? "",
            (item.out_of_van as number) ?? 0,
            sanitizeSeason(item.season),
            item.checked ? 1 : 0,
            (item.expiration_date as string) ?? null,
            sanitizeReminderDays(item.reminder_days),
            // Backups made before quantities existed have none of these.
            sanitizeQuantity(item.quantity),
            sanitizeMinQuantity(item.min_quantity),
            item.to_buy ? 1 : 0,
            // Older backups have none: null = all of it, when it is out.
            item.out_of_van ? sanitizeOutCount(item.out_count) : null,
            normalizeBarcode(item.barcode),
            toSqliteTimestamp(item.created_at),
            toSqliteTimestamp(item.updated_at),
          ]
        );
      }

      // Backups made before nested items have no parent_id at all. A parent
      // missing from the file, or sitting in another zone, leaves the item
      // directly in its zone rather than failing the whole import.
      const zoneOfItem = new Map(rawItems.map((i) => [i.id as string, i.zone_id as string]));
      for (const item of rawItems) {
        const parentId = item.parent_id;
        if (typeof parentId !== "string" || parentId === item.id) continue;
        if (zoneOfItem.get(parentId) !== item.zone_id) continue;
        await db.runAsync("UPDATE items SET parent_id = ? WHERE id = ?", [parentId, item.id as string]);
      }

      // Two tags with the same name (a file edited by hand) become one, and a
      // link to something missing from the file is dropped.
      const tagIdByKey = new Map<string, string>();
      const importedTagId = new Map<string, string>();
      for (const tag of rawTags) {
        const name = (tag.name as string).trim();
        const key = tagKey(name);
        if (!key) continue;
        const existing = tagIdByKey.get(key);
        importedTagId.set(tag.id as string, existing ?? (tag.id as string));
        if (existing) continue;
        tagIdByKey.set(key, tag.id as string);
        await db.runAsync(
          "INSERT INTO tags (id, name, name_key, color, icon, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
          [
            tag.id as string,
            name,
            key,
            sanitizeHex(tag.color as string, DEFAULT_TAG_COLOR),
            typeof tag.icon === "string" && tag.icon ? tag.icon : DEFAULT_TAG_ICON,
            typeof tag.sort_order === "number" ? tag.sort_order : 0,
            toSqliteTimestamp(tag.created_at),
            toSqliteTimestamp(tag.updated_at),
          ]
        );
      }
      for (const link of rawItemTags) {
        const tagId = importedTagId.get(link.tag_id as string);
        if (!tagId || !zoneOfItem.has(link.item_id as string)) continue;
        await linkTags(db, link.item_id as string, [tagId]);
      }

      for (const wanted of rawWantedItems) {
        await db.runAsync(
          "INSERT INTO wanted_items (id, name, season, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
          [
            wanted.id as string,
            wanted.name as string,
            sanitizeKitSeason(wanted.season),
            typeof wanted.notes === "string" ? wanted.notes : "",
            toSqliteTimestamp(wanted.created_at),
            toSqliteTimestamp(wanted.updated_at),
          ]
        );
      }

      for (const pref of rawPreferences) {
        // Going on the internet is this phone's own choice, never a file's.
        if (pref.key === PRODUCT_LOOKUP_KEY) continue;
        await db.runAsync(
          "INSERT OR REPLACE INTO preferences (key, value) VALUES (?, ?)",
          [pref.key as string, pref.value as string]
        );
      }

      await putLoansBack();
    });
  });
}
