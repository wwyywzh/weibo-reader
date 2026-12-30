import { Hono, type Context } from "hono";
import type { AppEnv } from "./env";
import type { SettingsDto } from "../shared/types";
import {
  validateAddSubscriptionBody,
  validateCleanupBody,
  validateCreateGroupBody,
  validateImportSubscriptionsBody,
  validateLoginBody,
  validateMarkAllReadBody,
  validateReadStateBody,
  validateSetupBody,
  validateStarStateBody,
  validateTestCookieBody,
  validateUpdateGroupBody,
  validateUpdateSettingsBody,
  validateUpdateSubscriptionBody,
} from "./validate";
import {
  clearSessionCookie,
  createSessionToken,
  isAuthInitialized,
  isRequestAuthenticated,
  requireAuth,
  setSessionCookie,
  setupInitialPassword,
  updateStoredPassword,
  verifyPassword,
} from "./auth";
import {
  cleanupOldPosts,
  countAllPosts,
  createGroup,
  deleteGroup,
  deleteSetting,
  deleteSubscriptionCascade,
  getGroupById,
  getPostById,
  getSetting,
  getSettingWithMeta,
  getSubscriptionByUid,
  listAllStarredPosts,
  listGroupsRaw,
  listPosts,
  listRecentSyncLogs,
  listSubscriptionHealth,
  listSubscriptionsWithCounts,
  markAllRead,
  setPostReadState,
  setPostStarState,
  setSetting,
  setSubscriptionGroup,
  updateGroup,
  updatePostExpandedText,
  updateSubscriptionSyncError,
  upsertSubscription,
} from "./db/queries";
import {
  CUSTOM_COOKIE_KEY,
  DEFAULT_UA,
  VISITOR_COOKIE_KEY,
  clearVisitorCookieCache,
  maskCookiePreview,
} from "./weibo/cookie";
import {
  fetchLongText,
  fetchUserProfile,
  resolveWeiboUid,
  testWeiboCookie,
} from "./weibo/client";
import { htmlToPlainText, sanitizeWeiboHtml } from "./weibo/sanitize";
import { syncBatchSubscriptions, syncSingleSubscription } from "./weibo/sync";
import {
  renderAtomXml,
  renderRssHubCompatibleXml,
  renderRssXml,
  renderStarredMarkdown,
} from "./feed";

const MEDIA_ALLOWED_SUFFIXES = [
  "sinaimg.cn",
  "sinajs.cn",
  "weibocdn.com",
  "weibo.com",
  "weibo.cn",
];

const CRON_SCHEDULE = "*/15 * * * *";
const RETENTION_DAYS_KEY = "retention_days";
const LAST_CLEANUP_AT_KEY = "last_cleanup_at";
const LAST_CLEANUP_DELETED_KEY = "last_cleanup_deleted";
const RSS_FEED_TOKEN_KEY = "rss_feed_token";

