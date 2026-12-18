import type { Item } from "../db/database";

type OutFields = Pick<Item, "out_of_van" | "out_count" | "quantity">;

// How many of it are out of the van. out_count is only set when some, not
// all, are out; a quantity lowered below it since means they all are.
export function outCountOf(item: OutFields): number {
  if (!item.out_of_van) return 0;
  const all = Math.max(1, item.quantity);
  return item.out_count === null ? all : Math.min(all, Math.max(1, item.out_count));
}

// "2 of 5 out": some are out, some are still in.
export function isPartlyOut(item: OutFields): boolean {
  return !!item.out_of_van && outCountOf(item) < item.quantity;
}

// What a tap on "sortir" / "remettre" does to this item:
// - out / back: moves all of it, no question
// - ask-out / ask-back: asks how many first, up to `max`
// Something with things stored inside always moves whole: what is inside
// can't follow only part of it.
export type OutOfVanMove =
  | { kind: "out" }
  | { kind: "back" }
  | { kind: "ask-out"; max: number }
  | { kind: "ask-back"; max: number };

export function outOfVanMove(item: OutFields, hasContents: boolean): OutOfVanMove {
  if (item.out_of_van) {
    const out = outCountOf(item);
    return out > 1 && !hasContents ? { kind: "ask-back", max: out } : { kind: "back" };
  }
  return item.quantity > 1 && !hasContents
    ? { kind: "ask-out", max: item.quantity }
    : { kind: "out" };
}

// Rows show "2 sortis sur 5" with one segment per piece once something of a
// several-piece item is out, all of it included (5 grey segments).
export function showsOutPieces(item: OutFields): boolean {
  return !!item.out_of_van && item.quantity > 1;
}
