import type {
  GroupDto,
  MediaItem,
  PageInfo,
  PostDto,
  RetweetedPost,
  SubscriptionDto,
  SyncLogDto,
} from "../../shared/types";

export interface UpsertSubscriptionInput {
  weiboUid: string;
  groupId?: number | null;
  containerId: string | null;
  screenName: string;
  avatarUrl: string | null;
  description: string | null;
  verified: boolean;
  verifiedReason: string | null;
  followersCount: string | null;
}

export interface NewPostRecord {
  mid: string;
  bid: string | null;
  weiboUid: string;
  publishedAt: number;
  textHtml: string;
  textPlain: string;
  isLongText: boolean;
  isTop: boolean;
  isRetweet: boolean;
  retweeted: RetweetedPost | null;
  media: MediaItem[];
  pageInfo: PageInfo | null;
  sourceClient: string | null;
  repostsCount: number;
  commentsCount: number;
  attitudesCount: number;
}

interface GroupRow {
  id: number;
  name: string;
  sort_order: number;
  created_at: number;
  updated_at: number;
}

interface SubscriptionRow {
  id: number;
  weibo_uid: string;
  group_id: number | null;
  container_id: string | null;
  screen_name: string;
  avatar_url: string | null;
  description: string | null;
  verified: number;
  verified_reason: string | null;
  followers_count: string | null;
  status: "active" | "paused" | "error";
  last_fetched_at: number | null;
  last_post_id: string | null;
  consecutive_errors: number;
  last_error: string | null;
  created_at: number;
  updated_at: number;
  unread_count?: number;
  total_count?: number;
}

interface PostJoinRow {
  id: number;
  mid: string;
  bid: string | null;
  weibo_uid: string;
  published_at: number;
  text_html: string;
  text_plain: string;
  is_long_text: number;
  is_top: number;
  is_retweet: number;
  retweeted_json: string | null;
  media_json: string;
  page_info_json: string | null;
  source_client: string | null;
  reposts_count: number;
  comments_count: number;
  attitudes_count: number;
  is_read: number;
  read_at: number | null;
  is_starred: number;
  starred_at: number | null;
  fetched_at: number;
  screen_name: string | null;
  avatar_url: string | null;
  verified: number | null;
  verified_reason: string | null;
}

interface SyncLogRow {
  id: number;
  trigger_type: string;
  started_at: number;
  finished_at: number;
  checked_count: number;
  new_posts_count: number;
  failed_count: number;
  error_summary: string | null;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapGroupRow(
  row: GroupRow,
  subscriptionCount = 0,
  unreadCount = 0
): GroupDto {
  return {
    id: row.id,
    name: row.name,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    subscriptionCount,
    unreadCount,
  };
}

function mapSubscriptionRow(row: SubscriptionRow): SubscriptionDto {
  return {
    id: row.id,
    weiboUid: row.weibo_uid,
    groupId: row.group_id ?? null,
    containerId: row.container_id,
    screenName: row.screen_name,
    avatarUrl: row.avatar_url,
    description: row.description,
    verified: row.verified === 1,
    verifiedReason: row.verified_reason,
    followersCount: row.followers_count,
    status: row.status,
    lastFetchedAt: row.last_fetched_at,
    lastPostId: row.last_post_id,
    consecutiveErrors: row.consecutive_errors,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    unreadCount: Number(row.unread_count ?? 0),
    totalCount: Number(row.total_count ?? 0),
  };
}

function buildOriginalUrl(weiboUid: string, bid: string | null, mid: string): string {
  if (bid) return `https://weibo.com/${weiboUid}/${bid}`;
  return `https://m.weibo.cn/detail/${mid}`;
}

function mapPostRow(row: PostJoinRow): PostDto {
  return {
    id: row.id,
    mid: row.mid,
    bid: row.bid,
    weiboUid: row.weibo_uid,
    screenName: row.screen_name ?? `用户 ${row.weibo_uid}`,
    avatarUrl: row.avatar_url ?? null,
    verified: row.verified === 1,
    verifiedReason: row.verified_reason ?? null,
    publishedAt: row.published_at,
    textHtml: row.text_html,
    textPlain: row.text_plain,
    isLongText: row.is_long_text === 1,
    isTop: row.is_top === 1,
    isRetweet: row.is_retweet === 1,
    retweeted: safeJsonParse<RetweetedPost | null>(row.retweeted_json, null),
    media: safeJsonParse<MediaItem[]>(row.media_json, []),
    pageInfo: safeJsonParse<PageInfo | null>(row.page_info_json, null),
    sourceClient: row.source_client,
    repostsCount: row.reposts_count,
    commentsCount: row.comments_count,
    attitudesCount: row.attitudes_count,
    isRead: row.is_read === 1,
    readAt: row.read_at,
    isStarred: row.is_starred === 1,
    starredAt: row.starred_at ?? null,
    fetchedAt: row.fetched_at,
    originalUrl: buildOriginalUrl(row.weibo_uid, row.bid, row.mid),
  };
}

export async function getSetting(db: D1Database, key: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT value FROM app_settings WHERE key = ?")
    .bind(key)
    .first<{ value: string }>();
  return row ? row.value : null;
}

export async function setSetting(db: D1Database, key: string, value: string): Promise<void> {
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
    .bind(key, value, now)
    .run();
}

export async function getSettingWithMeta(
  db: D1Database,
  key: string
): Promise<{ value: string; updatedAt: number } | null> {
  const row = await db
    .prepare("SELECT value, updated_at FROM app_settings WHERE key = ?")
    .bind(key)
    .first<{ value: string; updated_at: number }>();
  return row ? { value: row.value, updatedAt: row.updated_at } : null;
}

export async function deleteSetting(db: D1Database, key: string): Promise<void> {
  await db.prepare("DELETE FROM app_settings WHERE key = ?").bind(key).run();
}

function isUniqueConstraintError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.toLowerCase().includes("unique constraint failed");
}

