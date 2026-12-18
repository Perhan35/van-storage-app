import { MAX_TAG_NAME } from "./tags";
import { normalizeForSearch } from "./search";

// Before tags existed, the only way to sort items by type was to start their
// names the same way: "FOOD: Riz", "FOOD - Pâtes". This finds those beginnings
// so they can become tags.

export type PrefixedItem = { id: string; from: string; to: string };

export type PrefixGroup = {
  // Normalized, so "Food" and "FOOD" are one group.
  key: string;
  // As most often written.
  prefix: string;
  items: PrefixedItem[];
  // False when it may well be part of the names ("Câble - USB-C").
  likely: boolean;
};

const MIN_ITEMS = 2;
const MAX_PREFIX_WORDS = 3;
// The text up to the first ":" or the first dash with a space on both sides.
const PREFIX = /^\s*([^:]*?)\s*(:|\s[-–—]\s)\s*(.+)$/;

export function findNamePrefixes(items: { id: string; name: string }[]): PrefixGroup[] {
  const groups = new Map<
    string,
    { spellings: Map<string, number>; items: PrefixedItem[]; colon: boolean }
  >();
  for (const { id, name } of items) {
    const match = PREFIX.exec(name);
    if (!match) continue;
    const [, prefix, separator, rest] = match;
    const key = normalizeForSearch(prefix);
    if (
      !/\p{L}/u.test(prefix) ||
      prefix.length > MAX_TAG_NAME ||
      key.split(" ").length > MAX_PREFIX_WORDS
    ) {
      continue;
    }
    let group = groups.get(key);
    if (!group) {
      group = { spellings: new Map(), items: [], colon: false };
      groups.set(key, group);
    }
    group.spellings.set(prefix, (group.spellings.get(prefix) ?? 0) + 1);
    group.items.push({ id, from: name, to: rest.trim() });
    if (separator === ":") group.colon = true;
  }
  return [...groups.entries()]
    .filter(([, group]) => group.items.length >= MIN_ITEMS)
    .map(([key, group]) => {
      const prefix = [...group.spellings.entries()].sort((a, b) => b[1] - a[1])[0][0];
      const shouted = prefix.length > 1 && prefix === prefix.toUpperCase();
      return { key, prefix, items: group.items, likely: group.colon || shouted };
    })
    .sort((a, b) => Number(b.likely) - Number(a.likely) || b.items.length - a.items.length);
}

// "FOOD" → "Food": the name of a tag made from a prefix.
export function prefixToTagName(prefix: string): string {
  const lower = prefix === prefix.toUpperCase() ? prefix.toLowerCase() : prefix;
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}