function generateRandomHexToken(bytesLen = 24): string {
  const bytes = new Uint8Array(bytesLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function buildSettingsDto(env: AppEnv): Promise<SettingsDto> {
  const [
    customMeta,
    visitorMeta,
    authState,
    recentSyncLogs,
    retentionRaw,
    lastCleanupAtRaw,
    lastCleanupDeletedRaw,
    rssTokenRaw,
    subscriptionHealth,
  ] = await Promise.all([
    getSettingWithMeta(env.DB, CUSTOM_COOKIE_KEY),
    getSettingWithMeta(env.DB, VISITOR_COOKIE_KEY),
    isAuthInitialized(env),
    listRecentSyncLogs(env.DB, 15),
    getSetting(env.DB, RETENTION_DAYS_KEY),
    getSetting(env.DB, LAST_CLEANUP_AT_KEY),
    getSetting(env.DB, LAST_CLEANUP_DELETED_KEY),
    getSetting(env.DB, RSS_FEED_TOKEN_KEY),
    listSubscriptionHealth(env.DB),
  ]);

  const hasCustomCookie = Boolean(customMeta?.value?.trim());
  const retentionDays = Math.max(0, Number(retentionRaw ?? 0) || 0);
  const lastCleanupAtNum = Number(lastCleanupAtRaw ?? 0);
  const lastCleanupDeleted = Math.max(0, Number(lastCleanupDeletedRaw ?? 0) || 0);
  const errorSubscriptionCount = subscriptionHealth.filter(
    (s) => s.status === "error" || s.consecutiveErrors > 0
  ).length;

  return {
    hasCustomCookie,
    cookieSource: hasCustomCookie ? "custom" : "visitor",
    customCookiePreview: hasCustomCookie ? maskCookiePreview(customMeta?.value ?? null) : null,
    visitorCookieUpdatedAt: visitorMeta?.updatedAt ?? null,
    cronSchedule: CRON_SCHEDULE,
    usesEnvPassword: authState.usesEnvPassword,
    recentSyncLogs,
    retentionDays,
    lastCleanupAt: Number.isFinite(lastCleanupAtNum) && lastCleanupAtNum > 0 ? lastCleanupAtNum : null,
    lastCleanupDeleted,
    rssToken: rssTokenRaw?.trim() || null,
    subscriptionHealth,
    errorSubscriptionCount,
  };
}

const app = new Hono<{ Bindings: AppEnv }>();

app.onError((err, c) => {
  const message = err instanceof Error ? err.message : "服务器内部错误";
  console.error(
    JSON.stringify({
      message: "unhandled api error",
      path: c.req.path,
      method: c.req.method,
      error: message,
    })
  );
  return c.json({ error: message || "服务器内部错误" }, 500);
});

app.notFound((c) => {
  if (c.req.path.startsWith("/api/")) {
    return c.json({ error: "接口不存在" }, 404);
  }
  if (c.req.path === "/healthz" || c.req.path.startsWith("/weibo/")) {
    return c.text("Not Found", 404);
  }
  return c.env.ASSETS.fetch(c.req.raw);
});

// -----------------------------------------------------------------------------
// Public routes
// -----------------------------------------------------------------------------

app.get("/api/health", (c) => {
  return c.json({
    ok: true,
    service: "weibo-reader",
    timestamp: Date.now(),
  });
});

app.get("/api/auth/status", async (c) => {
  const [{ initialized, usesEnvPassword }, authenticated] = await Promise.all([
    isAuthInitialized(c.env),
    isRequestAuthenticated(c),
  ]);
  return c.json({ initialized, authenticated, usesEnvPassword });
});

app.post("/api/auth/setup", async (c) => {
  const rawBody = await c.req.json().catch(() => null);
  const parsed = validateSetupBody(rawBody);
  if (!parsed.ok) {
    return c.json({ error: parsed.error }, 400);
  }

  try {
    await setupInitialPassword(c.env, parsed.data.password);
  } catch (err) {
    if (err instanceof Error && err.message === "ALREADY_INITIALIZED") {
      return c.json({ error: "阅读器已初始化访问口令，请直接登录" }, 403);
    }
    throw err;
  }

  const token = await createSessionToken(c.env);
  setSessionCookie(c, token);
  return c.json({ ok: true, authenticated: true });
});

app.post("/api/auth/login", async (c) => {
  const rawBody = await c.req.json().catch(() => null);
  const parsed = validateLoginBody(rawBody);
  if (!parsed.ok) {
    return c.json({ error: parsed.error }, 400);
  }

  const state = await isAuthInitialized(c.env);
  if (!state.initialized) {
    return c.json({ error: "尚未设置访问口令，请先完成初始化" }, 400);
  }

  const valid = await verifyPassword(c.env, parsed.data.password);
  if (!valid) {
    return c.json({ error: "访问口令错误" }, 401);
  }

  const token = await createSessionToken(c.env);
  setSessionCookie(c, token);
  return c.json({ ok: true, authenticated: true });
});

app.post("/api/auth/logout", (c) => {
  clearSessionCookie(c);
  return c.json({ ok: true });
});

// -----------------------------------------------------------------------------
// RSSHub-compatible public endpoints (drop-in replacement for /weibo/user/:uid)
// -----------------------------------------------------------------------------

const LEGACY_FEED_STALE_MS = 10 * 60 * 1000;
const LEGACY_FEED_FAIL_COOLDOWN_MS = 5 * 60 * 1000;
const inflightLegacyUserSyncs = new Map<string, Promise<void>>();
const legacyFailureRetryAfter = new Map<string, number>();

async function ensureLegacyFeedFresh(db: D1Database, uid: string): Promise<void> {
  if ((legacyFailureRetryAfter.get(uid) ?? 0) > Date.now()) {
    return;
  }

  try {
    let sub = await getSubscriptionByUid(db, uid);
    let isNewSubscription = false;

    if (!sub) {
      const profile = await fetchUserProfile(uid, db);
      sub = await upsertSubscription(db, { ...profile, groupId: null });
      isNewSubscription = true;
    }

    const isStale =
      !sub.lastFetchedAt || Date.now() - sub.lastFetchedAt > LEGACY_FEED_STALE_MS;
    if (sub.status !== "paused" && (isNewSubscription || isStale)) {
      try {
        await syncSingleSubscription(db, sub, {
          refreshProfile: false,
          maxExtendCalls: isNewSubscription ? 5 : 3,
        });
        legacyFailureRetryAfter.delete(uid);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await updateSubscriptionSyncError(db, uid, message).catch(() => {});
        legacyFailureRetryAfter.set(
          uid,
          Date.now() + LEGACY_FEED_FAIL_COOLDOWN_MS
        );
        throw err;
      }
    }
  } catch (err) {
    if (!legacyFailureRetryAfter.has(uid)) {
      legacyFailureRetryAfter.set(
        uid,
        Date.now() + LEGACY_FEED_FAIL_COOLDOWN_MS
      );
    }
    throw err;
  }
}

app.get("/healthz", (c) => c.text("ok"));

const handleLegacyUserFeed = async (c: Context<{ Bindings: AppEnv }>) => {
  const uid = (c.req.param("uid") ?? "").trim();
  if (!/^\d{5,15}$/.test(uid)) {
    return c.text("Invalid weibo uid", 400);
  }

  let inflight = inflightLegacyUserSyncs.get(uid);
  if (!inflight) {
    inflight = ensureLegacyFeedFresh(c.env.DB, uid).finally(() => {
      inflightLegacyUserSyncs.delete(uid);
    });
    inflightLegacyUserSyncs.set(uid, inflight);
  }

  let syncError: string | null = null;
  try {
    await inflight;
  } catch (err) {
    syncError = err instanceof Error ? err.message : String(err);
  }

  const [{ posts }, sub] = await Promise.all([
    listPosts(c.env.DB, {
      uid,
      limit: 50,
      originalOnly:
        c.req.query("originalOnly") === "1" ||
        c.req.query("originalOnly") === "true",
    }),
    getSubscriptionByUid(c.env.DB, uid),
  ]);

  if (posts.length === 0 && syncError) {
    return c.text(`微博抓取失败：${syncError}`, 502);
  }

  const screenName = sub?.screenName || posts[0]?.screenName || uid;
  const xml = renderRssHubCompatibleXml(posts, {
    title: `${screenName}的微博`,
    link: `https://weibo.com/${uid}/`,
    description: sub?.description?.trim() || `${screenName}的微博`,
    selfUrl: c.req.url,
  });

  return new Response(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
};

app.on("GET", ["/weibo/user/:uid", "/weibo/user/:uid/"], handleLegacyUserFeed);

async function handlePrivateFeed(
  c: Context<{ Bindings: AppEnv }>,
  format: "rss" | "atom"
) {
  const token = c.req.param("token")?.trim() ?? "";
  const storedToken = (await getSetting(c.env.DB, RSS_FEED_TOKEN_KEY))?.trim() ?? "";
  if (!storedToken || !token || !constantTimeEqual(token, storedToken)) {
    return c.text("Not Found", 404);
  }

  const uid = c.req.query("uid")?.trim() || undefined;
  const groupIdRaw = c.req.query("groupId")?.trim();
  let groupId: number | "ungrouped" | undefined;
  if (groupIdRaw === "ungrouped") {
    groupId = "ungrouped";
  } else if (groupIdRaw) {
    const parsedId = Number(groupIdRaw);
    if (!Number.isSafeInteger(parsedId) || parsedId <= 0) {
      return c.text("Invalid groupId", 400);
    }
    groupId = parsedId;
  }

  const starredOnly =
    c.req.query("starredOnly") === "true" || c.req.query("starredOnly") === "1";
  const originalOnly =
    c.req.query("originalOnly") === "true" || c.req.query("originalOnly") === "1";
  const limitRaw = Number(c.req.query("limit") ?? 50);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 100) : 50;

  const [{ posts }, groupObj, subObj] = await Promise.all([
    listPosts(c.env.DB, {
      uid,
      groupId,
      starredOnly,
      originalOnly,
      limit,
    }),
    typeof groupId === "number" ? getGroupById(c.env.DB, groupId) : Promise.resolve(null),
    uid ? getSubscriptionByUid(c.env.DB, uid) : Promise.resolve(null),
  ]);

  const urlObj = new URL(c.req.url);
  const siteUrl = urlObj.origin;
  let title = "微阅 · 全部微博时间线";
  if (starredOnly) {
    title = "微阅 · 星标收藏";
  } else if (subObj) {
    title = `微阅 · ${subObj.screenName}`;
  } else if (groupObj) {
    title = `微阅 · 分组：${groupObj.name}`;
  } else if (groupId === "ungrouped") {
    title = "微阅 · 未分组订阅";
  }

  const meta = {
    title,
    description: `${title}（私有 RSS 订阅源）`,
    siteUrl,
    selfUrl: c.req.url,
  };

  const xml = format === "atom" ? renderAtomXml(posts, meta) : renderRssXml(posts, meta);
  return new Response(xml, {
    status: 200,
    headers: {
      "Content-Type":
        format === "atom"
          ? "application/atom+xml; charset=utf-8"
          : "application/rss+xml; charset=utf-8",
      "Cache-Control": "private, max-age=300",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

app.get("/api/feed/:token/rss.xml", (c) => handlePrivateFeed(c, "rss"));
app.get("/api/feed/:token/atom.xml", (c) => handlePrivateFeed(c, "atom"));

// -----------------------------------------------------------------------------
// Protected API routes
// -----------------------------------------------------------------------------

const api = new Hono<{ Bindings: AppEnv }>();
api.use("*", requireAuth);

api.get("/groups", async (c) => {
  const data = await listSubscriptionsWithCounts(c.env.DB);
  return c.json({ groups: data.groups });
});

api.post("/groups", async (c) => {
  const rawBody = await c.req.json().catch(() => null);
  const parsed = validateCreateGroupBody(rawBody);
  if (!parsed.ok) {
    return c.json({ error: parsed.error }, 400);
  }
  try {
    const group = await createGroup(c.env.DB, parsed.data.name);
    return c.json({ group }, 201);
  } catch (err) {
    if (err instanceof Error && err.message === "GROUP_NAME_EXISTS") {
      return c.json({ error: "分组名称已存在" }, 409);
    }
    throw err;
  }
});

api.patch("/groups/:id", async (c) => {
  const id = Number(c.req.param("id"));
  if (!Number.isSafeInteger(id) || id <= 0) {
    return c.json({ error: "无效的分组 ID" }, 400);
  }
  const rawBody = await c.req.json().catch(() => null);
  const parsed = validateUpdateGroupBody(rawBody);
  if (!parsed.ok) {
    return c.json({ error: parsed.error }, 400);
  }
  try {
    const group = await updateGroup(c.env.DB, id, parsed.data);
    if (!group) {
      return c.json({ error: "未找到该分组" }, 404);
    }
    return c.json({ group });
  } catch (err) {
    if (err instanceof Error && err.message === "GROUP_NAME_EXISTS") {
      return c.json({ error: "分组名称已存在" }, 409);
    }
    throw err;
  }
});

api.delete("/groups/:id", async (c) => {
  const id = Number(c.req.param("id"));
  if (!Number.isSafeInteger(id) || id <= 0) {
    return c.json({ error: "无效的分组 ID" }, 400);
  }
  const deleted = await deleteGroup(c.env.DB, id);
  if (!deleted) {
    return c.json({ error: "未找到该分组" }, 404);
  }
  return c.json({ ok: true });
});

api.get("/subscriptions", async (c) => {
  const data = await listSubscriptionsWithCounts(c.env.DB);
  return c.json(data);
});

api.post("/subscriptions", async (c) => {
  const rawBody = await c.req.json().catch(() => null);
  const parsed = validateAddSubscriptionBody(rawBody);
  if (!parsed.ok) {
    return c.json({ error: parsed.error }, 400);
  }

  if (parsed.data.groupId !== undefined && parsed.data.groupId !== null) {
    const targetGroup = await getGroupById(c.env.DB, parsed.data.groupId);
    if (!targetGroup) {
      return c.json({ error: "所选分组不存在" }, 400);
    }
  }

  let uid: string;
  try {
    uid = await resolveWeiboUid(parsed.data.input, c.env.DB);
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : "解析微博用户失败" },
      400
    );
  }

  const existing = await getSubscriptionByUid(c.env.DB, uid);
  let subscription;
  let newPostsCount = 0;

  try {
    if (existing) {
      if (parsed.data.groupId !== undefined) {
        await setSubscriptionGroup(c.env.DB, uid, parsed.data.groupId);
      }
      const syncRes = await syncSingleSubscription(c.env.DB, existing, {
        refreshProfile: true,
        maxExtendCalls: 5,
      });
      newPostsCount = syncRes.newPostsCount;
      subscription = (await getSubscriptionByUid(c.env.DB, uid)) ?? existing;
      return c.json({ subscription, newPostsCount, alreadySubscribed: true });
    }

    const profile = await fetchUserProfile(uid, c.env.DB);
    const saved = await upsertSubscription(c.env.DB, {
      ...profile,
      groupId: parsed.data.groupId ?? null,
    });
    const syncRes = await syncSingleSubscription(c.env.DB, saved, {
      refreshProfile: false,
      maxExtendCalls: 5,
    });
    newPostsCount = syncRes.newPostsCount;
    subscription = (await getSubscriptionByUid(c.env.DB, profile.weiboUid)) ?? saved;
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : "抓取微博用户失败" },
      502
    );
  }

  return c.json({ subscription, newPostsCount, alreadySubscribed: false }, 201);
});

api.patch("/subscriptions/:uid", async (c) => {
  const uid = c.req.param("uid");
  if (!/^\d{5,15}$/.test(uid)) {
    return c.json({ error: "无效的微博 UID" }, 400);
  }
  const rawBody = await c.req.json().catch(() => null);
  const parsed = validateUpdateSubscriptionBody(rawBody);
  if (!parsed.ok) {
    return c.json({ error: parsed.error }, 400);
  }
  const existing = await getSubscriptionByUid(c.env.DB, uid);
  if (!existing) {
    return c.json({ error: "未找到该订阅" }, 404);
  }
  if (parsed.data.groupId !== null) {
    const group = await getGroupById(c.env.DB, parsed.data.groupId);
    if (!group) {
      return c.json({ error: "所选分组不存在" }, 400);
    }
  }
  await setSubscriptionGroup(c.env.DB, uid, parsed.data.groupId);
  const updated = await getSubscriptionByUid(c.env.DB, uid);
  return c.json({ subscription: updated ?? { ...existing, groupId: parsed.data.groupId } });
});

api.delete("/subscriptions/:uid", async (c) => {
  const uid = c.req.param("uid");
  if (!/^\d{5,15}$/.test(uid)) {
    return c.json({ error: "无效的微博 UID" }, 400);
  }
  const deleted = await deleteSubscriptionCascade(c.env.DB, uid);
  if (!deleted) {
    return c.json({ error: "未找到该订阅" }, 404);
  }
  return c.json({ ok: true });
});

api.post("/subscriptions/:uid/refresh", async (c) => {
  const uid = c.req.param("uid");
  const sub = await getSubscriptionByUid(c.env.DB, uid);
  if (!sub) {
    return c.json({ error: "未找到该订阅" }, 404);
  }
  try {
    const syncRes = await syncSingleSubscription(c.env.DB, sub, {
      refreshProfile: true,
      maxExtendCalls: 5,
    });
    const updated = await getSubscriptionByUid(c.env.DB, uid);
    return c.json({
      subscription: updated ?? sub,
      newPostsCount: syncRes.newPostsCount,
    });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : "刷新失败" },
      502
    );
  }
});

