import type {
  CookieTestResultDto,
  MediaItem,
  PageInfo,
  RetweetedPost,
} from "../../shared/types";
import type { NewPostRecord, UpsertSubscriptionInput } from "../db/queries";
import { DEFAULT_UA, DESKTOP_UA, getWeiboCookie } from "./cookie";
import { htmlToPlainText, parseWeiboDate, sanitizeWeiboHtml } from "./sanitize";

interface WeiboTab {
  tabKey?: string;
  containerid?: string;
}

interface WeiboUserRaw {
  id?: number | string;
  idstr?: string;
  screen_name?: string;
  profile_image_url?: string;
  avatar_hd?: string;
  description?: string;
  verified?: boolean;
  verified_reason?: string;
  followers_count?: number | string;
}

interface WeiboPicRaw {
  type?: string;
  url?: string;
  videoSrc?: string;
  large?: {
    url?: string;
    geo?: { width?: number | string; height?: number | string };
  };
  geo?: { width?: number | string; height?: number | string };
}

interface WeiboPageInfoRaw {
  type?: string;
  page_title?: string;
  title?: string;
  content1?: string;
  content2?: string;
  page_url?: string;
  page_pic?: { url?: string } | string;
  media_info?: {
    stream_url?: string;
    stream_url_hd?: string;
    h5_url?: string;
  };
  urls?: {
    mp4_720p_mp4?: string;
    mp4_hd_mp4?: string;
    mp4_ld_mp4?: string;
  };
}

interface WeiboMblogRaw {
  id?: string | number;
  mid?: string | number;
  bid?: string;
  created_at?: string;
  text?: string;
  isLongText?: boolean;
  isTop?: number;
  source?: string;
  reposts_count?: number;
  comments_count?: number;
  attitudes_count?: number;
  pics?: WeiboPicRaw[];
  page_info?: WeiboPageInfoRaw;
  user?: WeiboUserRaw | null;
  retweeted_status?: WeiboMblogRaw;
  deleted?: string | number;
  visible?: { type?: number };
}

interface ContainerIndexResponse {
  ok?: number;
  msg?: string;
  data?: {
    userInfo?: WeiboUserRaw;
    tabsInfo?: { tabs?: WeiboTab[] };
    cards?: Array<{ card_type?: number; mblog?: WeiboMblogRaw }>;
  };
}

interface ExtendResponse {
  ok?: number;
  data?: {
    longTextContent?: string;
  };
}