export async function listGroupsRaw(db: D1Database): Promise<GroupRow[]> {
  const result = await db
    .prepare("SELECT * FROM groups ORDER BY sort_order ASC, id ASC")
    .all<GroupRow>();
  return result.results ?? [];
}

export async function getGroupById(db: D1Database, id: number): Promise<GroupDto | null> {
  const row = await db
    .prepare("SELECT * FROM groups WHERE id = ?")
    .bind(id)
    .first<GroupRow>();
  if (!row) return null;
  const counts = await db
    .prepare(
      `SELECT
         COUNT(DISTINCT s.id) AS sub_count,
         COALESCE(SUM(CASE WHEN p.id IS NOT NULL AND p.is_read = 0 THEN 1 ELSE 0 END), 0) AS unread_count
       FROM subscriptions s
       LEFT JOIN posts p ON p.weibo_uid = s.weibo_uid
       WHERE s.group_id = ?`
    )
    .bind(id)
    .first<{ sub_count: number; unread_count: number }>();
  return mapGroupRow(row, Number(counts?.sub_count ?? 0), Number(counts?.unread_count ?? 0));
}

export async function createGroup(db: D1Database, name: string): Promise<GroupDto> {
  const now = Date.now();
  try {
    const res = await db
      .prepare(
        `INSERT INTO groups (name, sort_order, created_at, updated_at)
         VALUES (?, COALESCE((SELECT MAX(sort_order) FROM groups), -1) + 1, ?, ?)`
      )
      .bind(name, now, now)
      .run();
    const id = Number(res.meta?.last_row_id);
    const created = await db
      .prepare("SELECT * FROM groups WHERE id = ?")
      .bind(id)
      .first<GroupRow>();
    if (!created) {
      throw new Error("创建分组后未能读取记录");
    }
    return mapGroupRow(created, 0, 0);
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new Error("GROUP_NAME_EXISTS");
    }
    throw err;
  }
}

export async function updateGroup(
  db: D1Database,
  id: number,
  patch: { name?: string; sortOrder?: number }
): Promise<GroupDto | null> {
  const existing = await db
    .prepare("SELECT * FROM groups WHERE id = ?")
    .bind(id)
    .first<GroupRow>();
  if (!existing) return null;

  const now = Date.now();
  const nextName = patch.name !== undefined ? patch.name : existing.name;
  const nextOrder = patch.sortOrder !== undefined ? patch.sortOrder : existing.sort_order;
  try {
    await db
      .prepare("UPDATE groups SET name = ?, sort_order = ?, updated_at = ? WHERE id = ?")
      .bind(nextName, nextOrder, now, id)
      .run();
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new Error("GROUP_NAME_EXISTS");
    }
    throw err;
  }
  return getGroupById(db, id);
}

