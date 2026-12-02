CREATE TABLE IF NOT EXISTS upload_jobs (
  seq INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE, sha256 TEXT NOT NULL UNIQUE,
  filename TEXT NOT NULL, source TEXT, created TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('ready','invalid','queued','staging','rebuild','complete','failed','cancelled')),
  summary TEXT NOT NULL, cursor INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL,
  failure TEXT, batch INTEGER REFERENCES import_batches(id)
);
CREATE TABLE IF NOT EXISTS upload_originals (
  id TEXT PRIMARY KEY REFERENCES upload_jobs(id), bytes BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS upload_staged_orders (
  id TEXT NOT NULL REFERENCES upload_jobs(id), position INTEGER NOT NULL,
  payload TEXT NOT NULL, PRIMARY KEY (id,position)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS upload_jobs_status_seq ON upload_jobs (status,seq);
