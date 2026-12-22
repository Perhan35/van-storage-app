import type { SQLiteDatabase } from "expo-sqlite";
import { Item, Tag, withDb } from "./database";
import {
  BORROWED_LOCATION_PREFIX,
  insertTagRows,
  isValidGeometry,
  isValidOutline,
  linkTags,
  syncAncestorsChecked,
} from "./repository";
import { DEFAULT_LOCATION_ICON } from "./templates";
import { LoanChange, loanChanges, LoanField, countLoanChanges } from "../loan/diff";
import { LoanMerge, mergeLoanItem } from "../loan/merge";
import { LoanItem, LoanPayload, LoanTag, PAYLOAD_VERSION } from "../loan/payload";
import { canAddInto, canNestInto } from "../utils/itemTree";

// Locations lent to, or borrowed from, another phone.
//
// The loan has its own short ids (see loan/payload.ts). On the lender's phone,
// `ids` says which row each one is: "i12" is ids.items[12]. On the borrower's,
// the rows are named after the loan: "<loan>:i12". Anything created meanwhile
// has no short id, and goes by "+<its id>" on the way back.

export type LoanRole = "lent" | "borrowed";

export type Loan = {
  id: string;
  role: LoanRole;
  locationId: string;
  person: string;
  // "YYYY-MM-DD HH:MM:SS", UTC.
  since: string;
  notes: boolean;
  zones: number;
  items: number;
  // Lent: it is back, and changes are waiting for the owner's decision.
  returned: boolean;
  toReview: number;
};

type LoanIds = { zones: string[]; items: string[] };
type Returned = { items: LoanItem[]; tags: LoanTag[] };

export type LoanDecision = {
  key: string;
  accept: boolean;
  // Chosen by the owner when the zone it belongs in no longer exists.
  zoneId?: string;
  // Accepted without giving up the owner's own changes.
  merge?: LoanMerge;
};

export type LoanCounts = { accepted: number; refused: number; chosen: number };

// settled: applied or dropped for good. pending: decided, but still undoable.
type Review = { settled: string[]; pending: LoanDecision[]; counts: LoanCounts };

type LoanRow = {
  id: string;
  role: LoanRole;
  location_id: string;
  person: string;
  loan_key: string;
  sent: string;
  ids: string | null;
  created_tags: string | null;
  returned: string | null;
  review: string | null;
  created_at: string;
};

const NO_REVIEW: Review = {
  settled: [],
  pending: [],
  counts: { accepted: 0, refused: 0, chosen: 0 },
};

const reviewOf = (row: LoanRow): Review => (row.review ? JSON.parse(row.review) : NO_REVIEW);
const sentOf = (row: LoanRow): LoanPayload => JSON.parse(row.sent);
const idsOf = (row: LoanRow): LoanIds => JSON.parse(row.ids ?? '{"zones":[],"items":[]}');
const returnedOf = (row: LoanRow): Returned | null =>
  row.returned ? JSON.parse(row.returned) : null;

async function getLoan(db: SQLiteDatabase, loanId: string): Promise<LoanRow> {
  const row = await db.getFirstAsync<LoanRow>("SELECT * FROM loans WHERE id = ?", [loanId]);
  if (!row) throw new Error("Loan not found");
  return row;
}

// --- Between rows and loan items ---

async function tagKeysByItem(db: SQLiteDatabase): Promise<Map<string, string[]>> {
  const rows = await db.getAllAsync<{ item_id: string; name_key: string }>(
    "SELECT it.item_id, t.name_key FROM item_tags it JOIN tags t ON t.id = it.tag_id"
  );
  const map = new Map<string, string[]>();
  for (const row of rows) {
    const list = map.get(row.item_id);
    if (list) list.push(row.name_key);
    else map.set(row.item_id, [row.name_key]);
  }
  for (const list of map.values()) list.sort();
  return map;
}

function toLoanItem(
  item: Item,
  tags: Map<string, string[]>,
  itemId: (id: string) => string,
  zoneId: (id: string) => string
): LoanItem {
  return {
    id: itemId(item.id),
    zone: zoneId(item.zone_id),
    parent: item.parent_id ? itemId(item.parent_id) : null,
    name: item.name,
    notes: item.notes ?? "",
    season: item.season,
    qty: item.quantity,
    min: item.min_quantity,
    buy: item.to_buy ? 1 : 0,
    out: item.out_of_van ? 1 : 0,
    outCount: item.out_of_van ? item.out_count : null,
    checked: item.checked ? 1 : 0,
    exp: item.expiration_date,
    remind: item.reminder_days,
    tags: tags.get(item.id) ?? [],
    barcode: item.barcode,
  };
}

