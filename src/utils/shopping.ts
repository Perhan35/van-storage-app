import type { Item, Zone } from "../db/database";

export const MAX_QUANTITY = 9999;

function wholeNumber(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return null;
  return Math.min(MAX_QUANTITY, Math.floor(v));
}

export function sanitizeQuantity(v: unknown): number {
  return wholeNumber(v) ?? 1;
}

export function sanitizeMinQuantity(v: unknown): number | null {
  return wholeNumber(v);
}

// Null = all of it (see utils/outOfVan); 0 out makes no sense there either.
export function sanitizeOutCount(v: unknown): number | null {
  const n = wholeNumber(v);
  return n === null || n === 0 ? null : n;
}

// Why an item is on the shopping list:
// - unchecked: its zone sends whatever isn't checked there
// - low: no more than its own minimum is left
// - manual: the user put it there
export type ShopReason = "unchecked" | "low" | "manual";

// Null = nothing to buy. Mirrored in SQL by SHOPPING_FROM (db/repository):
// keep the two in step.
export function shopReason(
  item: Pick<Item, "quantity" | "min_quantity" | "to_buy" | "checked">,
  zone: Pick<Zone, "checklist" | "shop_unchecked">,
  hasContents: boolean
): ShopReason | null {
  if (zone.checklist && zone.shop_unchecked && !item.checked && !hasContents) return "unchecked";
  if (item.min_quantity !== null && item.quantity <= item.min_quantity) return "low";
  return item.to_buy ? "manual" : null;
}

// The i18n key and count that say it in words.
export function shopReasonText(
  reason: ShopReason,
  quantity: number
): { key: string; count?: number } {
  if (reason === "unchecked") return { key: "shop.reason_unchecked" };
  if (reason === "manual") return { key: "shop.reason_manual" };
  return quantity === 0 ? { key: "shop.reason_none" } : { key: "shop.reason_low", count: quantity };
}
