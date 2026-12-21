-- Weibo RSS Reader Phase 2 schema: Groups & Starred posts

CREATE TABLE IF NOT EXISTS groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_groups_sort
  ON groups (sort_order ASC, id ASC);

ALTER TABLE subscriptions ADD COLUMN group_id INTEGER;

CREATE INDEX IF NOT EXISTS idx_subscriptions_group_id
  ON subscriptions (group_id);

ALTER TABLE posts ADD COLUMN is_starred INTEGER NOT NULL DEFAULT 0;
ALTER TABLE posts ADD COLUMN starred_at INTEGER;

CREATE INDEX IF NOT EXISTS idx_posts_starred_published
  ON posts (is_starred, starred_at DESC, published_at DESC, id DESC);