async function loanTags(db: SQLiteDatabase, items: LoanItem[]): Promise<LoanTag[]> {
  const used = new Set(items.flatMap((i) => i.tags));
  const tags = await db.getAllAsync<Tag>("SELECT * FROM tags ORDER BY sort_order");
  return tags
    .filter((tag) => used.has(tag.name_key))
    .map((tag) => ({ key: tag.name_key, name: tag.name, color: tag.color, icon: tag.icon }));
}

function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

async function insertLoanTags(db: SQLiteDatabase, tags: LoanTag[]): Promise<string[]> {
  const created: string[] = [];
  for (const tag of tags) {
    const exists = await db.getFirstAsync("SELECT 1 FROM tags WHERE name_key = ?", [tag.key]);
    if (exists) continue;
    const id = newId();
    await insertTagRows(db, [{ id, name: tag.name, color: tag.color, icon: tag.icon }]);
    created.push(id);
  }
  return created;
}

async function setTagsByKey(db: SQLiteDatabase, itemId: string, keys: string[]): Promise<void> {
  await db.runAsync("DELETE FROM item_tags WHERE item_id = ?", [itemId]);
  for (const key of keys) {
    const tag = await db.getFirstAsync<{ id: string }>("SELECT id FROM tags WHERE name_key = ?", [
      key,
    ]);
    if (tag) await linkTags(db, itemId, [tag.id]);
  }
}

