import type { Tag } from "../db/database";
import { normalizeForSearch } from "./search";

// Everything about tags that needs neither the database nor the screen.

export const MAX_TAG_NAME = 24;
export const DEFAULT_TAG_COLOR = "#4A90D9";
export const DEFAULT_TAG_ICON = "tag-outline";

export type TagInput = { name: string; color: string; icon: string };

// The tags put on each item itself, in the user's order. An item without any
// has no entry.
export type ItemTags = ReadonlyMap<string, Tag[]>;

// One shared empty list, so a memoized row without tags never re-renders.
export const EMPTY_TAGS: Tag[] = [];

export const TAG_ICONS = [
  "tag-outline",
  "food-apple",
  "silverware-fork-knife",
  "cup",
  "water",
  "toothbrush",
  "shower",
  "medical-bag",
  "tshirt-crew",
  "tools",
  "lightning-bolt",
  "battery-charging",
  "flashlight",
  "gas-cylinder",
  "broom",
  "bed",
  "book-open-variant",
  "file-document-outline",
  "key-variant",
  "camera",
  "gamepad-variant",
  "hiking",
  "umbrella",
  "paw",
];

// What the app suggests the first time. `nameKey` is translated once, when the
// tag is created: after that its name is the user's own.
export const STARTER_TAGS: { nameKey: string; color: string; icon: string }[] = [
  { nameKey: "tags.starter_food", color: "#AED581", icon: "food-apple" },
  { nameKey: "tags.starter_drinks", color: "#4DB6AC", icon: "cup" },
  { nameKey: "tags.starter_hygiene", color: "#F48FB1", icon: "toothbrush" },
  { nameKey: "tags.starter_health", color: "#E57373", icon: "medical-bag" },
  { nameKey: "tags.starter_clothes", color: "#7986CB", icon: "tshirt-crew" },
  { nameKey: "tags.starter_tools", color: "#FF8A65", icon: "tools" },
  { nameKey: "tags.starter_electrical", color: "#FFD54F", icon: "lightning-bolt" },
  { nameKey: "tags.starter_cleaning", color: "#78909C", icon: "broom" },
  { nameKey: "tags.starter_leisure", color: "#BA68C8", icon: "gamepad-variant" },
  { nameKey: "tags.starter_documents", color: "#4A90D9", icon: "file-document-outline" },
];

// Two names that only differ by case or accents are the same tag.
export function tagKey(name: string): string {
  return normalizeForSearch(name);
}

export function findTagByName(tags: Tag[], name: string): Tag | undefined {
  const key = tagKey(name);
  return key ? tags.find((tag) => tag.name_key === key) : undefined;
}

// An item's place among the groups it sits in. Two levels up is all there can
// be (see MAX_ITEM_DEPTH).
export type TagOwner = { id: string; parent_id: string | null; grandparent_id?: string | null };

// The tags an item counts as having: its own, plus those of the groups it is
// stored in. Never copied onto it, so taking it out of the group drops them.
export function allTagsOf(item: TagOwner, itemTags: ItemTags): Tag[] {
  const own = itemTags.get(item.id) ?? EMPTY_TAGS;
  const inherited = [item.parent_id, item.grandparent_id].flatMap((id) =>
    id ? itemTags.get(id) ?? EMPTY_TAGS : EMPTY_TAGS
  );
  if (inherited.length === 0) return own;
  const byId = new Map([...own, ...inherited].map((tag) => [tag.id, tag]));
  return [...byId.values()].sort((a, b) => a.sort_order - b.sort_order);
}

// `untagged` excludes the rest. `all`: the item needs every chosen tag rather
// than any of them.
export type TagFilter = { tagIds: string[]; all: boolean; untagged: boolean };

export const NO_TAG_FILTER: TagFilter = { tagIds: [], all: false, untagged: false };

export function isTagFilterOn(filter: TagFilter): boolean {
  return filter.untagged || filter.tagIds.length > 0;
}

export function matchesTagFilter(tags: Tag[], filter: TagFilter): boolean {
  if (filter.untagged) return tags.length === 0;
  if (filter.tagIds.length === 0) return true;
  const has = (id: string) => tags.some((tag) => tag.id === id);
  return filter.all ? filter.tagIds.every(has) : filter.tagIds.some(has);
}

// Turns one tag on or off in a list of ids, always in the user's tag order:
// on then off again leaves the list exactly as it was.
export function toggleTagId(ids: string[], tagId: string, tags: Tag[]): string[] {
  const next = new Set(ids);
  if (!next.delete(tagId)) next.add(tagId);
  return tags.filter((tag) => next.has(tag.id)).map((tag) => tag.id);
}

// Items put under the first of their tags, in the user's tag order; those
// without any come last, under null.
export function groupByFirstTag<T extends TagOwner>(
  items: T[],
  itemTags: ItemTags
): { tag: Tag | null; items: T[] }[] {
  const groups = new Map<string | null, { tag: Tag | null; items: T[] }>();
  for (const item of items) {
    const tag = allTagsOf(item, itemTags)[0] ?? null;
    const group = groups.get(tag?.id ?? null);
    if (group) group.items.push(item);
    else groups.set(tag?.id ?? null, { tag, items: [item] });
  }
  const rank = (tag: Tag | null) => (tag ? tag.sort_order : Infinity);
  return [...groups.values()].sort((a, b) =>
    a.tag === b.tag ? 0 : rank(a.tag) < rank(b.tag) ? -1 : 1
  );
}
