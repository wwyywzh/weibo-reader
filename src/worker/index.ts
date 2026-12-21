import { Hono } from "hono";
import type { AppEnv } from "./env";
import {
  validateAddSubscriptionBody,
  validateCreateGroupBody,
  validateLoginBody,
  validateMarkAllReadBody,
  validateReadStateBody,
  validateSetupBody,
  validateStarStateBody,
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
  createGroup,
  deleteGroup,
  deleteSetting,
  deleteSubscriptionCascade,
  getGroupById,
  getPostById,
  getSettingWithMeta,
  getSubscriptionByUid,
  listPosts,
  listRecentSyncLogs,
  listSubscriptionsWithCounts,
  markAllRead,
  setPostReadState,
  setPostStarState,
  setSetting,
  setSubscriptionGroup,
  updateGroup,
  upsertSubscription,
} from "./db/queries";
import {
  CUSTOM_COOKIE_KEY,
  DEFAULT_UA,
  VISITOR_COOKIE_KEY,
  clearVisitorCookieCache,
  maskCookiePreview,
} from "./weibo/cookie";
import { fetchUserProfile, resolveWeiboUid } from "./weibo/client";
import { syncBatchSubscriptions, syncSingleSubscription } from "./weibo/sync";

const MEDIA_ALLOWED_SUFFIXES = [
  "sinaimg.cn",
  "sinajs.cn",
  "weibocdn.com",
  "weibo.com",
  "weibo.cn",
];

const CRON_SCHEDULE = "*/15 * * * *";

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
  const q = c.req.query("q")?.trim() || undefined;
  const cursor = c.req.query("cursor")?.trim() || undefined;
  const limitRaw = Number(c.req.query("limit") ?? 30);
  const limit = Number.isFinite(limitRaw) ? limitRaw : 30;

  const data = await listPosts(c.env.DB, {
    uid,
    groupId,
    unreadOnly,
    starredOnly,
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
  const [customMeta, visitorMeta, authState, recentSyncLogs] = await Promise.all([
    getSettingWithMeta(c.env.DB, CUSTOM_COOKIE_KEY),
    getSettingWithMeta(c.env.DB, VISITOR_COOKIE_KEY),
    isAuthInitialized(c.env),
    listRecentSyncLogs(c.env.DB, 15),
  ]);

  const hasCustomCookie = Boolean(customMeta?.value?.trim());
  return c.json({
    hasCustomCookie,
    cookieSource: hasCustomCookie ? "custom" : "visitor",
    customCookiePreview: hasCustomCookie ? maskCookiePreview(customMeta?.value ?? null) : null,
    visitorCookieUpdatedAt: visitorMeta?.updatedAt ?? null,
    cronSchedule: CRON_SCHEDULE,
    usesEnvPassword: authState.usesEnvPassword,
    recentSyncLogs,
  });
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

  const [customMeta, visitorMeta, authState, recentSyncLogs] = await Promise.all([
    getSettingWithMeta(c.env.DB, CUSTOM_COOKIE_KEY),
    getSettingWithMeta(c.env.DB, VISITOR_COOKIE_KEY),
    isAuthInitialized(c.env),
    listRecentSyncLogs(c.env.DB, 15),
  ]);

  const hasCustomCookie = Boolean(customMeta?.value?.trim());
  return c.json({
    ok: true,
    settings: {
      hasCustomCookie,
      cookieSource: hasCustomCookie ? "custom" : "visitor",
      customCookiePreview: hasCustomCookie ? maskCookiePreview(customMeta?.value ?? null) : null,
      visitorCookieUpdatedAt: visitorMeta?.updatedAt ?? null,
      cronSchedule: CRON_SCHEDULE,
      usesEnvPassword: authState.usesEnvPassword,
      recentSyncLogs,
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