api.post("/subscriptions/:uid/mark-all-read", async (c) => {
  const uid = c.req.param("uid");
  const sub = await getSubscriptionByUid(c.env.DB, uid);
  if (!sub) {
    return c.json({ error: "未找到该订阅" }, 404);
  }
  const updatedCount = await markAllRead(c.env.DB, { uid });
  return c.json({ ok: true, updatedCount });
});

api.post("/sync", async (c) => {
  const result = await syncBatchSubscriptions(c.env.DB, {
    triggerType: "manual",
    maxBatch: 12,
  });
  return c.json(result);
});

api.get("/posts", async (c) => {
  const uid = c.req.query("uid")?.trim() || undefined;
  const groupIdRaw = c.req.query("groupId")?.trim();
  let groupId: number | "ungrouped" | undefined;
  if (groupIdRaw === "ungrouped") {
    groupId = "ungrouped";
  } else if (groupIdRaw) {
    const parsedId = Number(groupIdRaw);
    if (!Number.isSafeInteger(parsedId) || parsedId <= 0) {
      return c.json({ error: "无效的分组参数" }, 400);
    }
    groupId = parsedId;
  }

  const unreadOnly = c.req.query("unreadOnly") === "true" || c.req.query("unreadOnly") === "1";
  const starredOnly = c.req.query("starredOnly") === "true" || c.req.query("starredOnly") === "1";
  const originalOnly = c.req.query("originalOnly") === "true" || c.req.query("originalOnly") === "1";
  const mediaOnly = c.req.query("mediaOnly") === "true" || c.req.query("mediaOnly") === "1";

  let since: number | undefined;
  const daysRaw = Number(c.req.query("days") ?? 0);
  const sinceRaw = Number(c.req.query("since") ?? 0);
  if (Number.isFinite(sinceRaw) && sinceRaw > 0) {
    since = sinceRaw;
  } else if (Number.isFinite(daysRaw) && daysRaw > 0 && daysRaw <= 3650) {
    since = Date.now() - daysRaw * 86_400_000;
  }

  const q = c.req.query("q")?.trim() || undefined;
  const cursor = c.req.query("cursor")?.trim() || undefined;
  const limitRaw = Number(c.req.query("limit") ?? 30);
  const limit = Number.isFinite(limitRaw) ? limitRaw : 30;

  const data = await listPosts(c.env.DB, {
    uid,
    groupId,
    unreadOnly,
    starredOnly,
    originalOnly,
    mediaOnly,
    since,
    q,
    cursor,
    limit,
  });
  return c.json(data);
});

