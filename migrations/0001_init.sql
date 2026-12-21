-- Weibo RSS Reader Phase 1 schema for Cloudflare D1

CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  weibo_uid TEXT NOT NULL UNIQUE,
  container_id TEXT,
  screen_name TEXT NOT NULL,
  avatar_url TEXT,
  description TEXT,
  verified INTEGER NOT NULL DEFAULT 0,
  verified_reason TEXT,
  followers_count TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'error')),
  last_fetched_at INTEGER,
  last_post_id TEXT,
  consecutive_errors INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_status_fetched
  ON subscriptions (status, last_fetched_at);

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mid TEXT NOT NULL UNIQUE,
  bid TEXT,
  weibo_uid TEXT NOT NULL,
  published_at INTEGER NOT NULL,
  text_html TEXT NOT NULL,
  text_plain TEXT NOT NULL,
  is_long_text INTEGER NOT NULL DEFAULT 0,
  is_top INTEGER NOT NULL DEFAULT 0,
  is_retweet INTEGER NOT NULL DEFAULT 0,
  retweeted_json TEXT,
  media_json TEXT NOT NULL DEFAULT '[]',
  page_info_json TEXT,
  source_client TEXT,
  reposts_count INTEGER NOT NULL DEFAULT 0,
  comments_count INTEGER NOT NULL DEFAULT 0,
  attitudes_count INTEGER NOT NULL DEFAULT 0,
  is_read INTEGER NOT NULL DEFAULT 0,
  read_at INTEGER,
  fetched_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_posts_published
  ON posts (published_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_posts_uid_published
  ON posts (weibo_uid, published_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_posts_read_published
  ON posts (is_read, published_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_posts_uid_read
  ON posts (weibo_uid, is_read);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trigger_type TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  finished_at INTEGER NOT NULL,
  checked_count INTEGER NOT NULL DEFAULT 0,
  new_posts_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  error_summary TEXT
);

CREATE INDEX IF NOT EXISTS idx_sync_logs_started
  ON sync_logs (started_at DESC);
