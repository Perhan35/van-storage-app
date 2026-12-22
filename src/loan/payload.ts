import { deflateSync, inflateSync, strFromU8, strToU8 } from "fflate";
import type { LocationLabels, Season, Zone } from "../db/database";
import type { Outline } from "../db/templates";
import { normalizeBarcode } from "../utils/barcode";
import { sanitizeHex, DEFAULT_ZONE_COLOR } from "../utils/color";
import { sanitizeReminderDays } from "../utils/reminder";
import { sanitizeMinQuantity, sanitizeOutCount, sanitizeQuantity } from "../utils/shopping";
import { DEFAULT_TAG_COLOR, DEFAULT_TAG_ICON, MAX_TAG_NAME, tagKey } from "../utils/tags";

// What travels between two phones when a location is lent, and when it comes
// back. Nothing here touches the database or Bluetooth.
//
// Ids are short and local to the loan ("z0", "i12"): a fresh install seeds its
// van with zone ids that are the same on every phone, so the real ones can't
// be reused on another phone. They also say nothing about what was left out.

export const PAYLOAD_VERSION = 1;
const MAX_NAME = 200;
const MAX_NOTES = 20000;
const MAX_ROWS = 20000;
// Far above any real inventory: 646 items with notes make 60 KB.
const MAX_INFLATED = 20 * 1024 * 1024;

export type LoanZone = {
  id: string;
  name: string;
  color: string;
  geometry: Zone["geometry"];
  opacity: number;
  checklist: number;
  shop: number;
};

export type LoanItem = {
  id: string;
  zone: string;
  parent: string | null;
  name: string;
  notes: string;
  season: Season;
  qty: number;
  min: number | null;
  buy: number;
  out: number;
  outCount: number | null;
  checked: number;
  exp: string | null;
  remind: number;
  // Keys of `tags` below, sorted.
  tags: string[];
  // Missing, not null, from a phone with an app older than barcodes (see
  // loanChanges).
  barcode?: string | null;
};

export type LoanTag = { key: string; name: string; color: string; icon: string };

export type LoanPayload = {
  v: number;
  loanId: string;
  // The first name of whoever sends it.
  from: string;
  // False: the notes were left out, and the empty ones mean nothing.
  notes: boolean;
  location: { name: string; icon: string; outline: Outline; labels?: LocationLabels };
  zones: LoanZone[];
  items: LoanItem[];
  tags: LoanTag[];
};

export class LoanPayloadError extends Error {}

export function packPayload(payload: LoanPayload): Uint8Array {
  return deflateSync(strToU8(JSON.stringify(payload)), { level: 9 });
}

export function unpackPayload(bytes: Uint8Array): LoanPayload {
  let raw: unknown;
  try {
    const inflated = inflateSync(bytes);
    if (inflated.length > MAX_INFLATED) throw new Error("too large");
    raw = JSON.parse(strFromU8(inflated));
  } catch {
    throw new LoanPayloadError("Unreadable payload");
  }
  return parsePayload(raw);
}

type Raw = Record<string, unknown>;