api.get("/posts/:id", async (c) => {
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: "无效的微博 ID" }, 400);
  }
  const post = await getPostById(c.env.DB, id);
  if (!post) {
    return c.json({ error: "未找到该微博" }, 404);
  }
  return c.json({ post });
});

api.post("/posts/:id/expand", async (c) => {
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: "无效的微博 ID" }, 400);
  }
  const post = await getPostById(c.env.DB, id);
  if (!post) {
    return c.json({ error: "未找到该微博" }, 404);
  }

  let changed = false;
  let nextHtml: string | undefined;
  let nextPlain: string | undefined;
  let nextRetweeted = post.retweeted;

  if (post.isLongText || post.textPlain.includes("全文")) {
    const extended = await fetchLongText(post.mid, c.env.DB);
    if (extended) {
      nextHtml = sanitizeWeiboHtml(extended);
      nextPlain = htmlToPlainText(extended);
      changed = true;
    }
  }

  if (
    post.retweeted &&
    !post.retweeted.isDeleted &&
    post.retweeted.mid &&
    (post.retweeted.isLongText || post.retweeted.textPlain.includes("全文"))
  ) {
    const rtExtended = await fetchLongText(post.retweeted.mid, c.env.DB);
    if (rtExtended) {
      nextRetweeted = {
        ...post.retweeted,
        textHtml: sanitizeWeiboHtml(rtExtended),
        textPlain: htmlToPlainText(rtExtended),
      };
      changed = true;
    }
  }

  if (changed) {
    await updatePostExpandedText(c.env.DB, id, {
      ...(nextHtml !== undefined ? { textHtml: nextHtml } : {}),
      ...(nextPlain !== undefined ? { textPlain: nextPlain } : {}),
      ...(nextRetweeted !== post.retweeted ? { retweeted: nextRetweeted } : {}),
    });
  }

  const refreshed = (await getPostById(c.env.DB, id)) ?? post;
  return c.json({ ok: true, expanded: changed, post: refreshed });
});