export async function deleteGroup(db: D1Database, id: number): Promise<boolean> {
  const existing = await db
    .prepare("SELECT id FROM groups WHERE id = ?")
    .bind(id)
    .first<{ id: number }>();
  if (!existing) return false;

  const now = Date.now();
  await db.batch([
    db
      .prepare("UPDATE subscriptions SET group_id = NULL, updated_at = ? WHERE group_id = ?")
      .bind(now, id),
    db.prepare("DELETE FROM groups WHERE id = ?").bind(id),
  ]);
  return true;
}

export async function setSubscriptionGroup(
  db: D1Database,
  weiboUid: string,
  groupId: number | null
): Promise<boolean> {
  const now = Date.now();
  const res = await db
    .prepare("UPDATE subscriptions SET group_id = ?, updated_at = ? WHERE weibo_uid = ?")
    .bind(groupId, now, weiboUid)
    .run();
  return Number(res.meta?.changes ?? 0) > 0;
}

export async function listSubscriptionsWithCounts(db: D1Database): Promise<{
  subscriptions: SubscriptionDto[];
  groups: GroupDto[];
  totalUnread: number;
  totalPosts: number;
  totalStarred: number;
}> {
  const [subResult, rawGroups, starredRow] = await Promise.all([
    db
      .prepare(
        `SELECT
           s.*,
           COALESCE(SUM(CASE WHEN p.id IS NOT NULL AND p.is_read = 0 THEN 1 ELSE 0 END), 0) AS unread_count,
           COUNT(p.id) AS total_count
         FROM subscriptions s
         LEFT JOIN posts p ON p.weibo_uid = s.weibo_uid
         GROUP BY s.id
         ORDER BY s.created_at ASC`
      )
      .all<SubscriptionRow>(),
    listGroupsRaw(db),
    db.prepare("SELECT COUNT(*) AS count FROM posts WHERE is_starred = 1").first<{ count: number }>(),
  ]);

  const subscriptions = (subResult.results ?? []).map(mapSubscriptionRow);
  const subCountByGroup = new Map<number, number>();
  const unreadByGroup = new Map<number, number>();
  for (const s of subscriptions) {
    if (s.groupId !== null) {
      subCountByGroup.set(s.groupId, (subCountByGroup.get(s.groupId) ?? 0) + 1);
      unreadByGroup.set(s.groupId, (unreadByGroup.get(s.groupId) ?? 0) + s.unreadCount);
    }
  }
  const groups = rawGroups.map((g) =>
    mapGroupRow(g, subCountByGroup.get(g.id) ?? 0, unreadByGroup.get(g.id) ?? 0)
  );
  const totalUnread = subscriptions.reduce((sum, s) => sum + s.unreadCount, 0);
  const totalPosts = subscriptions.reduce((sum, s) => sum + s.totalCount, 0);
  const totalStarred = Number(starredRow?.count ?? 0);
  return { subscriptions, groups, totalUnread, totalPosts, totalStarred };
}

export async function getSubscriptionByUid(
  db: D1Database,
  weiboUid: string
): Promise<SubscriptionDto | null> {
  const row = await db
    .prepare(
      `SELECT
         s.*,
         COALESCE(SUM(CASE WHEN p.id IS NOT NULL AND p.is_read = 0 THEN 1 ELSE 0 END), 0) AS unread_count,
         COUNT(p.id) AS total_count
       FROM subscriptions s
       LEFT JOIN posts p ON p.weibo_uid = s.weibo_uid
       WHERE s.weibo_uid = ?
       GROUP BY s.id`
    )
    .bind(weiboUid)
    .first<SubscriptionRow>();
  return row ? mapSubscriptionRow(row) : null;
}

export async function listSubscriptionsDueForSync(
  db: D1Database,
  limit: number
): Promise<SubscriptionDto[]> {
  const result = await db
    .prepare(
      `SELECT *
       FROM subscriptions
       WHERE status != 'paused'
       ORDER BY COALESCE(last_fetched_at, 0) ASC, id ASC
       LIMIT ?`
    )
    .bind(limit)
    .all<SubscriptionRow>();
  return (result.results ?? []).map(mapSubscriptionRow);
}