// Straight in its zone: parents are set afterwards, when every row exists.
async function insertLoanItem(
  db: SQLiteDatabase,
  item: LoanItem,
  id: string,
  zoneId: string
): Promise<void> {
  await db.runAsync(
    `INSERT INTO items (id, name, zone_id, notes, season, quantity, min_quantity, to_buy,
       out_of_van, out_count, checked, expiration_date, reminder_days, barcode)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      item.name,
      zoneId,
      item.notes,
      item.season,
      item.qty,
      item.min,
      item.buy,
      item.out,
      item.outCount,
      item.checked,
      item.exp,
      item.remind,
      item.barcode ?? null,
    ]
  );
  await setTagsByKey(db, id, item.tags);
}

// --- Lending ---

export type LoanDraft = { payload: LoanPayload; ids: LoanIds };

// What to send: the chosen zones and what is in them. Nothing says that other
// zones exist.
export function buildLoan(
  loanId: string,
  locationId: string,
  zoneIds: string[],
  notes: boolean,
  from: string
): Promise<LoanDraft> {
  return withDb(async (db) => {
    const location = await db.getFirstAsync<{
      name: string;
      icon: string;
      outline: string;
      labels: string | null;
    }>("SELECT * FROM locations WHERE id = ?", [locationId]);
    if (!location) throw new Error("Location not found");
    const zoneRows = (
      await db.getAllAsync<{
        id: string;
        name: string;
        color: string;
        geometry: string;
        fill_opacity: number;
        checklist: number;
        shop_unchecked: number;
      }>("SELECT * FROM zones WHERE location_id = ? ORDER BY sort_order", [locationId])
    ).filter((z) => zoneIds.includes(z.id) && isValidGeometry(JSON.parse(z.geometry)));
    const zoneIndex = new Map(zoneRows.map((z, i) => [z.id, `z${i}`]));
    const itemRows = (await db.getAllAsync<Item>("SELECT * FROM items ORDER BY name")).filter((i) =>
      zoneIndex.has(i.zone_id)
    );
    const itemIndex = new Map(itemRows.map((item, i) => [item.id, `i${i}`]));
    const tags = await tagKeysByItem(db);
    const items = itemRows.map((row) => {
      const item = toLoanItem(
        row,
        tags,
        (id) => itemIndex.get(id) ?? "",
        (id) => zoneIndex.get(id)!
      );
      return { ...item, parent: item.parent || null, notes: notes ? item.notes : "" };
    });
    return {
      payload: {
        v: PAYLOAD_VERSION,
        loanId,
        from,
        notes,
        location: {
          name: location.name,
          icon: location.icon,
          outline: JSON.parse(location.outline),
          labels: location.labels ? JSON.parse(location.labels) : undefined,
        },
        zones: zoneRows.map((z, i) => ({
          id: `z${i}`,
          name: z.name,
          color: z.color,
          geometry: JSON.parse(z.geometry),
          opacity: z.fill_opacity,
          checklist: z.checklist,
          shop: z.shop_unchecked,
        })),
        items,
        tags: await loanTags(db, items),
      },
      ids: { zones: zoneRows.map((z) => z.id), items: itemRows.map((i) => i.id) },
    };
  });
}

export function saveLentLoan(
  locationId: string,
  person: string,
  key: string,
  { payload, ids }: LoanDraft
): Promise<void> {
  return withDb(async (db) => {
    await db.runAsync(
      "INSERT INTO loans (id, role, location_id, person, loan_key, sent, ids) VALUES (?, 'lent', ?, ?, ?, ?, ?)",
      [payload.loanId, locationId, person, key, JSON.stringify(payload), JSON.stringify(ids)]
    );
  });
}

// --- Borrowing ---

// Takes the `db` it is handed (see the INVARIANT on withDb).
async function eraseBorrowed(db: SQLiteDatabase, loan: LoanRow): Promise<void> {
  await db.runAsync("DELETE FROM preferences WHERE key = ?", [`lastItemZone:${loan.location_id}`]);
  // Its zones, items and the loan itself go with it.
  await db.runAsync("DELETE FROM locations WHERE id = ?", [loan.location_id]);
  // The tags that only came for it, unless they are used elsewhere now.
  for (const tagId of JSON.parse(loan.created_tags ?? "[]") as string[]) {
    await db.runAsync(
      "DELETE FROM tags WHERE id = ? AND NOT EXISTS (SELECT 1 FROM item_tags WHERE tag_id = ?)",
      [tagId, tagId]
    );
  }
}

// Resolves to the id of the new location. Received twice (the lender never
// heard it had arrived, and sent it again), it replaces the first copy.
export function saveBorrowedLoan(payload: LoanPayload, key: string): Promise<string> {
  if (!isValidOutline(payload.location.outline)) throw new Error("Invalid outline");
  return withDb(async (db) => {
    const locationId = `${BORROWED_LOCATION_PREFIX}${payload.loanId}`;
    const rowId = (id: string) => `${payload.loanId}:${id}`;
    await db.withTransactionAsync(async () => {
      const before = await db.getFirstAsync<LoanRow>("SELECT * FROM loans WHERE id = ?", [
        payload.loanId,
      ]);
      // A phone can't borrow from itself.
      if (before?.role === "lent") throw new Error("This phone lent it");
      if (before) await eraseBorrowed(db, before);

      await db.runAsync(
        `INSERT INTO locations (id, name, outline, icon, labels, sort_order)
         VALUES (?, ?, ?, ?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM locations))`,
        [
          locationId,
          payload.location.name,
          JSON.stringify(payload.location.outline),
          payload.location.icon || DEFAULT_LOCATION_ICON,
          payload.location.labels ? JSON.stringify(payload.location.labels) : null,
        ]
      );
      for (const [index, zone] of payload.zones.entries()) {
        await db.runAsync(
          `INSERT INTO zones (id, name, color, geometry, fill_opacity, checklist, shop_unchecked, sort_order, location_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            rowId(zone.id),
            zone.name,
            zone.color,
            JSON.stringify(zone.geometry),
            zone.opacity,
            zone.checklist,
            zone.shop,
            index,
            locationId,
          ]
        );
      }
      const createdTags = await insertLoanTags(db, payload.tags);
      for (const item of payload.items) {
        await insertLoanItem(db, item, rowId(item.id), rowId(item.zone));
      }
      for (const item of payload.items) {
        if (!item.parent) continue;
        await db.runAsync("UPDATE items SET parent_id = ? WHERE id = ?", [
          rowId(item.parent),
          rowId(item.id),
        ]);
      }
      await db.runAsync(
        `INSERT INTO loans (id, role, location_id, person, loan_key, sent, created_tags)
         VALUES (?, 'borrowed', ?, ?, ?, ?, ?)`,
        [
          payload.loanId,
          locationId,
          payload.from,
          key,
          JSON.stringify(payload),
          JSON.stringify(createdTags),
        ]
      );
    });
    return locationId;
  });
}

