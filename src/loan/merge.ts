import { MAX_QUANTITY } from "../utils/shopping";
import { LOAN_FIELDS, LoanChange, LoanField, valueOf } from "./diff";
import type { LoanItem } from "./payload";

// Something changed on both phones, with both changes kept. Pure: what the
// review shows and what is written come from the same calculation.

export type LoanMerge = {
  // Where both changed the same thing and it can't be both.
  picks: Partial<Record<LoanField, "mine" | "theirs">>;
  // The note as the owner wants it. Missing: both notes, one below the other.
  notes?: string;
  // The tags to keep. Missing: what `mergeLoanItem` suggests.
  tags?: string[];
};

export type MergedItem = {
  item: LoanItem;
  // What differs from what the owner has now: all there is to write.
  fields: LoanField[];
  // To be picked by the owner. Until then, the owner's own value stands.
  asked: LoanField[];
  // Both wrote in the note: what there is to start from.
  notes: { mine: string; theirs: string; both: string } | null;
  // The two versions don't have the same tags: all there is to choose from.
  tags: string[] | null;
  // False when it would only be one of the two versions again.
  useful: boolean;
};

// The owner's, then what only the other one has. Lines they share, often the
// note as it was sent, are not said twice.
function bothNotes(mine: string, theirs: string): string {
  const known = new Set(mine.split("\n").map((line) => line.trim()));
  const added = theirs.split("\n").filter((line) => line.trim() && !known.has(line.trim()));
  return [mine, ...added].filter(Boolean).join("\n");
}

// Null when there is nothing to put together: one of them deleted it.
export function mergeLoanItem(
  { sent, mine, theirs, fields }: Pick<LoanChange, "sent" | "mine" | "theirs" | "fields">,
  notesSent: boolean,
  merge: LoanMerge = { picks: {} }
): MergedItem | null {
  if (!sent || !mine || !theirs) return null;
  const item: LoanItem = { ...mine };
  const asked: LoanField[] = [];
  let notes: MergedItem["notes"] = null;
  let tags: MergedItem["tags"] = null;

  const take = (field: LoanField) => {
    switch (field) {
      case "place":
        item.zone = theirs.zone;
        item.parent = theirs.parent;
        return;
      case "out":
        item.out = theirs.out;
        item.outCount = theirs.outCount;
        return;
      case "exp":
        item.exp = theirs.exp;
        item.remind = theirs.remind;
        return;
      default:
        Object.assign(item, { [field]: theirs[field] });
    }
  };

  for (const field of fields) {
    // The borrower never saw the owner's note: theirs goes below it.
    if (field === "notes" && !notesSent) {
      item.notes = [mine.notes, theirs.notes].filter(Boolean).join("\n");
      continue;
    }
    // Always the owner's choice, even when only one of them changed the tags.
    // Suggested: added by either stays, removed by either goes.
    if (field === "tags") {
      tags = [...new Set([...mine.tags, ...theirs.tags])].sort();
      item.tags = tags.filter((tag) =>
        merge.tags
          ? merge.tags.includes(tag)
          : !sent.tags.includes(tag) || (mine.tags.includes(tag) && theirs.tags.includes(tag))
      );
      continue;
    }
    if (valueOf(theirs, field) === valueOf(sent, field)) continue;
    if (valueOf(mine, field) === valueOf(sent, field)) {
      take(field);
      continue;
    }
    if (field === "qty") {
      // 10, two gone here and three gone there: 5 left.
      item.qty = Math.min(MAX_QUANTITY, Math.max(0, mine.qty + theirs.qty - sent.qty));
    } else if (field === "notes") {
      notes = { mine: mine.notes, theirs: theirs.notes, both: bothNotes(mine.notes, theirs.notes) };
      item.notes = merge.notes ?? notes.both;
    } else {
      asked.push(field);
      if (merge.picks[field] === "theirs") take(field);
    }
  }
  // As many out as there are left: all of it is.
  if (item.outCount !== null && item.outCount >= item.qty) item.outCount = null;

  const written = LOAN_FIELDS.filter((f) => valueOf(item, f) !== valueOf(mine, f));
  // Keeping the other version adds their note to the owner's too.
  const likeTheirs = fields.every(
    (f) => (f === "notes" && !notesSent) || valueOf(item, f) === valueOf(theirs, f)
  );
  return {
    item,
    fields: written,
    asked,
    notes,
    tags,
    useful:
      notes !== null ||
      tags !== null ||
      (asked.length > 0 ? fields.length > 1 : written.length > 0 && !likeTheirs),
  };
}