api.patch("/posts/:id/read", async (c) => {
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: "无效的微博 ID" }, 400);
  }
  const rawBody = await c.req.json().catch(() => null);
  const parsed = validateReadStateBody(rawBody);
  if (!parsed.ok) {
    return c.json({ error: parsed.error }, 400);
  }
  const updated = await setPostReadState(c.env.DB, id, parsed.data.isRead);
  if (!updated) {
    return c.json({ error: "未找到该微博" }, 404);
  }
  return c.json({ ok: true, isRead: parsed.data.isRead });
});

api.patch("/posts/:id/star", async (c) => {
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: "无效的微博 ID" }, 400);
  }
  const rawBody = await c.req.json().catch(() => null);
  const parsed = validateStarStateBody(rawBody);
  if (!parsed.ok) {
    return c.json({ error: parsed.error }, 400);
  }
  const res = await setPostStarState(c.env.DB, id, parsed.data.isStarred);
  if (!res.updated) {
    return c.json({ error: "未找到该微博" }, 404);
  }
  return c.json({ ok: true, isStarred: parsed.data.isStarred, starredAt: res.starredAt });
});

api.post("/posts/mark-all-read", async (c) => {
  const rawBody = await c.req.json().catch(() => ({}));
  const filter = validateMarkAllReadBody(rawBody);
  const updatedCount = await markAllRead(c.env.DB, filter);
  return c.json({ ok: true, updatedCount });
});

