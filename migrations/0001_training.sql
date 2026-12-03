-- Mini AI Academy: durable training and custom-question storage.
-- Safe to apply to a D1 database that already has the examples table.
CREATE TABLE IF NOT EXISTS examples (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  topic TEXT,
  payload TEXT NOT NULL,
  quality_status TEXT NOT NULL DEFAULT 'reviewed-example'
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS training_examples (
  id TEXT PRIMARY KEY,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  topic TEXT NOT NULL,
  difficulty TEXT NOT NULL,
  payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_training_examples_topic ON training_examples(topic);
CREATE INDEX IF NOT EXISTS idx_training_examples_created ON training_examples(created_at);

CREATE TABLE IF NOT EXISTS custom_questions (
  id TEXT PRIMARY KEY,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  topic TEXT NOT NULL,
  difficulty TEXT NOT NULL,
  prompt TEXT NOT NULL,
  reference_answer TEXT NOT NULL,
  rubric TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS training_runs (
  id TEXT PRIMARY KEY,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  base_model TEXT NOT NULL,
  dataset_count INTEGER NOT NULL,
  status TEXT NOT NULL,
  report TEXT
);
