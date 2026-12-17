-- Game data, rebuilt from the AQWikiTools dataset (MIT, from AQW Wiki text, CC BY-SA 3.0).
-- The whole file is replaced on each data update; saved wiki pages live in cache.db instead.

CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE items (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  category TEXT NOT NULL,           -- wiki category, e.g. swords, helmets-hoods, classes
  description TEXT,
  price_kind TEXT,                  -- AC, GOLD, Drop, Merge, Quest, N/A, ...
  price TEXT,                       -- readable price, e.g. "12,013 gold"
  source TEXT, source_slug TEXT,    -- monster, quest or merge shop named by the price
  dmg_min INTEGER, dmg_max INTEGER,
  bonus_pct INTEGER, bonus_vs TEXT, -- e.g. 51 / All
  ac INTEGER NOT NULL DEFAULT 0, legend INTEGER NOT NULL DEFAULT 0, rare INTEGER NOT NULL DEFAULT 0,
  seasonal INTEGER NOT NULL DEFAULT 0, pseudo_rare INTEGER NOT NULL DEFAULT 0,
  special_offer INTEGER NOT NULL DEFAULT 0, hard_farm INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX items_slug ON items(slug);
CREATE INDEX items_name ON items(name COLLATE NOCASE);

-- What an item's own price lists as merge ingredients.
CREATE TABLE item_recipe (item_id INTEGER NOT NULL, name TEXT NOT NULL, slug TEXT, qty INTEGER NOT NULL);
CREATE INDEX item_recipe_item ON item_recipe(item_id);
CREATE INDEX item_recipe_slug ON item_recipe(slug);

CREATE TABLE quests (
  id INTEGER PRIMARY KEY,
  page TEXT NOT NULL, page_slug TEXT NOT NULL, anchor TEXT,
  name TEXT NOT NULL, description TEXT,
  location TEXT, location_slug TEXT, npc TEXT, npc_slug TEXT,
  requirements TEXT, gold INTEGER, exp INTEGER,
  daily INTEGER NOT NULL DEFAULT 0, member_only INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE quest_requires (quest_id INTEGER NOT NULL, name TEXT NOT NULL, slug TEXT, qty INTEGER NOT NULL, dropped_by TEXT);
CREATE INDEX quest_requires_q ON quest_requires(quest_id);
CREATE INDEX quest_requires_slug ON quest_requires(slug);
CREATE TABLE quest_rewards (quest_id INTEGER NOT NULL, name TEXT NOT NULL, slug TEXT, qty INTEGER NOT NULL, random INTEGER NOT NULL DEFAULT 0);
CREATE INDEX quest_rewards_q ON quest_rewards(quest_id);
CREATE INDEX quest_rewards_slug ON quest_rewards(slug);

CREATE TABLE locations (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL, map TEXT, join_cmd TEXT,
  room_limit INTEGER, description TEXT, rare INTEGER NOT NULL DEFAULT 0,
  monsters TEXT, npcs TEXT, shops TEXT, quests TEXT, access TEXT   -- JSON arrays
);
CREATE INDEX locations_slug ON locations(slug);

CREATE TABLE merge_shops (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL,
  npc TEXT, location TEXT, location_slug TEXT, rare INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE merge_items (
  shop_id INTEGER NOT NULL, tab TEXT, name TEXT NOT NULL, slug TEXT, cost_type TEXT,
  ingredients TEXT  -- JSON array of {name, slug, qty}
);
CREATE INDEX merge_items_slug ON merge_items(slug);
CREATE INDEX merge_items_shop ON merge_items(shop_id);

CREATE TABLE drop_rates (item TEXT PRIMARY KEY COLLATE NOCASE, tier TEXT, rate TEXT, note TEXT);

-- One search index over everything; kind says which table `ref` points into.
CREATE VIRTUAL TABLE search USING fts5(
  name, detail, kind UNINDEXED, ref UNINDEXED, slug UNINDEXED,
  tokenize = 'unicode61 remove_diacritics 2', prefix = '2 3'
);
