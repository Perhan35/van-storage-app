import type { LoanItem, LoanPayload } from "./payload";

// What the borrower changed, as the cards the owner goes through one by one.
// Three versions of each item are compared: what was sent, what came back, and
// what the owner has now. Values are compared, never dates.
//
// Pure, and all in the ids of the loan (see payload.ts): the database side
// translates them both ways.

// Changes to the same thing that make sense as one line on a card.
export type LoanField =
  | "name"
  | "place"
  | "qty"
  | "out"
  | "notes"
  | "exp"
  | "season"
  | "min"
  | "buy"
  | "checked"
  | "tags"
  | "barcode";

export const LOAN_FIELDS: LoanField[] = [
  "name",
  "place",
  "qty",
  "out",
  "notes",
  "exp",
  "season",
  "min",
  "buy",
  "tags",
  "barcode",
  "checked",
];

export type LoanChange = {
  // Stable from one comparison to the next, so a decision can be remembered.
  key: string;
  // added / deleted / edited: one item. checked: every item of a zone whose
  // tick is the only thing that changed.
  kind: "added" | "deleted" | "edited" | "checked";
  // Changed on both phones, differently: never accepted in bulk.
  conflict: boolean;
  itemId: string;
  // Other items that follow the same decision: what is inside a deleted
  // group, what was taken out along with its group, the rest of a checklist.
  withIds: string[];
  fields: LoanField[];
  sent: LoanItem | null;
  // Null when deleted.
  theirs: LoanItem | null;
  mine: LoanItem | null;
};

// How one field reads, for comparing. Contents follow their group, so an item
// inside one is only ever "in that group", whatever its zone.
export function valueOf(item: LoanItem, field: LoanField): string {
  switch (field) {
    case "place":
      return item.parent ? `in:${item.parent}` : `zone:${item.zone}`;
    case "out":
      return item.out ? `out:${item.outCount ?? "all"}` : "";
    case "exp":
      return item.exp ? `${item.exp}/${item.remind}` : "";
    case "tags":
      return item.tags.join("\n");
    default:
      return String(item[field] ?? "");
  }
}

function changedFields(a: LoanItem, b: LoanItem, notes: boolean): LoanField[] {
  return LOAN_FIELDS.filter(
    (field) => (field !== "notes" || notes) && valueOf(a, field) !== valueOf(b, field)
  );
}

function index(items: LoanItem[]): Map<string, LoanItem> {
  return new Map(items.map((item) => [item.id, item]));
}

function contentsOf(id: string, items: LoanItem[]): LoanItem[] {
  const result: LoanItem[] = [];
  const seen = new Set([id]);
  for (let level = [id]; level.length > 0; ) {
    const next = items.filter((i) => i.parent && level.includes(i.parent) && !seen.has(i.id));
    next.forEach((i) => seen.add(i.id));
    result.push(...next);
    level = next.map((i) => i.id);
  }
  return result;
}

function depth(item: LoanItem, byId: Map<string, LoanItem>): number {
  let n = 0;
  const seen = new Set([item.id]);
  for (let up = item.parent; up && !seen.has(up); up = byId.get(up)?.parent ?? null) {
    seen.add(up);
    n++;
  }
  return n;
}