export async function upsertSubscription(
  db: D1Database,
  input: UpsertSubscriptionInput
): Promise<SubscriptionDto> {
  const now = Date.now();
  const groupIdValue = input.groupId !== undefined ? input.groupId : null;
  await db
    .prepare(
      `INSERT INTO subscriptions (
         weibo_uid, group_id, container_id, screen_name, avatar_url, description,
         verified, verified_reason, followers_count, status,
         consecutive_errors, last_error, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 0, NULL, ?, ?)
       ON CONFLICT(weibo_uid) DO UPDATE SET
         container_id = COALESCE(excluded.container_id, subscriptions.container_id),
         screen_name = excluded.screen_name,
         avatar_url = excluded.avatar_url,
         description = excluded.description,
         verified = excluded.verified,
         verified_reason = excluded.verified_reason,
         followers_count = excluded.followers_count,
         status = 'active',
         updated_at = excluded.updated_at`
    )
    .bind(
      input.weiboUid,
      groupIdValue,
      input.containerId,
      input.screenName,
      input.avatarUrl,
      input.description,
      input.verified ? 1 : 0,
      input.verifiedReason,
      input.followersCount,
      now,
      now
    )
    .run();

  if (input.groupId !== undefined) {
    await setSubscriptionGroup(db, input.weiboUid, input.groupId);
  }

  const saved = await getSubscriptionByUid(db, input.weiboUid);
  if (!saved) {
    throw new Error("保存订阅后未能读取记录");
  }
  return saved;
}

export async function updateSubscriptionSyncSuccess(
  db: D1Database,
  weiboUid: string,
  profile: UpsertSubscriptionInput | null,
  lastPostId: string | null
): Promise<void> {
  const now = Date.now();
  if (profile) {
    await db
      .prepare(
        `UPDATE subscriptions
         SET container_id = COALESCE(?, container_id),
             screen_name = ?,
             avatar_url = ?,
             description = ?,
             verified = ?,
             verified_reason = ?,
             followers_count = ?,
             status = 'active',
             last_fetched_at = ?,
             last_post_id = COALESCE(?, last_post_id),
             consecutive_errors = 0,
             last_error = NULL,
             updated_at = ?
         WHERE weibo_uid = ?`
      )
      .bind(
        profile.containerId,
        profile.screenName,
        profile.avatarUrl,
        profile.description,
        profile.verified ? 1 : 0,
        profile.verifiedReason,
        profile.followersCount,
        now,
        lastPostId,
        now,
        weiboUid
      )
      .run();
  } else {
    await db
      .prepare(
        `UPDATE subscriptions
         SET status = 'active',
             last_fetched_at = ?,
             last_post_id = COALESCE(?, last_post_id),
             consecutive_errors = 0,
             last_error = NULL,
             updated_at = ?
         WHERE weibo_uid = ?`
      )
      .bind(now, lastPostId, now, weiboUid)
      .run();
  }
}

export async function updateSubscriptionSyncError(
  db: D1Database,
  weiboUid: string,
  errorMessage: string
): Promise<void> {
  const now = Date.now();
  const truncated = errorMessage.slice(0, 500);
  await db
    .prepare(
      `UPDATE subscriptions
       SET status = 'error',
           last_fetched_at = ?,
           consecutive_errors = consecutive_errors + 1,
           last_error = ?,
           updated_at = ?
       WHERE weibo_uid = ?`
    )
    .bind(now, truncated, now, weiboUid)
    .run();
}

export async function deleteSubscriptionCascade(
  db: D1Database,
  weiboUid: string
): Promise<boolean> {
  const existing = await db
    .prepare("SELECT id FROM subscriptions WHERE weibo_uid = ?")
    .bind(weiboUid)
    .first<{ id: number }>();
  if (!existing) return false;

  await db.batch([
    db.prepare("DELETE FROM posts WHERE weibo_uid = ?").bind(weiboUid),
    db.prepare("DELETE FROM subscriptions WHERE weibo_uid = ?").bind(weiboUid),
  ]);
  return true;
}

export async function getExistingMids(
  db: D1Database,
  mids: string[]
): Promise<Set<string>> {
  const existing = new Set<string>();
  if (mids.length === 0) return existing;

  // Keep parameter count well under D1's limit per statement.
  const chunkSize = 50;
  for (let i = 0; i < mids.length; i += chunkSize) {
    const chunk = mids.slice(i, i + chunkSize);
    const placeholders = chunk.map(() => "?").join(", ");
    const result = await db
      .prepare(`SELECT mid FROM posts WHERE mid IN (${placeholders})`)
      .bind(...chunk)
      .all<{ mid: string }>();
    for (const row of result.results ?? []) {
      existing.add(row.mid);
    }
  }
  return existing;
}