api.get("/settings", async (c) => {
  return c.json(await buildSettingsDto(c.env));
});

api.put("/settings", async (c) => {
  const rawBody = await c.req.json().catch(() => null);
  const parsed = validateUpdateSettingsBody(rawBody);
  if (!parsed.ok) {
    return c.json({ error: parsed.error }, 400);
  }

  if (parsed.data.weiboCookie !== undefined) {
    const trimmed = parsed.data.weiboCookie?.trim() ?? "";
    if (!trimmed) {
      await deleteSetting(c.env.DB, CUSTOM_COOKIE_KEY);
    } else {
      await setSetting(c.env.DB, CUSTOM_COOKIE_KEY, trimmed);
    }
  }

  if (parsed.data.clearVisitorCache) {
    await clearVisitorCookieCache(c.env.DB);
  }

  if (parsed.data.retentionDays !== undefined) {
    await setSetting(c.env.DB, RETENTION_DAYS_KEY, String(parsed.data.retentionDays));
  }

  if (parsed.data.newPassword) {
    const authState = await isAuthInitialized(c.env);
    if (authState.usesEnvPassword) {
      return c.json({ error: "当前使用环境变量 ACCESS_PASSWORD，无法在网页内修改" }, 400);
    }
    if (!parsed.data.currentPassword) {
      return c.json({ error: "修改口令时请输入当前口令" }, 400);
    }
    const ok = await verifyPassword(c.env, parsed.data.currentPassword);
    if (!ok) {
      return c.json({ error: "当前口令错误" }, 401);
    }
    await updateStoredPassword(c.env, parsed.data.newPassword);
  }

  return c.json({
    ok: true,
    settings: await buildSettingsDto(c.env),
  });
});

api.post("/settings/test-cookie", async (c) => {
  const rawBody = await c.req.json().catch(() => null);
  const parsed = validateTestCookieBody(rawBody);
  if (!parsed.ok) {
    return c.json({ error: parsed.error }, 400);
  }
  const health = await listSubscriptionHealth(c.env.DB);
  const testUid = health[0]?.weiboUid ?? "2656274875";
  const result = await testWeiboCookie(c.env.DB, {
    candidateCookie: parsed.data.cookie,
    testUid,
  });
  return c.json(result);
});

