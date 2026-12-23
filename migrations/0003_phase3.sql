-- Weibo RSS Reader Phase 3 indexes: filtering & auto-cleanup

CREATE INDEX IF NOT EXISTS idx_posts_retweet_published
  ON posts (is_retweet, published_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_posts_cleanup
  ON posts (is_read, is_starred, published_at);