export async function insertPostsBatch(
  db: D1Database,
  posts: NewPostRecord[]
): Promise<number> {
  if (posts.length === 0) return 0;
  const now = Date.now();
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO posts (
       mid, bid, weibo_uid, published_at, text_html, text_plain,
       is_long_text, is_top, is_retweet, retweeted_json, media_json,
       page_info_json, source_client, reposts_count, comments_count,
       attitudes_count, is_read, read_at, fetched_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)`
  );

  const batch = posts.map((post) =>
    stmt.bind(
      post.mid,
      post.bid,
      post.weiboUid,
      post.publishedAt,
      post.textHtml,
      post.textPlain,
      post.isLongText ? 1 : 0,
      post.isTop ? 1 : 0,
      post.isRetweet ? 1 : 0,
      post.retweeted ? JSON.stringify(post.retweeted) : null,
      JSON.stringify(post.media),
      post.pageInfo ? JSON.stringify(post.pageInfo) : null,
      post.sourceClient,
      post.repostsCount,
      post.commentsCount,
      post.attitudesCount,
      now
    )
  );

  const results = await db.batch(batch);
  return results.reduce((sum, r) => sum + Number(r.meta?.changes ?? 0), 0);
}

export interface ListPostsOptions {
  uid?: string;
  groupId?: number | "ungrouped";
  unreadOnly?: boolean;
  starredOnly?: boolean;
  originalOnly?: boolean;
  mediaOnly?: boolean;
  since?: number;
  q?: string;
  cursor?: string;
  limit?: number;
}

function parseCursor(cursor: string | undefined): { sortTime: number; id: number } | null {
  if (!cursor) return null;
  const parts = cursor.split("_");
  if (parts.length !== 2) return null;
  const sortTime = Number(parts[0]);
  const id = Number(parts[1]);
  if (!Number.isFinite(sortTime) || !Number.isFinite(id)) return null;
  return { sortTime, id };
}

export async function listPosts(
  db: D1Database,
  options: ListPostsOptions
): Promise<{ posts: PostDto[]; nextCursor: string | null; hasMore: boolean }> {
  const limit = Math.min(Math.max(options.limit ?? 30, 1), 100);
  const clauses: string[] = [];
  const params: Array<string | number> = [];

  if (options.uid) {
    clauses.push("p.weibo_uid = ?");
    params.push(options.uid);
  }
  if (options.groupId === "ungrouped") {
    clauses.push("s.group_id IS NULL");
  } else if (typeof options.groupId === "number") {
    clauses.push("s.group_id = ?");
    params.push(options.groupId);
  }
  if (options.unreadOnly) {
    clauses.push("p.is_read = 0");
  }
  if (options.starredOnly) {
    clauses.push("p.is_starred = 1");
  }
  if (options.originalOnly) {
    clauses.push("p.is_retweet = 0");
  }
  if (options.mediaOnly) {
    clauses.push(
      `(p.media_json != '[]' OR COALESCE(p.page_info_json, '') LIKE '%"type":"video"%' OR COALESCE(p.retweeted_json, '') LIKE '%"largeUrl"%' OR COALESCE(p.retweeted_json, '') LIKE '%"type":"video"%')`
    );
  }
  if (typeof options.since === "number" && Number.isFinite(options.since) && options.since > 0) {
    clauses.push("p.published_at >= ?");
    params.push(Math.floor(options.since));
  }
  if (options.q && options.q.trim()) {
    const terms = options.q
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 6);
    for (const term of terms) {
      const pattern = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
      clauses.push(
        "(p.text_plain LIKE ? ESCAPE '\\' OR COALESCE(p.retweeted_json, '') LIKE ? ESCAPE '\\' OR COALESCE(s.screen_name, '') LIKE ? ESCAPE '\\')"
      );
      params.push(pattern, pattern, pattern);
    }
  }

  const sortExpr = options.starredOnly
    ? "COALESCE(p.starred_at, p.published_at)"
    : "p.published_at";

  const parsedCursor = parseCursor(options.cursor);
  if (parsedCursor) {
    clauses.push(`(${sortExpr} < ? OR (${sortExpr} = ? AND p.id < ?))`);
    params.push(parsedCursor.sortTime, parsedCursor.sortTime, parsedCursor.id);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  params.push(limit + 1);

  const result = await db
    .prepare(
      `SELECT
         p.*,
         s.screen_name,
         s.avatar_url,
         s.verified,
         s.verified_reason
       FROM posts p
       LEFT JOIN subscriptions s ON s.weibo_uid = p.weibo_uid
       ${whereSql}
       ORDER BY ${sortExpr} DESC, p.id DESC
       LIMIT ?`
    )
    .bind(...params)
    .all<PostJoinRow>();

  const rows = result.results ?? [];
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const posts = pageRows.map(mapPostRow);
  const last = pageRows[pageRows.length - 1];
  const lastSortTime = last
    ? options.starredOnly
      ? last.starred_at ?? last.published_at
      : last.published_at
    : 0;
  const nextCursor = hasMore && last ? `${lastSortTime}_${last.id}` : null;

  return { posts, nextCursor, hasMore };
}

export async function getPostById(db: D1Database, id: number): Promise<PostDto | null> {
  const row = await db
    .prepare(
      `SELECT
         p.*,
         s.screen_name,
         s.avatar_url,
         s.verified,
         s.verified_reason
       FROM posts p
       LEFT JOIN subscriptions s ON s.weibo_uid = p.weibo_uid
       WHERE p.id = ?`
    )
    .bind(id)
    .first<PostJoinRow>();
  return row ? mapPostRow(row) : null;
}

export async function setPostReadState(
  db: D1Database,
  id: number,
  isRead: boolean
): Promise<boolean> {
  const now = Date.now();
  const result = await db
    .prepare("UPDATE posts SET is_read = ?, read_at = ? WHERE id = ?")
    .bind(isRead ? 1 : 0, isRead ? now : null, id)
    .run();
  return Number(result.meta?.changes ?? 0) > 0;
}

export async function setPostStarState(
  db: D1Database,
  id: number,
  isStarred: boolean
): Promise<{ updated: boolean; starredAt: number | null }> {
  const starredAt = isStarred ? Date.now() : null;
  const result = await db
    .prepare("UPDATE posts SET is_starred = ?, starred_at = ? WHERE id = ?")
    .bind(isStarred ? 1 : 0, starredAt, id)
    .run();
  return { updated: Number(result.meta?.changes ?? 0) > 0, starredAt };
}

export interface MarkAllReadFilter {
  uid?: string;
  groupId?: number | "ungrouped";
  starredOnly?: boolean;
}

export async function markAllRead(
  db: D1Database,
  filter?: MarkAllReadFilter
): Promise<number> {
  const now = Date.now();
  const clauses = ["is_read = 0"];
  const params: Array<string | number> = [now];

  if (filter?.uid) {
    clauses.push("weibo_uid = ?");
    params.push(filter.uid);
  } else if (filter?.groupId === "ungrouped") {
    clauses.push("weibo_uid IN (SELECT weibo_uid FROM subscriptions WHERE group_id IS NULL)");
  } else if (typeof filter?.groupId === "number") {
    clauses.push("weibo_uid IN (SELECT weibo_uid FROM subscriptions WHERE group_id = ?)");
    params.push(filter.groupId);
  }

  if (filter?.starredOnly) {
    clauses.push("is_starred = 1");
  }

  const result = await db
    .prepare(`UPDATE posts SET is_read = 1, read_at = ? WHERE ${clauses.join(" AND ")}`)
    .bind(...params)
    .run();
  return Number(result.meta?.changes ?? 0);
}

export async function insertSyncLog(
  db: D1Database,
  log: Omit<SyncLogDto, "id">
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO sync_logs (
         trigger_type, started_at, finished_at,
         checked_count, new_posts_count, failed_count, error_summary
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      log.triggerType,
      log.startedAt,
      log.finishedAt,
      log.checkedCount,
      log.newPostsCount,
      log.failedCount,
      log.errorSummary ? log.errorSummary.slice(0, 1000) : null
    )
    .run();

  // Keep the latest 100 sync log rows to avoid unbounded table growth.
  await db
    .prepare(
      `DELETE FROM sync_logs
       WHERE id NOT IN (
         SELECT id FROM sync_logs ORDER BY started_at DESC, id DESC LIMIT 100
       )`
    )
    .run();
}

export async function listRecentSyncLogs(
  db: D1Database,
  limit = 15
): Promise<SyncLogDto[]> {
  const result = await db
    .prepare(
      `SELECT *
       FROM sync_logs
       ORDER BY started_at DESC, id DESC
       LIMIT ?`
    )
    .bind(limit)
    .all<SyncLogRow>();
  return (result.results ?? []).map((row) => ({
    id: row.id,
    triggerType: row.trigger_type,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    checkedCount: row.checked_count,
    newPostsCount: row.new_posts_count,
    failedCount: row.failed_count,
    errorSummary: row.error_summary,
  }));
}

export async function listSubscriptionHealth(
  db: D1Database
): Promise<
  Array<{
    weiboUid: string;
    screenName: string;
    status: "active" | "paused" | "error";
    lastFetchedAt: number | null;
    consecutiveErrors: number;
    lastError: string | null;
    totalCount: number;
  }>
> {
  const result = await db
    .prepare(
      `SELECT
         s.weibo_uid,
         s.screen_name,
         s.status,
         s.last_fetched_at,
         s.consecutive_errors,
         s.last_error,
         COUNT(p.id) AS total_count
       FROM subscriptions s
       LEFT JOIN posts p ON p.weibo_uid = s.weibo_uid
       GROUP BY s.id
       ORDER BY s.consecutive_errors DESC, COALESCE(s.last_fetched_at, 0) ASC, s.id ASC`
    )
    .all<{
      weibo_uid: string;
      screen_name: string;
      status: "active" | "paused" | "error";
      last_fetched_at: number | null;
      consecutive_errors: number;
      last_error: string | null;
      total_count: number;
    }>();

  return (result.results ?? []).map((row) => ({
    weiboUid: row.weibo_uid,
    screenName: row.screen_name,
    status: row.status,
    lastFetchedAt: row.last_fetched_at,
    consecutiveErrors: row.consecutive_errors,
    lastError: row.last_error,
    totalCount: Number(row.total_count ?? 0),
  }));
}

export async function countAllPosts(db: D1Database): Promise<number> {
  const row = await db
    .prepare("SELECT COUNT(*) AS count FROM posts")
    .first<{ count: number }>();
  return Number(row?.count ?? 0);
}

/**
 * Deletes read, unstarred posts older than `retentionDays` days.
 * Unread posts and starred posts are always preserved.
 */
export async function cleanupOldPosts(
  db: D1Database,
  retentionDays: number
): Promise<number> {
  if (!Number.isFinite(retentionDays) || retentionDays <= 0) {
    return 0;
  }
  const cutoff = Date.now() - Math.floor(retentionDays) * 86_400_000;
  const res = await db
    .prepare(
      `DELETE FROM posts
       WHERE is_read = 1
         AND is_starred = 0
         AND published_at < ?`
    )
    .bind(cutoff)
    .run();
  return Number(res.meta?.changes ?? 0);
}

export async function listAllStarredPosts(
  db: D1Database,
  limit = 500
): Promise<PostDto[]> {
  const result = await db
    .prepare(
      `SELECT
         p.*,
         s.screen_name,
         s.avatar_url,
         s.verified,
         s.verified_reason
       FROM posts p
       LEFT JOIN subscriptions s ON s.weibo_uid = p.weibo_uid
       WHERE p.is_starred = 1
       ORDER BY COALESCE(p.starred_at, p.published_at) DESC, p.id DESC
       LIMIT ?`
    )
    .bind(Math.min(Math.max(limit, 1), 1000))
    .all<PostJoinRow>();
  return (result.results ?? []).map(mapPostRow);
}

export async function updatePostExpandedText(
  db: D1Database,
  id: number,
  patch: {
    textHtml?: string;
    textPlain?: string;
    retweeted?: RetweetedPost | null;
  }
): Promise<boolean> {
  const sets: string[] = [];
  const params: Array<string | number | null> = [];

  if (patch.textHtml !== undefined) {
    sets.push("text_html = ?");
    params.push(patch.textHtml);
  }
  if (patch.textPlain !== undefined) {
    sets.push("text_plain = ?");
    params.push(patch.textPlain);
  }
  if (patch.retweeted !== undefined) {
    sets.push("retweeted_json = ?");
    params.push(patch.retweeted ? JSON.stringify(patch.retweeted) : null);
  }
  if (sets.length === 0) return false;

  params.push(id);
  const res = await db
    .prepare(`UPDATE posts SET ${sets.join(", ")} WHERE id = ?`)
    .bind(...params)
    .run();
  return Number(res.meta?.changes ?? 0) > 0;
}