api.post("/settings/rss-token", async (c) => {
  const token = generateRandomHexToken(24);
  await setSetting(c.env.DB, RSS_FEED_TOKEN_KEY, token);
  return c.json({
    ok: true,
    rssToken: token,
    settings: await buildSettingsDto(c.env),
  });
});

api.delete("/settings/rss-token", async (c) => {
  await deleteSetting(c.env.DB, RSS_FEED_TOKEN_KEY);
  return c.json({
    ok: true,
    rssToken: null,
    settings: await buildSettingsDto(c.env),
  });
});

api.post("/maintenance/cleanup", async (c) => {
  const rawBody = await c.req.json().catch(() => null);
  const parsed = validateCleanupBody(rawBody);
  if (!parsed.ok) {
    return c.json({ error: parsed.error }, 400);
  }

  let retentionDays = parsed.data.retentionDays;
  if (retentionDays === undefined) {
    const stored = Number((await getSetting(c.env.DB, RETENTION_DAYS_KEY)) ?? 0);
    retentionDays = Number.isFinite(stored) ? stored : 0;
  }
  if (!retentionDays || retentionDays <= 0) {
    return c.json({ error: "请先选择大于 0 的保留天数后再执行清理" }, 400);
  }

  const deletedCount = await cleanupOldPosts(c.env.DB, retentionDays);
  const now = Date.now();
  await Promise.all([
    setSetting(c.env.DB, LAST_CLEANUP_AT_KEY, String(now)),
    setSetting(c.env.DB, LAST_CLEANUP_DELETED_KEY, String(deletedCount)),
  ]);
  const remainingPosts = await countAllPosts(c.env.DB);

  return c.json({
    ok: true,
    deletedCount,
    remainingPosts,
    retentionDays,
  });
});

api.get("/export/subscriptions", async (c) => {
  const data = await listSubscriptionsWithCounts(c.env.DB);
  const groupNameById = new Map(data.groups.map((g) => [g.id, g.name]));
  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    groups: data.groups.map((g) => ({
      name: g.name,
      sortOrder: g.sortOrder,
    })),
    subscriptions: data.subscriptions.map((s) => ({
      weiboUid: s.weiboUid,
      screenName: s.screenName,
      groupName: s.groupId !== null ? groupNameById.get(s.groupId) ?? null : null,
    })),
  };

  return new Response(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="weibo-reader-subscriptions.json"',
      "Cache-Control": "no-store",
    },
  });
});

api.post("/import/subscriptions", async (c) => {
  const rawBody = await c.req.json().catch(() => null);
  const parsed = validateImportSubscriptionsBody(rawBody);
  if (!parsed.ok) {
    return c.json({ error: parsed.error }, 400);
  }

  const existingGroups = await listGroupsRaw(c.env.DB);
  const groupIdByName = new Map(existingGroups.map((g) => [g.name, g.id]));
  let groupsCreated = 0;

  const neededGroupNames = new Set<string>();
  for (const g of parsed.data.groups) {
    neededGroupNames.add(g.name);
  }
  for (const s of parsed.data.subscriptions) {
    if (s.groupName) neededGroupNames.add(s.groupName);
  }

  for (const name of neededGroupNames) {
    if (!groupIdByName.has(name)) {
      const created = await createGroup(c.env.DB, name);
      groupIdByName.set(created.name, created.id);
      groupsCreated++;
    }
  }

  let subscriptionsAdded = 0;
  let subscriptionsUpdated = 0;
  let subscriptionsSkipped = 0;

  for (const item of parsed.data.subscriptions) {
    const targetGroupId = item.groupName ? groupIdByName.get(item.groupName) ?? null : null;
    const existing = await getSubscriptionByUid(c.env.DB, item.weiboUid);
    if (existing) {
      if (targetGroupId !== null && existing.groupId === null) {
        await setSubscriptionGroup(c.env.DB, item.weiboUid, targetGroupId);
        subscriptionsUpdated++;
      } else {
        subscriptionsSkipped++;
      }
      continue;
    }

    await upsertSubscription(c.env.DB, {
      weiboUid: item.weiboUid,
      groupId: targetGroupId,
      containerId: `107603${item.weiboUid}`,
      screenName: item.screenName ?? `用户 ${item.weiboUid}`,
      avatarUrl: null,
      description: null,
      verified: false,
      verifiedReason: null,
      followersCount: null,
    });
    subscriptionsAdded++;
  }

  return c.json({
    ok: true,
    groupsCreated,
    subscriptionsAdded,
    subscriptionsUpdated,
    subscriptionsSkipped,
  });
});