async function borrowedItems(db: SQLiteDatabase, loan: LoanRow): Promise<LoanItem[]> {
  const prefix = `${loan.id}:`;
  const shortId = (id: string) => (id.startsWith(prefix) ? id.slice(prefix.length) : `+${id}`);
  const rows = await db.getAllAsync<Item>(
    "SELECT * FROM items WHERE zone_id IN (SELECT id FROM zones WHERE location_id = ?)",
    [loan.location_id]
  );
  const tags = await tagKeysByItem(db);
  // Received before this app knew barcodes: it can't tell whether there was one.
  const unknown = new Set(
    sentOf(loan).items.flatMap((i) => (i.barcode === undefined ? [i.id] : []))
  );
  return rows.map((row) => {
    const item = toLoanItem(row, tags, shortId, shortId);
    return !item.barcode && unknown.has(item.id) ? { ...item, barcode: undefined } : item;
  });
}

export function countBorrowedChanges(loanId: string): Promise<number> {
  return withDb(async (db) => {
    const loan = await getLoan(db, loanId);
    return countLoanChanges(sentOf(loan), await borrowedItems(db, loan));
  });
}

// What to give back, with the key it is encrypted with.
export function buildReturn(
  loanId: string,
  from: string
): Promise<{ payload: LoanPayload; key: string }> {
  return withDb(async (db) => {
    const loan = await getLoan(db, loanId);
    const items = await borrowedItems(db, loan);
    return {
      key: loan.loan_key,
      payload: { ...sentOf(loan), from, items, tags: await loanTags(db, items) },
    };
  });
}

export function eraseBorrowedLoan(loanId: string): Promise<void> {
  return withDb(async (db) => {
    await db.withTransactionAsync(async () => eraseBorrowed(db, await getLoan(db, loanId)));
  });
}

// --- Return, on the owner's phone ---

export function getLoanKey(loanId: string): Promise<string> {
  return withDb(async (db) => (await getLoan(db, loanId)).loan_key);
}

// Received again after the review began (the borrower never heard it had
// arrived), what was already decided stays decided. A borrower who had no news
// may have changed more things: those come up as new cards.
export function saveReturn(payload: LoanPayload): Promise<void> {
  return withDb(async (db) => {
    const returned: Returned = { items: payload.items, tags: payload.tags };
    const { changes } = await db.runAsync(
      "UPDATE loans SET returned = ? WHERE id = ? AND role = 'lent'",
      [JSON.stringify(returned), payload.loanId]
    );
    // The borrower erases their copy once told it is saved.
    if (changes === 0) throw new Error("The loan is over");
  });
}

// The owner's loan is over: what is left undecided is dropped.
export function closeLentLoan(loanId: string): Promise<void> {
  return withDb(async (db) => {
    await db.runAsync("DELETE FROM loans WHERE id = ? AND role = 'lent'", [loanId]);
  });
}

type OwnerSide = {
  sent: LoanPayload;
  returned: Returned;
  changes: LoanChange[];
  // Every row of the phone, and the way to and from the ids of the loan.
  rows: Map<string, Item>;
  zoneNames: Map<string, string>;
  realItem: (id: string) => string;
  realZone: (id: string) => string;
  shortItem: (id: string) => string;
  shortZone: (id: string) => string;
};

async function ownerSide(db: SQLiteDatabase, loan: LoanRow, settled: string[]): Promise<OwnerSide> {
  const sent = sentOf(loan);
  const ids = idsOf(loan);
  const returned = returnedOf(loan) ?? { items: sent.items, tags: [] };
  const rows = new Map(
    (await db.getAllAsync<Item>("SELECT * FROM items")).map((item) => [item.id, item])
  );
  const zoneNames = new Map(
    (await db.getAllAsync<{ id: string; name: string }>("SELECT id, name FROM zones")).map((z) => [
      z.id,
      z.name,
    ])
  );
  const shortItems = new Map(ids.items.map((id, i) => [id, `i${i}`]));
  const shortZones = new Map(ids.zones.map((id, i) => [id, `z${i}`]));
  // An accepted new item keeps the id it was given on the borrower's phone.
  const added = new Set(returned.items.flatMap((i) => (i.id[0] === "+" ? [i.id.slice(1)] : [])));
  const shortItem = (id: string) => shortItems.get(id) ?? (added.has(id) ? `+${id}` : `=${id}`);
  const shortZone = (id: string) => shortZones.get(id) ?? `=${id}`;
  const real = (list: string[]) => (id: string) =>
    /^[+=]/.test(id) ? id.slice(1) : list[Number(id.slice(1))] ?? "";
  const tags = await tagKeysByItem(db);
  const mine = [...rows.values()]
    .filter((row) => shortItems.has(row.id) || added.has(row.id))
    .map((row) => toLoanItem(row, tags, shortItem, shortZone));
  return {
    sent,
    returned,
    changes: loanChanges(sent, returned.items, mine, new Set(settled)),
    rows,
    zoneNames,
    realItem: real(ids.items),
    realZone: real(ids.zones),
    shortItem,
    shortZone,
  };
}