interface PcProfileInfoResponse {
  ok?: number;
  data?: {
    user?: {
      id?: number | string;
      idstr?: string;
    };
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toHttpsUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  if (trimmed.startsWith("http://")) return `https://${trimmed.slice(7)}`;
  return trimmed;
}

function buildWeiboHeaders(url: string, referer: string, cookie: string): Record<string, string> {
  const isMobile = url.includes("m.weibo.cn");
  const headers: Record<string, string> = {
    "User-Agent": isMobile ? DEFAULT_UA : DESKTOP_UA,
    Accept: "application/json, text/plain, */*",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    Referer: referer,
    "X-Requested-With": "XMLHttpRequest",
    Cookie: cookie,
  };
  if (isMobile) {
    headers["MWeibo-Pwa"] = "1";
  }
  return headers;
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function weiboFetchJson<T>(
  url: string,
  referer: string,
  db: D1Database
): Promise<T> {
  let cookieResult = await getWeiboCookie(db);
  let customRejected = false;
  let lastStatus = 0;
  let lastWasLoginRedirect = false;

  // Up to 3 attempts: first with current (custom or cached visitor) cookie, then
  // retrying with freshly minted visitor cookies on 302/403/418/432 or ok:-100.
  for (let attempt = 0; attempt < 3; attempt++) {
    const resp = await fetch(url, {
      method: "GET",
      redirect: "manual",
      headers: buildWeiboHeaders(url, referer, cookieResult.cookie),
    });
    lastStatus = resp.status;

    const contentType = resp.headers.get("content-type") ?? "";
    const isJson = contentType.includes("json");
    let jsonBody: ({ ok?: number } & T) | null = null;
    if (isJson) {
      try {
        jsonBody = (await resp.json()) as { ok?: number } & T;
      } catch {
        jsonBody = null;
      }
    }

    const nonJsonOk = resp.ok && !isJson;
    const rejected =
      resp.status === 302 ||
      resp.status === 403 ||
      resp.status === 418 ||
      resp.status === 432 ||
      nonJsonOk ||
      jsonBody?.ok === -100;

    if (rejected) {
      if (resp.status === 302 || jsonBody?.ok === -100) lastWasLoginRedirect = true;
      if (cookieResult.source === "custom") customRejected = true;

      if (attempt < 2) {
        await sleepMs(250 * (attempt + 1));
        try {
          cookieResult = await getWeiboCookie(db, {
            forceRefresh: true,
            preferVisitor: true,
          });
        } catch {
          // Keep trying once more; next attempt will re-throw mint or fetch error.
        }
        continue;
      }

      break;
    }

    if (!resp.ok) {
      throw new Error(`请求微博接口失败（HTTP ${resp.status}）`);
    }
    if (!isJson || jsonBody === null) {
      throw new Error("微博接口返回了非 JSON 页面（可能触发验证或风控）");
    }
    return jsonBody as T;
  }

  if (customRejected && lastWasLoginRedirect) {
    throw new Error(
      `自定义微博 Cookie 登录态已失效（ok:-100/302），已自动回退访客态重试仍受限（HTTP ${lastStatus}），请在设置中更新 Cookie 或清除自定义 Cookie`
    );
  }
  throw new Error(
    `微博接口拒绝访问或触发风控（HTTP ${lastStatus}），访客凭证刷新后重试仍受限，请稍后重试`
  );
}

export async function resolveWeiboUid(rawInput: string, db: D1Database): Promise<string> {
  const input = rawInput.trim();
  if (!input) {
    throw new Error("请输入微博用户 UID 或主页链接");
  }

  if (/^\d{5,15}$/.test(input)) {
    return input;
  }

  // Extract UID directly from common URL formats
  const uidPatterns = [
    /(?:^|\/)(?:u|profile)\/(\d{5,15})(?:[/?#]|$)/i,
    /\/p\/100505(\d{5,15})(?:[/?#]|$)/i,
    /[?&]uid=(\d{5,15})(?:&|$)/i,
  ];
  for (const pat of uidPatterns) {
    const match = input.match(pat);
    if (match) return match[1];
  }

  // Resolve screen name URL: weibo.com/n/昵称
  const screenNameMatch = input.match(/weibo\.(?:com|cn)\/n\/([^/?#]+)/i);
  if (screenNameMatch) {
    const screenName = decodeURIComponent(screenNameMatch[1]);
    const url = `https://weibo.com/ajax/profile/info?screen_name=${encodeURIComponent(screenName)}`;
    const json = await weiboFetchJson<PcProfileInfoResponse>(url, "https://weibo.com/", db);
    const id = json.data?.user?.idstr ?? json.data?.user?.id;
    if (id) return String(id);
    throw new Error(`未找到昵称为「${screenName}」的微博用户`);
  }

  // Resolve custom domain URL: weibo.com/customdomain
  const customMatch = input.match(/weibo\.(?:com|cn)\/([a-zA-Z0-9_.-]+)(?:[/?#]|$)/i);
  if (customMatch) {
    const slug = customMatch[1];
    if (!["u", "n", "p", "profile", "detail", "status", "home", "mygroups"].includes(slug.toLowerCase())) {
      const url = `https://weibo.com/ajax/profile/info?custom=${encodeURIComponent(slug)}`;
      const json = await weiboFetchJson<PcProfileInfoResponse>(url, "https://weibo.com/", db);
      const id = json.data?.user?.idstr ?? json.data?.user?.id;
      if (id) return String(id);
    }
  }

  throw new Error("无法从输入中解析出微博 UID，请输入纯数字 UID 或完整的用户主页链接");
}

function parseUserProfile(uid: string, data: ContainerIndexResponse["data"]): UpsertSubscriptionInput {
  const userInfo = data?.userInfo;
  if (!userInfo) {
    throw new Error(`未能获取用户 ${uid} 的资料，可能账号不存在或仅登录后可见`);
  }
  const tabs = data?.tabsInfo?.tabs ?? [];
  const weiboTab = tabs.find((t) => t.tabKey === "weibo" && t.containerid);
  const containerId = weiboTab?.containerid ?? `107603${uid}`;
  const followersRaw = userInfo.followers_count;

  return {
    weiboUid: String(userInfo.idstr ?? userInfo.id ?? uid),
    containerId,
    screenName: userInfo.screen_name?.trim() || `用户 ${uid}`,
    avatarUrl: toHttpsUrl(userInfo.avatar_hd ?? userInfo.profile_image_url),
    description: userInfo.description?.trim() || null,
    verified: Boolean(userInfo.verified),
    verifiedReason: userInfo.verified_reason?.trim() || null,
    followersCount: followersRaw !== undefined && followersRaw !== null ? String(followersRaw) : null,
  };
}

export async function fetchUserProfile(
  uid: string,
  db: D1Database
): Promise<UpsertSubscriptionInput> {
  const url = `https://m.weibo.cn/api/container/getIndex?type=uid&value=${encodeURIComponent(uid)}`;
  const json = await weiboFetchJson<ContainerIndexResponse>(url, `https://m.weibo.cn/u/${uid}`, db);
  if (json.ok !== 1) {
    throw new Error(json.msg ? `获取博主资料失败：${json.msg}` : `未找到微博用户 ${uid}`);
  }
  return parseUserProfile(uid, json.data);
}

export async function fetchLongText(postId: string, db: D1Database): Promise<string | null> {
  try {
    const url = `https://m.weibo.cn/statuses/extend?id=${encodeURIComponent(postId)}`;
    const json = await weiboFetchJson<ExtendResponse>(
      url,
      `https://m.weibo.cn/detail/${postId}`,
      db
    );
    if (json.ok === 1 && json.data?.longTextContent) {
      return json.data.longTextContent;
    }
    return null;
  } catch (err) {
    console.error(
      JSON.stringify({
        message: "fetchLongText failed",
        postId,
        error: err instanceof Error ? err.message : String(err),
      })
    );
    return null;
  }
}

function parseMedia(pics?: WeiboPicRaw[]): MediaItem[] {
  if (!Array.isArray(pics) || pics.length === 0) return [];
  const items: MediaItem[] = [];
  for (const pic of pics) {
    const url = toHttpsUrl(pic.url);
    const largeUrl = toHttpsUrl(pic.large?.url ?? pic.url);
    if (!url || !largeUrl) continue;
    const videoUrl = toHttpsUrl(pic.videoSrc);
    const widthNum = Number(pic.large?.geo?.width ?? pic.geo?.width);
    const heightNum = Number(pic.large?.geo?.height ?? pic.geo?.height);

    items.push({
      type: pic.type === "livephoto" || videoUrl ? "livephoto" : "image",
      url,
      largeUrl,
      ...(videoUrl ? { videoUrl } : {}),
      ...(Number.isFinite(widthNum) && widthNum > 0 ? { width: widthNum } : {}),
      ...(Number.isFinite(heightNum) && heightNum > 0 ? { height: heightNum } : {}),
    });
  }
  return items;
}

function parsePageInfo(raw?: WeiboPageInfoRaw): PageInfo | null {
  if (!raw) return null;
  const picUrl =
    typeof raw.page_pic === "string"
      ? toHttpsUrl(raw.page_pic)
      : toHttpsUrl(raw.page_pic?.url);
  const videoUrl = toHttpsUrl(
    raw.urls?.mp4_ld_mp4 ?? raw.media_info?.stream_url ?? raw.urls?.mp4_hd_mp4
  );
  const videoHdUrl = toHttpsUrl(
    raw.urls?.mp4_720p_mp4 ?? raw.urls?.mp4_hd_mp4 ?? raw.media_info?.stream_url_hd ?? videoUrl
  );
  const url = toHttpsUrl(raw.page_url ?? raw.media_info?.h5_url);

  if (raw.type === "video" || videoUrl || videoHdUrl) {
    return {
      type: "video",
      title: raw.page_title ?? raw.title,
      subtitle: raw.content1 ?? raw.content2,
      url: url ?? undefined,
      picUrl: picUrl ?? undefined,
      videoUrl: videoUrl ?? undefined,
      videoHdUrl: videoHdUrl ?? undefined,
    };
  }

  if (raw.type === "article" || raw.page_title || raw.title) {
    return {
      type: raw.type === "article" ? "article" : "webpage",
      title: raw.page_title ?? raw.title,
      subtitle: raw.content1 ?? raw.content2,
      url: url ?? undefined,
      picUrl: picUrl ?? undefined,
    };
  }

  return null;
}

function parseRetweeted(
  raw: WeiboMblogRaw | undefined,
  fullTextOverride?: string | null
): RetweetedPost | null {
  if (!raw) return null;
  const rawText = fullTextOverride ?? raw.text ?? "";
  const textHtml = sanitizeWeiboHtml(rawText);
  const textPlain = htmlToPlainText(rawText);
  const isDeleted =
    !raw.user ||
    raw.deleted === "1" ||
    raw.deleted === 1 ||
    raw.visible?.type === 1 ||
    (!raw.user && /已删除|暂不可见|无法查看|抱歉/.test(textPlain));
  const rtUid = raw.user?.idstr ?? raw.user?.id;
  const mid = String(raw.mid ?? raw.id ?? "");
  const originalUrl =
    rtUid && raw.bid
      ? `https://weibo.com/${rtUid}/${raw.bid}`
      : mid
        ? `https://m.weibo.cn/detail/${mid}`
        : null;

  return {
    mid,
    bid: raw.bid ?? null,
    weiboUid: rtUid ? String(rtUid) : null,
    screenName: raw.user?.screen_name?.trim() || "原微博",
    avatarUrl: toHttpsUrl(raw.user?.profile_image_url),
    publishedAt: raw.created_at ? parseWeiboDate(raw.created_at) : null,
    textHtml,
    textPlain,
    isLongText: Boolean(raw.isLongText),
    isDeleted,
    media: parseMedia(raw.pics),
    pageInfo: parsePageInfo(raw.page_info),
    originalUrl,
    repostsCount: Number(raw.reposts_count ?? 0),
    commentsCount: Number(raw.comments_count ?? 0),
    attitudesCount: Number(raw.attitudes_count ?? 0),
  };
}

export interface FetchPostsResult {
  posts: NewPostRecord[];
  seenMids: string[];
}

export async function fetchUserPosts(
  uid: string,
  containerId: string,
  db: D1Database,
  existingMids: Set<string>,
  options?: { maxExtendCalls?: number }
): Promise<FetchPostsResult> {
  const url =
    `https://m.weibo.cn/api/container/getIndex?type=uid&value=${encodeURIComponent(uid)}` +
    `&containerid=${encodeURIComponent(containerId)}`;
  const json = await weiboFetchJson<ContainerIndexResponse>(url, `https://m.weibo.cn/u/${uid}`, db);
  if (json.ok !== 1) {
    // Some users legitimately have empty timelines where ok === 0 and msg === "这里还没有内容"
    if (json.msg && json.msg.includes("还没有内容")) {
      return { posts: [], seenMids: [] };
    }
    throw new Error(json.msg ? `获取微博列表失败：${json.msg}` : `获取用户 ${uid} 微博失败`);
  }

  const cards = json.data?.cards ?? [];
  const mblogs = cards
    .filter((c) => c.card_type === 9 && c.mblog)
    .map((c) => c.mblog as WeiboMblogRaw);

  const seenMids = mblogs
    .map((m) => String(m.mid ?? m.id ?? ""))
    .filter((id) => id.length > 0);

  const maxExtendCalls = options?.maxExtendCalls ?? 5;
  let extendCalls = 0;
  const posts: NewPostRecord[] = [];

  for (const mblog of mblogs) {
    const mid = String(mblog.mid ?? mblog.id ?? "");
    if (!mid) continue;
    if (existingMids.has(mid)) continue;

    let rawText = mblog.text ?? "";
    if (mblog.isLongText && extendCalls < maxExtendCalls) {
      if (extendCalls > 0) await sleep(150);
      extendCalls++;
      const extended = await fetchLongText(String(mblog.id ?? mid), db);
      if (extended) rawText = extended;
    }

    let retweetFullText: string | null = null;
    const rt = mblog.retweeted_status;
    if (rt && rt.isLongText && rt.id && extendCalls < maxExtendCalls) {
      if (extendCalls > 0) await sleep(150);
      extendCalls++;
      retweetFullText = await fetchLongText(String(rt.id), db);
    }

    const textHtml = sanitizeWeiboHtml(rawText);
    const textPlain = htmlToPlainText(rawText);
    const sourceClient = mblog.source ? htmlToPlainText(mblog.source) || null : null;

    posts.push({
      mid,
      bid: mblog.bid ?? null,
      weiboUid: uid,
      publishedAt: parseWeiboDate(mblog.created_at),
      textHtml,
      textPlain,
      isLongText: Boolean(mblog.isLongText),
      isTop: mblog.isTop === 1,
      isRetweet: Boolean(rt),
      retweeted: parseRetweeted(rt, retweetFullText),
      media: parseMedia(mblog.pics),
      pageInfo: parsePageInfo(mblog.page_info),
      sourceClient,
      repostsCount: Number(mblog.reposts_count ?? 0),
      commentsCount: Number(mblog.comments_count ?? 0),
      attitudesCount: Number(mblog.attitudes_count ?? 0),
    });
  }

  return { posts, seenMids };
}

/**
 * Tests either a candidate custom cookie string or the currently active cookie
 * (custom or visitor) against Weibo's profile endpoint.
 */
export async function testWeiboCookie(
  db: D1Database,
  options?: { candidateCookie?: string; testUid?: string }
): Promise<CookieTestResultDto> {
  const testUid = options?.testUid?.trim() || "2656274875";
  const startedAt = Date.now();

  let cookieStr: string;
  let source: "custom" | "visitor";

  if (options?.candidateCookie && options.candidateCookie.trim()) {
    cookieStr = options.candidateCookie.trim();
    source = "custom";
  } else {
    try {
      const resolved = await getWeiboCookie(db);
      cookieStr = resolved.cookie;
      source = resolved.source;
    } catch (err) {
      return {
        ok: false,
        source: "visitor",
        testedUid: testUid,
        latencyMs: Date.now() - startedAt,
        message: err instanceof Error ? err.message : "获取访客凭证失败",
      };
    }
  }

  const url = `https://m.weibo.cn/api/container/getIndex?type=uid&value=${encodeURIComponent(testUid)}`;
  try {
    const resp = await fetch(url, {
      method: "GET",
      redirect: "manual",
      headers: buildWeiboHeaders(url, `https://m.weibo.cn/u/${testUid}`, cookieStr),
    });
    const latencyMs = Date.now() - startedAt;
    const contentType = resp.headers.get("content-type") ?? "";

    if (resp.status === 302) {
      return {
        ok: false,
        source,
        testedUid: testUid,
        latencyMs,
        message: "触发登录/访客跳转（HTTP 302），Cookie 可能已失效",
      };
    }
    if (resp.status === 403 || resp.status === 418 || resp.status === 432) {
      return {
        ok: false,
        source,
        testedUid: testUid,
        latencyMs,
        message: `微博接口拒绝访问（HTTP ${resp.status}），可能受风控或凭证失效`,
      };
    }
    if (!resp.ok) {
      return {
        ok: false,
        source,
        testedUid: testUid,
        latencyMs,
        message: `微博接口返回异常状态（HTTP ${resp.status}）`,
      };
    }
    if (!contentType.includes("json")) {
      return {
        ok: false,
        source,
        testedUid: testUid,
        latencyMs,
        message: "微博返回了非 JSON 页面（可能触发验证或风控）",
      };
    }

    const json = (await resp.json()) as ContainerIndexResponse;
    if (json.ok === -100) {
      return {
        ok: false,
        source,
        testedUid: testUid,
        latencyMs,
        message:
          "Cookie 登录态已失效（微博返回 ok:-100，需重新登录）；公开博主可清除自定义 Cookie 使用访客态",
      };
    }
    if (json.ok !== 1 || !json.data?.userInfo) {
      return {
        ok: false,
        source,
        testedUid: testUid,
        latencyMs,
        message: json.msg
          ? `微博接口返回错误：${json.msg}`
          : `未返回有效用户信息（ok=${json.ok ?? "null"}）`,
      };
    }

    const screenName = json.data.userInfo.screen_name?.trim() || `UID ${testUid}`;
    return {
      ok: true,
      source,
      testedUid: testUid,
      screenName,
      latencyMs,
      message: `凭证可用（已成功读取「${screenName}」，耗时 ${latencyMs}ms）`,
    };
  } catch (err) {
    return {
      ok: false,
      source,
      testedUid: testUid,
      latencyMs: Date.now() - startedAt,
      message: err instanceof Error ? err.message : "网络请求失败",
    };
  }
}