api.get("/export/starred", async (c) => {
  const format = c.req.query("format")?.toLowerCase() === "json" ? "json" : "markdown";
  const posts = await listAllStarredPosts(c.env.DB, 1000);

  if (format === "json") {
    return new Response(
      JSON.stringify(
        {
          version: 1,
          exportedAt: new Date().toISOString(),
          count: posts.length,
          posts,
        },
        null,
        2
      ),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": 'attachment; filename="weibo-reader-starred.json"',
          "Cache-Control": "no-store",
        },
      }
    );
  }

  const md = renderStarredMarkdown(posts);
  return new Response(md, {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": 'attachment; filename="weibo-reader-starred.md"',
      "Cache-Control": "no-store",
    },
  });
});

function isAllowedMediaHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return MEDIA_ALLOWED_SUFFIXES.some(
    (suffix) => lower === suffix || lower.endsWith(`.${suffix}`)
  );
}

api.get("/media/proxy", async (c) => {
  const rawUrl = c.req.query("url")?.trim();
  if (!rawUrl) {
    return c.json({ error: "缺少媒体 URL" }, 400);
  }

  let target: URL;
  try {
    target = new URL(rawUrl.startsWith("//") ? `https:${rawUrl}` : rawUrl);
  } catch {
    return c.json({ error: "无效的媒体 URL" }, 400);
  }

  if (target.protocol !== "https:" && target.protocol !== "http:") {
    return c.json({ error: "不支持的协议" }, 400);
  }
  if (!isAllowedMediaHost(target.hostname)) {
    return c.json({ error: "不允许代理该域名" }, 403);
  }
  target.protocol = "https:";

  const rangeHeader = c.req.header("range");
  const cache = caches.default;
  const cacheKey = new Request(
    `https://media-cache.internal/?url=${encodeURIComponent(target.toString())}`,
    { method: "GET" }
  );

  if (!rangeHeader) {
    const cached = await cache.match(cacheKey);
    if (cached) {
      return cached;
    }
  }

  const upstreamHeaders: Record<string, string> = {
    "User-Agent": DEFAULT_UA,
    Referer: "https://weibo.com/",
    Accept: "image/avif,image/webp,image/apng,image/*,video/*;q=0.8,*/*;q=0.5",
  };
  if (rangeHeader) {
    upstreamHeaders["Range"] = rangeHeader;
  }

  const upstream = await fetch(target.toString(), {
    method: "GET",
    headers: upstreamHeaders,
  });

  if (!upstream.ok && upstream.status !== 206) {
    return new Response("Media fetch failed", { status: upstream.status });
  }

  const contentType = upstream.headers.get("content-type") ?? "";
  if (
    !contentType.toLowerCase().startsWith("image/") &&
    !contentType.toLowerCase().startsWith("video/")
  ) {
    return c.json({ error: "上游资源不是图片或视频" }, 415);
  }

  const respHeaders = new Headers();
  respHeaders.set("Content-Type", contentType);
  respHeaders.set("X-Content-Type-Options", "nosniff");
  respHeaders.set("Cache-Control", "public, max-age=86400, s-maxage=86400");

  for (const h of ["content-length", "content-range", "accept-ranges", "etag"]) {
    const v = upstream.headers.get(h);
    if (v) respHeaders.set(h, v);
  }

  const response = new Response(upstream.body, {
    status: upstream.status,
    headers: respHeaders,
  });

  if (upstream.status === 200 && !rangeHeader && contentType.toLowerCase().startsWith("image/")) {
    c.executionCtx.waitUntil(cache.put(cacheKey, response.clone()));
  }

  return response;
});

app.route("/api", api);

async function runScheduledSync(controller: ScheduledController, env: AppEnv): Promise<void> {
  console.log(
    JSON.stringify({
      message: "cron trigger started",
      cron: controller.cron,
      scheduledTime: controller.scheduledTime,
    })
  );
  try {
    await syncBatchSubscriptions(env.DB, {
      triggerType: "cron",
      maxBatch: 8,
    });

    const retentionRaw = await getSetting(env.DB, RETENTION_DAYS_KEY);
    const retentionDays = Math.max(0, Number(retentionRaw ?? 0) || 0);
    if (retentionDays > 0) {
      const deletedCount = await cleanupOldPosts(env.DB, retentionDays);
      if (deletedCount > 0) {
        const now = Date.now();
        await Promise.all([
          setSetting(env.DB, LAST_CLEANUP_AT_KEY, String(now)),
          setSetting(env.DB, LAST_CLEANUP_DELETED_KEY, String(deletedCount)),
        ]);
        console.log(
          JSON.stringify({
            message: "cron auto-cleanup completed",
            retentionDays,
            deletedCount,
          })
        );
      }
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        message: "cron trigger failed",
        cron: controller.cron,
        error: err instanceof Error ? err.message : String(err),
      })
    );
  }
}

export default {
  fetch: app.fetch,
  async scheduled(controller: ScheduledController, env: AppEnv, ctx: ExecutionContext) {
    ctx.waitUntil(runScheduledSync(controller, env));
  },
} satisfies ExportedHandler<AppEnv>;