// The change puts something in a zone the owner has deleted since.
function needsZone(change: LoanChange, side: OwnerSide): boolean {
  const { theirs } = change;
  if (!theirs || change.kind === "checked") return false;
  if (change.mine && !change.fields.includes("place")) return false;
  if (theirs.parent && side.rows.has(side.realItem(theirs.parent))) return false;
  return !side.zoneNames.has(side.realZone(theirs.zone));
}

// Two versions can't be put together once one of them is gone: to decide again.
function stillStands(decision: LoanDecision, change: LoanChange): boolean {
  return !decision.merge || (!!change.mine && !!change.theirs);
}

export type ReviewCard = LoanChange & { needsZone: boolean };

export type LoanReview = {
  loanId: string;
  locationId: string;
  person: string;
  notesSent: boolean;
  // Still to decide or undoable, in the order they are shown.
  cards: ReviewCard[];
  pending: LoanDecision[];
  counts: LoanCounts;
  // By id of the loan, for saying where things are.
  itemNames: Map<string, string>;
  zoneNames: Map<string, string>;
  tagNames: Map<string, string>;
};

export function getLoanReview(loanId: string): Promise<LoanReview> {
  return withDb(async (db) => {
    const loan = await getLoan(db, loanId);
    const review = reviewOf(loan);
    const side = await ownerSide(db, loan, review.settled);
    const cards = side.changes.map((c) => ({ ...c, needsZone: needsZone(c, side) }));
    const simple = (c: ReviewCard) => !c.conflict && !c.needsZone;
    const tagRows = await db.getAllAsync<Tag>("SELECT * FROM tags");
    const byKey = new Map(cards.map((c) => [c.key, c]));
    return {
      loanId,
      locationId: loan.location_id,
      person: loan.person,
      notesSent: side.sent.notes,
      cards: [...cards.filter(simple), ...cards.filter((c) => !simple(c))],
      pending: review.pending.filter((d) => {
        const card = byKey.get(d.key);
        return !!card && stillStands(d, card);
      }),
      counts: review.counts,
      itemNames: new Map([
        ...side.returned.items.map((i) => [i.id, i.name] as const),
        ...[...side.rows.values()].map((i) => [side.shortItem(i.id), i.name] as const),
      ]),
      zoneNames: new Map([
        ...side.sent.zones.map((z) => [z.id, z.name] as const),
        ...[...side.zoneNames].map(([id, name]) => [side.shortZone(id), name] as const),
      ]),
      tagNames: new Map([
        ...side.returned.tags.map((tag) => [tag.key, tag.name] as const),
        ...tagRows.map((tag) => [tag.name_key, tag.name] as const),
      ]),
    };
  });
}

// Remembers the decisions without applying them, so "undo" costs nothing and
// closing the app loses nothing.
export function saveDecisions(loanId: string, pending: LoanDecision[]): Promise<void> {
  return withDb(async (db) => {
    const review = reviewOf(await getLoan(db, loanId));
    await db.runAsync("UPDATE loans SET review = ? WHERE id = ?", [
      JSON.stringify({ ...review, pending }),
      loanId,
    ]);
  });
}

