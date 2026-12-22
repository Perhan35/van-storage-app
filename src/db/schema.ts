export const MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS zones (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#4A90D9',
    geometry TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );`,
  `CREATE TABLE IF NOT EXISTS items (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    zone_id TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
    notes TEXT DEFAULT '',
    out_of_van INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );`,
  `CREATE INDEX IF NOT EXISTS idx_items_name ON items(name COLLATE NOCASE);`,
  `CREATE INDEX IF NOT EXISTS idx_items_zone ON items(zone_id);`,
  `CREATE INDEX IF NOT EXISTS idx_items_out_of_van ON items(out_of_van);`,
  `CREATE TABLE IF NOT EXISTS preferences (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS locations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    outline TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );`,
  // Things the user still needs for a season but doesn't own yet. Kept out of
  // `items` on purpose: an item always has a zone (zone_id is NOT NULL), and a
  // thing not yet bought has no place in the van. "Je l'ai" turns a row here
  // into a real item (see fulfillWantedItem).
  `CREATE TABLE IF NOT EXISTS wanted_items (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    season TEXT NOT NULL DEFAULT 'winter',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );`,
  // What kind of thing an item is (food, tools…), shared by every location.
  // name_key is the name without case or accents (see tagKey), so "Hygiène"
  // and "hygiene" can't both exist.
  `CREATE TABLE IF NOT EXISTS tags (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    name_key TEXT NOT NULL UNIQUE,
    color TEXT NOT NULL,
    icon TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );`,
  // Only the tags put on an item itself: those of the group it is stored in
  // are worked out when needed (see allTagsOf).
  `CREATE TABLE IF NOT EXISTS item_tags (
    item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (item_id, tag_id)
  );`,
  `CREATE INDEX IF NOT EXISTS idx_item_tags_tag ON item_tags(tag_id);`,
  // Locations lent to another phone, or borrowed from one (role: 'lent' or
  // 'borrowed'). A borrowed location is an ordinary row of `locations`: only
  // this table says whose it is. See db/loans.ts for what the JSON holds.
  `CREATE TABLE IF NOT EXISTS loans (
    id TEXT PRIMARY KEY,
    role TEXT NOT NULL,
    location_id TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    person TEXT NOT NULL,
    loan_key TEXT NOT NULL,
    sent TEXT NOT NULL,
    ids TEXT,
    created_tags TEXT,
    returned TEXT,
    review TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );`,
  `CREATE INDEX IF NOT EXISTS idx_loans_location ON loans(location_id);`,
];

// Column additions handled separately via PRAGMA table_info checks, since
// the web SQLite worker doesn't propagate "duplicate column" errors as
// catchable exceptions and crashes the worker on re-runs.
export const ITEM_COLUMNS_TO_ADD: { name: string; ddl: string }[] = [
  {
    name: "out_of_van",
    ddl: "ALTER TABLE items ADD COLUMN out_of_van INTEGER NOT NULL DEFAULT 0",
  },
  {
    name: "season",
    ddl: "ALTER TABLE items ADD COLUMN season TEXT NOT NULL DEFAULT 'none'",
  },
  {
    name: "checked",
    ddl: "ALTER TABLE items ADD COLUMN checked INTEGER NOT NULL DEFAULT 0",
  },
  {
    name: "expiration_date",
    ddl: "ALTER TABLE items ADD COLUMN expiration_date TEXT",
  },
  {
    name: "reminder_days",
    ddl: "ALTER TABLE items ADD COLUMN reminder_days INTEGER NOT NULL DEFAULT 7",
  },
  {
    // The item this one is stored inside (Trousse de toilette > Brosse à dent),
    // or null for an item sitting directly in its zone. At most MAX_ITEM_DEPTH
    // levels deep (see utils/itemTree). SET NULL is only a safety net: the app
    // always decides explicitly what happens to an item's contents when it is
    // deleted (see deleteItem in repository.ts).
    name: "parent_id",
    ddl: "ALTER TABLE items ADD COLUMN parent_id TEXT REFERENCES items(id) ON DELETE SET NULL",
  },
  {
    name: "quantity",
    ddl: "ALTER TABLE items ADD COLUMN quantity INTEGER NOT NULL DEFAULT 1",
  },
  {
    // Goes on the shopping list once quantity is down to this; null = not
    // tracked (see utils/shopping).
    name: "min_quantity",
    ddl: "ALTER TABLE items ADD COLUMN min_quantity INTEGER",
  },
  {
    // Put on the shopping list by hand, whatever its quantity.
    name: "to_buy",
    ddl: "ALTER TABLE items ADD COLUMN to_buy INTEGER NOT NULL DEFAULT 0",
  },
  {
    // How many of it are out, when only some are (2 of 5 gourdes). Null =
    // all of it, whenever out_of_van is 1: items taken out before this
    // column existed keep meaning "all out" without any rewrite. out_of_van
    // stays 1 as long as at least one is out (see utils/outOfVan).
    name: "out_count",
    ddl: "ALTER TABLE items ADD COLUMN out_count INTEGER",
  },
  {
    // The number of the product's barcode (see utils/barcode), or null. The
    // same product can be in two places, so it isn't unique.
    name: "barcode",
    ddl: "ALTER TABLE items ADD COLUMN barcode TEXT",
  },
];

export const LOCATION_COLUMNS_TO_ADD: { name: string; ddl: string }[] = [
  {
    // Pre-existing installs only ever hold the migrated default "Van" location,
    // so defaulting to the van icon keeps their look unchanged; new locations
    // always pass an explicit icon.
    name: "icon",
    ddl: "ALTER TABLE locations ADD COLUMN icon TEXT NOT NULL DEFAULT 'van-utility'",
  },
  {
    // Nullable JSON of per-side orientation inscriptions (front/rear/left/right).
    // Null on existing installs means "use the built-in defaults" (see
    // resolveLabelText in VanLayoutSVG), so the historical look is unchanged.
    name: "labels",
    ddl: "ALTER TABLE locations ADD COLUMN labels TEXT",
  },
];

export const ZONE_COLUMNS_TO_ADD: { name: string; ddl: string }[] = [
  {
    name: "fill_opacity",
    ddl: "ALTER TABLE zones ADD COLUMN fill_opacity REAL NOT NULL DEFAULT 0.4",
  },
  {
    name: "checklist",
    ddl: "ALTER TABLE zones ADD COLUMN checklist INTEGER NOT NULL DEFAULT 0",
  },
  {
    // Checklist zones only: its unchecked items go on the shopping list.
    name: "shop_unchecked",
    ddl: "ALTER TABLE zones ADD COLUMN shop_unchecked INTEGER NOT NULL DEFAULT 0",
  },
  {
    // Nullable: SQLite can't ADD COLUMN with a NOT NULL FK, and the value is
    // backfilled separately (see openAndMigrate) for zones that predate locations.
    name: "location_id",
    ddl: "ALTER TABLE zones ADD COLUMN location_id TEXT REFERENCES locations(id) ON DELETE CASCADE",
  },
];

// Indexes on columns that only exist once the *_COLUMNS_TO_ADD above have run
// (a fresh install's CREATE TABLE doesn't have them yet), so these run after
// that, not inside MIGRATIONS. IF NOT EXISTS makes them safe to re-run every
// launch.
export const POST_COLUMN_INDEXES: string[] = [
  // The hottest predicate in the app — every zone list, the locations join,
  // and the MAX(sort_order) lookup on insert — had no index at all.
  `CREATE INDEX IF NOT EXISTS idx_zones_location ON zones(location_id);`,
  `CREATE INDEX IF NOT EXISTS idx_items_expiration ON items(expiration_date);`,
  `CREATE INDEX IF NOT EXISTS idx_items_season ON items(season);`,
  `CREATE INDEX IF NOT EXISTS idx_items_parent ON items(parent_id);`,
  `CREATE INDEX IF NOT EXISTS idx_items_barcode ON items(barcode);`,
];
