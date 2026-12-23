import type {
  AuthStatusDto,
  CleanupResultDto,
  CookieTestResultDto,
  GroupDto,
  ImportSubscriptionsResultDto,
  PostDto,
  PostsResponse,
  SettingsDto,
  SubscriptionDto,
  SubscriptionsResponse,
  SyncResultDto,
} from "../shared/types";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(fn: () => void): void {
  unauthorizedHandler = fn;
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const resp = await fetch(path, {
    ...init,
    headers,
    credentials: "same-origin",
  });

  const isJson = (resp.headers.get("content-type") ?? "").includes("json");
  const payload = isJson ? await resp.json().catch(() => null) : null;

  if (!resp.ok) {
    const message =
      (payload && typeof payload === "object" && "error" in payload && String(payload.error)) ||
      `请求失败（HTTP ${resp.status}）`;
    if (resp.status === 401 && !path.startsWith("/api/auth/") && unauthorizedHandler) {
      unauthorizedHandler();
    }
    throw new ApiError(message, resp.status);
  }

  return payload as T;
}

export function proxyMediaUrl(rawUrl: string | null | undefined): string {
  if (!rawUrl) return "";
  if (rawUrl.startsWith("/api/media/proxy")) return rawUrl;
  return `/api/media/proxy?url=${encodeURIComponent(rawUrl)}`;
}

export const api = {
  getAuthStatus: () => requestJson<AuthStatusDto>("/api/auth/status"),
  setupPassword: (password: string) =>
    requestJson<{ ok: boolean }>("/api/auth/setup", {
      method: "POST",
      body: JSON.stringify({ password }),
    }),
  login: (password: string) =>
    requestJson<{ ok: boolean }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ password }),
    }),
  logout: () =>
    requestJson<{ ok: boolean }>("/api/auth/logout", {
      method: "POST",
    }),

  createGroup: (name: string) =>
    requestJson<{ group: GroupDto }>("/api/groups", {
      method: "POST",
      body: JSON.stringify({ name }),
    }),
  updateGroup: (id: number, patch: { name?: string; sortOrder?: number }) =>
    requestJson<{ group: GroupDto }>(`/api/groups/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deleteGroup: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/groups/${id}`, {
      method: "DELETE",
    }),

  getSubscriptions: () => requestJson<SubscriptionsResponse>("/api/subscriptions"),
  addSubscription: (input: string, groupId?: number | null) =>
    requestJson<{
      subscription: SubscriptionDto;
      newPostsCount: number;
      alreadySubscribed: boolean;
    }>("/api/subscriptions", {
      method: "POST",
      body: JSON.stringify(
        groupId !== undefined ? { input, groupId } : { input }
      ),
    }),
  updateSubscriptionGroup: (uid: string, groupId: number | null) =>
    requestJson<{ subscription: SubscriptionDto }>(
      `/api/subscriptions/${encodeURIComponent(uid)}`,
      {
        method: "PATCH",
        body: JSON.stringify({ groupId }),
      }
    ),
  deleteSubscription: (uid: string) =>
    requestJson<{ ok: boolean }>(`/api/subscriptions/${encodeURIComponent(uid)}`, {
      method: "DELETE",
    }),
  refreshSubscription: (uid: string) =>
    requestJson<{ subscription: SubscriptionDto; newPostsCount: number }>(
      `/api/subscriptions/${encodeURIComponent(uid)}/refresh`,
      { method: "POST" }
    ),
  syncAll: () => requestJson<SyncResultDto>("/api/sync", { method: "POST" }),

  getPosts: (params: {
    uid?: string;
    groupId?: number | "ungrouped";
    unreadOnly?: boolean;
    starredOnly?: boolean;
    originalOnly?: boolean;
    mediaOnly?: boolean;
    days?: number;
    q?: string;
    cursor?: string;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params.uid) qs.set("uid", params.uid);
    if (params.groupId !== undefined) qs.set("groupId", String(params.groupId));
    if (params.unreadOnly) qs.set("unreadOnly", "true");
    if (params.starredOnly) qs.set("starredOnly", "true");
    if (params.originalOnly) qs.set("originalOnly", "true");
    if (params.mediaOnly) qs.set("mediaOnly", "true");
    if (params.days && params.days > 0) qs.set("days", String(params.days));
    if (params.q) qs.set("q", params.q);
    if (params.cursor) qs.set("cursor", params.cursor);
    if (params.limit) qs.set("limit", String(params.limit));
    return requestJson<PostsResponse>(`/api/posts?${qs.toString()}`);
  },
  getPost: (id: number) => requestJson<{ post: PostDto }>(`/api/posts/${id}`),
  expandPost: (id: number) =>
    requestJson<{ ok: boolean; expanded: boolean; post: PostDto }>(
      `/api/posts/${id}/expand`,
      { method: "POST" }
    ),
  setPostRead: (id: number, isRead: boolean) =>
    requestJson<{ ok: boolean; isRead: boolean }>(`/api/posts/${id}/read`, {
      method: "PATCH",
      body: JSON.stringify({ isRead }),
    }),
  setPostStar: (id: number, isStarred: boolean) =>
    requestJson<{ ok: boolean; isStarred: boolean; starredAt: number | null }>(
      `/api/posts/${id}/star`,
      {
        method: "PATCH",
        body: JSON.stringify({ isStarred }),
      }
    ),
  markAllRead: (filter?: {
    uid?: string;
    groupId?: number | "ungrouped";
    starredOnly?: boolean;
  }) =>
    requestJson<{ ok: boolean; updatedCount: number }>("/api/posts/mark-all-read", {
      method: "POST",
      body: JSON.stringify(filter ?? {}),
    }),

  getSettings: () => requestJson<SettingsDto>("/api/settings"),
  updateSettings: (payload: {
    weiboCookie?: string | null;
    clearVisitorCache?: boolean;
    currentPassword?: string;
    newPassword?: string;
    retentionDays?: number;
  }) =>
    requestJson<{ ok: boolean; settings: SettingsDto }>("/api/settings", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  testCookie: (cookie?: string) =>
    requestJson<CookieTestResultDto>("/api/settings/test-cookie", {
      method: "POST",
      body: JSON.stringify(cookie ? { cookie } : {}),
    }),
  generateRssToken: () =>
    requestJson<{ ok: boolean; rssToken: string; settings: SettingsDto }>(
      "/api/settings/rss-token",
      { method: "POST" }
    ),
  deleteRssToken: () =>
    requestJson<{ ok: boolean; rssToken: null; settings: SettingsDto }>(
      "/api/settings/rss-token",
      { method: "DELETE" }
    ),
  runCleanup: (retentionDays?: number) =>
    requestJson<CleanupResultDto>("/api/maintenance/cleanup", {
      method: "POST",
      body: JSON.stringify(retentionDays !== undefined ? { retentionDays } : {}),
    }),
  importSubscriptions: (payload: unknown) =>
    requestJson<ImportSubscriptionsResultDto>("/api/import/subscriptions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};