// Applies the decisions remembered so far, all or nothing. Resolves to what is
// left to decide; at zero, the loan is over and gone.
export function applyDecisions(loanId: string): Promise<{ left: number; counts: LoanCounts }> {
  return withDb(async (db) => {
    let result = { left: 0, counts: NO_REVIEW.counts };
    await db.withTransactionAsync(async () => {
      const loan = await getLoan(db, loanId);
      const review = reviewOf(loan);
      const side = await ownerSide(db, loan, review.settled);
      const decisions = new Map(review.pending.map((d) => [d.key, d]));
      const decided = side.changes.filter((c) => {
        const decision = decisions.get(c.key);
        return !!decision && stillStands(decision, c);
      });
      const accepted = decided.filter((c) => decisions.get(c.key)!.accept);

      if (accepted.length > 0) await insertLoanTags(db, side.returned.tags);
      // Additions come with the group before its contents. Deletions last:
      // what was moved out of a deleted group has left it by then.
      for (const change of accepted.filter((c) => c.kind !== "deleted")) {
        const { zoneId, merge } = decisions.get(change.key)!;
        const merged = merge && mergeLoanItem(change, side.sent.notes, merge);
        if (merged) {
          const { item: theirs, fields } = merged;
          await applyChange(db, loan, side, { ...change, theirs, fields }, zoneId, true);
        } else {
          await applyChange(db, loan, side, change, zoneId);
        }
      }
      for (const change of accepted.filter((c) => c.kind === "deleted")) {
        await applyDeletion(db, side, change);
      }

      const counts = { ...review.counts };
      for (const change of decided) {
        if (change.conflict) counts.chosen++;
        else if (decisions.get(change.key)!.accept) counts.accepted++;
        else counts.refused++;
      }
      const left = side.changes.length - decided.length;
      result = { left, counts };
      if (left === 0) {
        await db.runAsync("DELETE FROM loans WHERE id = ?", [loanId]);
        return;
      }
      const next: Review = {
        settled: [...review.settled, ...decided.map((c) => c.key)],
        pending: [],
        counts,
      };
      await db.runAsync("UPDATE loans SET review = ? WHERE id = ?", [JSON.stringify(next), loanId]);
    });
    return result;
  });
}

async function applyChange(
  db: SQLiteDatabase,
  loan: LoanRow,
  side: OwnerSide,
  change: LoanChange,
  chosenZoneId?: string,
  // False: the note is added below the owner's, not put in its place.
  replaceNotes = side.sent.notes
): Promise<void> {
  const theirs = change.theirs!;
  const id = side.realItem(theirs.id);
  const exists = await db.getFirstAsync("SELECT 1 FROM items WHERE id = ?", [id]);

  if (!exists) {
    const zoneId = await findZone(db, loan, side.realZone(theirs.zone), chosenZoneId);
    if (!zoneId) return;
    await insertLoanItem(db, theirs, id, zoneId);
    if (theirs.parent) await place(db, id, side.realItem(theirs.parent), zoneId);
    else await syncAncestorsChecked(db, null);
    return;
  }

  for (const field of change.fields) {
    if (field === "place") {
      const zoneId = await findZone(db, loan, side.realZone(theirs.zone), chosenZoneId);
      if (zoneId) await place(db, id, theirs.parent && side.realItem(theirs.parent), zoneId);
    } else {
      await setField(db, id, theirs, field, replaceNotes);
    }
  }
  // The rest of the group or of the checklist: the same single field.
  const shared: LoanField = change.kind === "checked" ? "checked" : "out";
  const byId = new Map(side.returned.items.map((i) => [i.id, i]));
  for (const other of change.withIds) {
    await setField(db, side.realItem(other), byId.get(other)!, shared, replaceNotes);
  }
  if (change.fields.includes("checked")) {
    for (const itemId of [id, ...change.withIds.map(side.realItem)]) {
      const row = await db.getFirstAsync<{ parent_id: string | null }>(
        "SELECT parent_id FROM items WHERE id = ?",
        [itemId]
      );
      await syncAncestorsChecked(db, row?.parent_id ?? null);
    }
  }
}

async function findZone(
  db: SQLiteDatabase,
  loan: LoanRow,
  zoneId: string,
  chosenZoneId?: string
): Promise<string | null> {
  for (const id of [zoneId, chosenZoneId ?? ""]) {
    if (await db.getFirstAsync("SELECT 1 FROM zones WHERE id = ?", [id])) return id;
  }
  const first = await db.getFirstAsync<{ id: string }>(
    "SELECT id FROM zones WHERE location_id = ? ORDER BY sort_order LIMIT 1",
    [loan.location_id]
  );
  return first?.id ?? null;
}