export function loanChanges(
  sent: LoanPayload,
  returned: LoanItem[],
  // Everything of the loan the owner still has, wherever it is now.
  mine: LoanItem[],
  settled: ReadonlySet<string> = new Set()
): LoanChange[] {
  const sentById = index(sent.items);
  // A phone with an app older than barcodes says nothing about them: unchanged,
  // not removed.
  returned = returned.map((item) =>
    item.barcode === undefined ? { ...item, barcode: sentById.get(item.id)?.barcode } : item
  );
  const theirsById = index(returned);
  const mineById = index(mine);
  const changes: LoanChange[] = [];

  const itemOrder = [...returned].sort((a, b) => depth(a, theirsById) - depth(b, theirsById));
  const ticked = new Map<string, LoanItem[]>();

  for (const theirs of itemOrder) {
    const before = sentById.get(theirs.id);
    const now = mineById.get(theirs.id) ?? null;
    if (!before) {
      if (now) continue;
      changes.push({
        key: `item:${theirs.id}`,
        kind: "added",
        conflict: false,
        itemId: theirs.id,
        withIds: [],
        fields: [],
        sent: null,
        theirs,
        mine: null,
      });
      continue;
    }
    // Notes that weren't sent came back empty: only what was written since
    // counts, and it is compared to that empty note.
    const fields = changedFields(before, theirs, true);
    if (fields.length === 0) continue;
    if (!now) {
      // Deleted by the owner meanwhile. A tick alone isn't worth asking.
      if (fields.every((f) => f === "checked")) continue;
      changes.push({
        key: `item:${theirs.id}`,
        kind: "edited",
        conflict: true,
        itemId: theirs.id,
        withIds: [],
        fields,
        sent: before,
        theirs,
        mine: null,
      });
      continue;
    }
    const ownerFields = changedFields(before, now, sent.notes);
    // The same number on both phones is not the same change: two gone here and
    // two gone there make four.
    const bothCounted = fields.includes("qty") && ownerFields.includes("qty");
    const left = fields.filter(
      (f) =>
        (f === "notes" && !sent.notes) ||
        (f === "qty" && bothCounted) ||
        valueOf(theirs, f) !== valueOf(now, f)
    );
    if (left.length === 0) continue;
    // Ticks are the state of a moment: no one wants to settle them one by one.
    if (left.every((f) => f === "checked")) {
      const list = ticked.get(theirs.zone);
      if (list) list.push(theirs);
      else ticked.set(theirs.zone, [theirs]);
      continue;
    }
    const conflict = ownerFields.some((f) => f !== "checked");
    changes.push({
      key: `item:${theirs.id}`,
      kind: "edited",
      conflict,
      itemId: theirs.id,
      withIds: [],
      // In a conflict one whole version can be kept, so everything that differs shows.
      fields: conflict
        ? LOAN_FIELDS.filter((f) =>
            f === "notes" && !sent.notes
              ? left.includes("notes")
              : (f === "qty" && bothCounted) || valueOf(theirs, f) !== valueOf(now, f)
          )
        : left,
      sent: before,
      theirs,
      mine: now,
    });
  }

  // A group taken out (or put back) takes everything inside along: one card.
  const outOnly = new Map(
    changes
      .filter((c) => c.kind === "edited" && !c.conflict && c.fields.every((f) => f === "out"))
      .map((c) => [c.itemId, c])
  );
  const folded = new Set<string>();
  for (const change of outOnly.values()) {
    for (let up = change.theirs!.parent; up; up = theirsById.get(up)?.parent ?? null) {
      const group = changes.find((c) => c.itemId === up);
      if (!group || group.conflict || !group.fields.includes("out")) continue;
      if (group.theirs?.out !== change.theirs!.out) continue;
      group.withIds.push(change.itemId);
      folded.add(change.key);
      break;
    }
  }
  // Folded into one that is itself folded: hand it all to the outermost.
  for (const change of changes) {
    if (!folded.has(change.key) || change.withIds.length === 0) continue;
    const group = changes.find((c) => c.withIds.includes(change.itemId));
    group?.withIds.push(...change.withIds);
  }

  // Deleted. What was deleted inside a deleted group goes with it, unless the
  // owner changed that thing in the meantime.
  const gone = sent.items.filter((i) => !theirsById.has(i.id) && mineById.has(i.id));
  const goneIds = new Set(gone.map((i) => i.id));
  const ownerChanged = (item: LoanItem) =>
    changedFields(item, mineById.get(item.id)!, sent.notes).some((f) => f !== "checked");
  const covered = new Set<string>();
  const deletions: LoanChange[] = [];
  for (const item of [...gone].sort((a, b) => depth(a, sentById) - depth(b, sentById))) {
    if (covered.has(item.id)) continue;
    const conflict = ownerChanged(item);
    const inside = conflict
      ? []
      : contentsOf(item.id, sent.items).filter(
          (i) => goneIds.has(i.id) && !covered.has(i.id) && !ownerChanged(i)
        );
    inside.forEach((i) => covered.add(i.id));
    deletions.push({
      key: `item:${item.id}`,
      kind: "deleted",
      conflict,
      itemId: item.id,
      withIds: inside.map((i) => i.id),
      fields: [],
      sent: item,
      theirs: null,
      mine: mineById.get(item.id)!,
    });
  }

  const ticks = [...ticked].map(
    ([zone, items]): LoanChange => ({
      key: `checked:${zone}`,
      kind: "checked",
      conflict: false,
      itemId: items[0].id,
      withIds: items.slice(1).map((i) => i.id),
      fields: ["checked"],
      sent: sentById.get(items[0].id) ?? null,
      theirs: items[0],
      mine: mineById.get(items[0].id) ?? null,
    })
  );

  const all = [...changes.filter((c) => !folded.has(c.key)), ...deletions, ...ticks].filter(
    (c) => !settled.has(c.key)
  );
  return [...all.filter((c) => !c.conflict), ...all.filter((c) => c.conflict)];
}

// What the borrower changed since the location arrived, before giving it back.
export function countLoanChanges(sent: LoanPayload, current: LoanItem[]): number {
  return loanChanges(sent, current, sent.items).length;
}