function isRaw(v: unknown): v is Raw {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function text(v: unknown, max: number): string {
  return typeof v === "string" ? v.slice(0, max) : "";
}

function flag(v: unknown): number {
  return v ? 1 : 0;
}

function rows(v: unknown): Raw[] {
  if (!Array.isArray(v) || v.length > MAX_ROWS) throw new LoanPayloadError("Bad list");
  return v.filter(isRaw);
}

function finite(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function parseOutline(v: unknown): Outline {
  if (!isRaw(v) || !finite(v.w) || !finite(v.h) || v.w <= 0 || v.h <= 0) {
    throw new LoanPayloadError("Bad outline");
  }
  if (!Array.isArray(v.points) || v.points.length < 3 || v.points.length > 1000) {
    throw new LoanPayloadError("Bad outline");
  }
  if (!v.points.every((p) => isRaw(p) && finite(p.x) && finite(p.y))) {
    throw new LoanPayloadError("Bad outline");
  }
  return v as unknown as Outline;
}

function parseGeometry(v: unknown): Zone["geometry"] {
  if (!isRaw(v) || !finite(v.x) || !finite(v.y) || !finite(v.w) || !finite(v.h)) {
    throw new LoanPayloadError("Bad geometry");
  }
  return { type: "rect", x: v.x, y: v.y, w: v.w, h: v.h };
}

// Checks everything that came from the other phone: a bad value is replaced by
// a harmless one, a bad structure refuses the whole thing.
export function parsePayload(raw: unknown): LoanPayload {
  if (!isRaw(raw) || raw.v !== PAYLOAD_VERSION) throw new LoanPayloadError("Unknown version");
  if (typeof raw.loanId !== "string" || !/^[0-9a-f]{16,64}$/.test(raw.loanId)) {
    throw new LoanPayloadError("Bad loan id");
  }
  if (!isRaw(raw.location)) throw new LoanPayloadError("No location");

  const tags: LoanTag[] = [];
  const tagKeys = new Set<string>();
  for (const tag of rows(raw.tags)) {
    const name = text(tag.name, MAX_TAG_NAME).trim();
    const key = tagKey(name);
    if (!key || tagKeys.has(key)) continue;
    tagKeys.add(key);
    tags.push({
      key,
      name,
      color: sanitizeHex(tag.color as string, DEFAULT_TAG_COLOR),
      icon: text(tag.icon, 60) || DEFAULT_TAG_ICON,
    });
  }

  const zoneIds = new Set<string>();
  const zones = rows(raw.zones).map((zone): LoanZone => {
    const id = text(zone.id, 80);
    if (!/^z\d+$/.test(id) || zoneIds.has(id)) throw new LoanPayloadError("Bad zone id");
    zoneIds.add(id);
    return {
      id,
      name: text(zone.name, MAX_NAME),
      color: sanitizeHex(zone.color as string, DEFAULT_ZONE_COLOR),
      geometry: parseGeometry(zone.geometry),
      opacity: finite(zone.opacity) && zone.opacity >= 0 && zone.opacity <= 1 ? zone.opacity : 0.4,
      checklist: flag(zone.checklist),
      shop: flag(zone.shop),
    };
  });

  const items: LoanItem[] = [];
  const byId = new Map<string, LoanItem>();
  for (const item of rows(raw.items)) {
    const id = text(item.id, 80);
    const zone = text(item.zone, 80);
    // "+…" is something the borrower added. Nothing else may be named, or a
    // payload could point at any row of the phone it arrives on.
    if (!/^(i\d+|\+.+)$/.test(id) || byId.has(id) || !zoneIds.has(zone)) throw new LoanPayloadError("Bad item");
    const season = item.season === "summer" || item.season === "winter" ? item.season : "none";
    const parsed: LoanItem = {
      id,
      zone,
      parent: typeof item.parent === "string" ? item.parent : null,
      name: text(item.name, MAX_NAME),
      notes: text(item.notes, MAX_NOTES),
      season,
      qty: sanitizeQuantity(item.qty),
      min: sanitizeMinQuantity(item.min),
      buy: flag(item.buy),
      out: flag(item.out),
      outCount: item.out ? sanitizeOutCount(item.outCount) : null,
      checked: flag(item.checked),
      exp: typeof item.exp === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.exp) ? item.exp : null,
      remind: sanitizeReminderDays(item.remind),
      tags: Array.isArray(item.tags)
        ? [...new Set(item.tags.filter((k): k is string => tagKeys.has(k as string)))].sort()
        : [],
      barcode: item.barcode === undefined ? undefined : normalizeBarcode(item.barcode),
    };
    byId.set(id, parsed);
    items.push(parsed);
  }
  // A parent that is missing, elsewhere, or in a loop: straight in the zone.
  for (const item of items) {
    const seen = new Set([item.id]);
    let up = item.parent;
    while (up) {
      const parent = byId.get(up);
      if (!parent || seen.has(up) || parent.zone !== item.zone) {
        item.parent = null;
        break;
      }
      seen.add(up);
      up = parent.parent;
    }
  }

  const location = raw.location;
  return {
    v: PAYLOAD_VERSION,
    loanId: raw.loanId,
    from: text(raw.from, 60),
    notes: raw.notes === true,
    location: {
      name: text(location.name, MAX_NAME),
      icon: text(location.icon, 60),
      outline: parseOutline(location.outline),
      labels: isRaw(location.labels) ? (location.labels as LocationLabels) : undefined,
    },
    zones,
    items,
    tags,
  };
}