// Puts an item, with everything inside it, in a group when there is still one
// that can take it, else straight in the zone.
async function place(
  db: SQLiteDatabase,
  itemId: string,
  parentId: string | null,
  zoneId: string
): Promise<void> {
  const before = await db.getFirstAsync<{ parent_id: string | null }>(
    "SELECT parent_id FROM items WHERE id = ?",
    [itemId]
  );
  const items = await db.getAllAsync<Item>("SELECT * FROM items");
  const parent = items.find((i) => i.id === parentId);
  const hasContents = items.some((i) => i.parent_id === itemId);
  const fits =
    !!parent &&
    (hasContents ? canNestInto(itemId, parent.id, items) : canAddInto(parent.id, items)) &&
    parent.id !== itemId;
  await db.runAsync(
    `WITH RECURSIVE subtree(id) AS (
       SELECT id FROM items WHERE id = ?
       UNION SELECT i.id FROM items i JOIN subtree s ON i.parent_id = s.id
     )
     UPDATE items SET zone_id = ?, updated_at = datetime('now') WHERE id IN (SELECT id FROM subtree)`,
    [itemId, fits ? parent.zone_id : zoneId]
  );
  await db.runAsync("UPDATE items SET parent_id = ? WHERE id = ?", [
    fits ? parent.id : null,
    itemId,
  ]);
  await syncAncestorsChecked(db, before?.parent_id ?? null);
  await syncAncestorsChecked(db, fits ? parent.id : null);
}

async function setField(
  db: SQLiteDatabase,
  id: string,
  item: LoanItem,
  field: Exclude<LoanField, "place">,
  replaceNotes: boolean
): Promise<void> {
  const set = (columns: string, ...values: (string | number | null)[]) =>
    db.runAsync(
      `UPDATE items SET ${columns}, updated_at = datetime('now') WHERE id = ?`,
      [...values, id]
    );
  switch (field) {
    case "name":
      await set("name = ?", item.name);
      return;
    case "qty":
      await set("quantity = ?", item.qty);
      return;
    case "out":
      await set("out_of_van = ?, out_count = ?", item.out, item.outCount);
      return;
    case "notes":
      // The borrower never saw the owner's note: theirs goes below it.
      if (replaceNotes) await set("notes = ?", item.notes);
      else if (item.notes) {
        await set(
          "notes = CASE WHEN COALESCE(notes, '') = '' THEN ? ELSE notes || char(10) || ? END",
          item.notes,
          item.notes
        );
      }
      return;
    case "exp":
      await set("expiration_date = ?, reminder_days = ?", item.exp, item.remind);
      return;
    case "season":
      await set("season = ?", item.season);
      return;
    case "min":
      await set("min_quantity = ?", item.min);
      return;
    case "buy":
      await set("to_buy = ?", item.buy);
      return;
    case "checked":
      await set("checked = ?", item.checked);
      return;
    case "barcode":
      await set("barcode = ?", item.barcode ?? null);
      return;
    case "tags":
      await setTagsByKey(db, id, item.tags);
      await set("parent_id = parent_id");
  }
}

// What the owner put in the deleted group since, or what was changed in it,
// moves up one level instead of going with it.
async function applyDeletion(
  db: SQLiteDatabase,
  side: OwnerSide,
  change: LoanChange
): Promise<void> {
  // From the inside out, so that nothing is left in a group already gone.
  for (const shortId of [...change.withIds].reverse().concat(change.itemId)) {
    const id = side.realItem(shortId);
    const row = await db.getFirstAsync<{ parent_id: string | null }>(
      "SELECT parent_id FROM items WHERE id = ?",
      [id]
    );
    if (!row) continue;
    await db.runAsync(
      "UPDATE items SET parent_id = ?, updated_at = datetime('now') WHERE parent_id = ?",
      [row.parent_id, id]
    );
    await db.runAsync("DELETE FROM items WHERE id = ?", [id]);
    await syncAncestorsChecked(db, row.parent_id);
  }
}

// --- List ---

export function listLoans(): Promise<Loan[]> {
  return withDb(async (db) => {
    const rows = await db.getAllAsync<LoanRow>("SELECT * FROM loans ORDER BY created_at");
    const loans: Loan[] = [];
    for (const row of rows) {
      const sent = sentOf(row);
      let toReview = 0;
      if (row.returned) {
        const review = reviewOf(row);
        const { changes } = await ownerSide(db, row, review.settled);
        const decisions = new Map(review.pending.map((d) => [d.key, d]));
        toReview = changes.filter((c) => {
          const decision = decisions.get(c.key);
          return !decision || !stillStands(decision, c);
        }).length;
      }
      loans.push({
        id: row.id,
        role: row.role,
        locationId: row.location_id,
        person: row.person,
        since: row.created_at,
        notes: sent.notes,
        zones: sent.zones.length,
        items: sent.items.length,
        returned: !!row.returned,
        toReview,
      });
    }
    return loans;
  });
}
