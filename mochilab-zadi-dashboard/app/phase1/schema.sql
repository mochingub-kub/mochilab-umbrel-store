PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS import_batches (
  id INTEGER PRIMARY KEY, sha256 TEXT UNIQUE NOT NULL, source TEXT NOT NULL, filename TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS source_orders (
  id INTEGER PRIMARY KEY, source TEXT NOT NULL, channel TEXT NOT NULL, order_id TEXT NOT NULL,
  day TEXT NOT NULL, batch INTEGER NOT NULL REFERENCES import_batches(id), metadata TEXT NOT NULL,
  UNIQUE(source,channel,order_id)
);
CREATE TABLE IF NOT EXISTS source_lines (
  order_id INTEGER NOT NULL REFERENCES source_orders(id), position INTEGER NOT NULL, payload TEXT NOT NULL,
  PRIMARY KEY(order_id,position)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS rules_history (revision INTEGER PRIMARY KEY, payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS rules (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1), revision INTEGER NOT NULL REFERENCES rules_history(revision)
);
CREATE TABLE IF NOT EXISTS sku_catalog (sku TEXT PRIMARY KEY, payload TEXT NOT NULL);
-- Keep the engine facts for exact legacy report parity and preservation of Archive history.
CREATE TABLE IF NOT EXISTS archive_state (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1), cutoff TEXT NOT NULL, revision TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS report_facts (
  origin TEXT NOT NULL CHECK(origin IN ('archive','live')), day TEXT NOT NULL, channel TEXT NOT NULL,
  ordinal INTEGER NOT NULL, revision INTEGER NOT NULL, kind TEXT NOT NULL, fact_key TEXT NOT NULL, payload TEXT NOT NULL,
  PRIMARY KEY(origin,day,ordinal)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS sales_day_channel (
  day TEXT NOT NULL, channel TEXT NOT NULL, sales INTEGER NOT NULL, orders INTEGER NOT NULL, units INTEGER NOT NULL,
  reported INTEGER NOT NULL, gross INTEGER NOT NULL, cancelled INTEGER NOT NULL, commercial INTEGER NOT NULL,
  issues INTEGER NOT NULL, returns INTEGER NOT NULL, unknown_sku INTEGER NOT NULL, missing_zort INTEGER NOT NULL,
  baskets TEXT NOT NULL, qa TEXT NOT NULL, PRIMARY KEY(day,channel)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS sales_day_channel_sku (
  day TEXT NOT NULL, channel TEXT NOT NULL, sku TEXT NOT NULL, product TEXT NOT NULL,
  sales INTEGER NOT NULL, units INTEGER NOT NULL, orders INTEGER NOT NULL, PRIMARY KEY(day,channel,sku)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS order_value_day (
  day TEXT NOT NULL, channel TEXT NOT NULL, value INTEGER NOT NULL, orders INTEGER NOT NULL,
  PRIMARY KEY(day,channel,value)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS order_status_observations (
  order_id INTEGER NOT NULL REFERENCES source_orders(id), batch INTEGER NOT NULL REFERENCES import_batches(id),
  status TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY(order_id,batch)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS import_field_revisions (
  batch INTEGER PRIMARY KEY REFERENCES import_batches(id), revision INTEGER NOT NULL REFERENCES rules_history(revision)
);
CREATE INDEX IF NOT EXISTS report_order_filters ON report_facts(kind,day,channel);

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  channel TEXT NOT NULL,
  start_day TEXT NOT NULL,
  end_day TEXT NOT NULL CHECK(end_day>=start_day),
  notes TEXT NOT NULL DEFAULT '',
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT
);
CREATE TABLE IF NOT EXISTS campaign_skus (
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  sku TEXT NOT NULL,
  PRIMARY KEY(campaign_id,sku)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS campaign_date_range ON campaigns(start_day,end_day,channel);
