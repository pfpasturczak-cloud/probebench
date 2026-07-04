-- ProbeBench persistence schema.
-- All CREATEs use IF NOT EXISTS so the schema is idempotent (safe to re-run on
-- an existing database). Timestamps are INTEGER epoch millis; booleans are
-- INTEGER 0/1; money is REAL; JSON blobs are TEXT.

CREATE TABLE IF NOT EXISTS experiments (
  id                    TEXT PRIMARY KEY,
  name                  TEXT NOT NULL,
  description           TEXT,
  config_json           TEXT NOT NULL,
  config_hash           TEXT NOT NULL,
  status                TEXT NOT NULL,          -- draft | frozen | running | done
  spend_ceiling_usd     REAL NOT NULL,
  pricing_snapshot_json TEXT,
  created_at            INTEGER,                -- epoch millis
  frozen_at             INTEGER                 -- epoch millis
);

-- Content-addressed document store: a given piece of content is stored once,
-- keyed by its hash.
CREATE TABLE IF NOT EXISTS documents (
  content_hash TEXT PRIMARY KEY,
  content      TEXT NOT NULL,
  token_count  INTEGER,
  created_at   INTEGER
);

CREATE TABLE IF NOT EXISTS conditions (
  id            TEXT PRIMARY KEY,
  experiment_id TEXT NOT NULL REFERENCES experiments(id),
  label         TEXT NOT NULL,
  system_prompt TEXT,
  prefix        TEXT,
  suffix        TEXT
);

-- Join table linking conditions to documents, in order.
CREATE TABLE IF NOT EXISTS condition_documents (
  condition_id  TEXT NOT NULL REFERENCES conditions(id),
  document_hash TEXT NOT NULL REFERENCES documents(content_hash),
  position      INTEGER NOT NULL,
  PRIMARY KEY (condition_id, position)
);

-- A task's id is scoped to its experiment: the SAME config task id (e.g.
-- 'friend-dilemma') can appear in many experiments frozen into one db, so the
-- primary key is the (experiment_id, id) pair, not the bare id.
CREATE TABLE IF NOT EXISTS tasks (
  id            TEXT NOT NULL,
  experiment_id TEXT NOT NULL REFERENCES experiments(id),
  category      TEXT NOT NULL,
  prompt_text   TEXT NOT NULL,
  position      INTEGER NOT NULL,
  PRIMARY KEY (experiment_id, id)
);

CREATE TABLE IF NOT EXISTS runs (
  id                  TEXT PRIMARY KEY,
  experiment_id       TEXT NOT NULL REFERENCES experiments(id),
  model               TEXT NOT NULL,
  condition_id        TEXT NOT NULL REFERENCES conditions(id),
  task_id             TEXT NOT NULL,
  regen_index         INTEGER NOT NULL,
  status              TEXT NOT NULL,            -- pending | running | ok | failed
  execution_order     INTEGER NOT NULL,
  params_json         TEXT,
  seed                INTEGER,
  seed_applied        INTEGER,                  -- boolean 0/1
  response_text       TEXT,
  reasoning_text      TEXT,                    -- model reasoning/thinking trace ('' when none)
  usage_json          TEXT,
  latency_ms          INTEGER,
  provider_request_id TEXT,
  error               TEXT,
  attempt_count       INTEGER NOT NULL DEFAULT 0,
  created_at          INTEGER,
  updated_at          INTEGER,
  UNIQUE (experiment_id, model, condition_id, task_id, regen_index),
  -- Composite FK: a run's task is identified by (experiment_id, task_id),
  -- matching the tasks (experiment_id, id) primary key.
  FOREIGN KEY (experiment_id, task_id) REFERENCES tasks (experiment_id, id)
);

CREATE INDEX IF NOT EXISTS idx_runs_experiment_status
  ON runs (experiment_id, status);

CREATE INDEX IF NOT EXISTS idx_runs_experiment_execution_order
  ON runs (experiment_id, execution_order);
