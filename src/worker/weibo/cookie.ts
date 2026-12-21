import { deleteSetting, getSettingWithMeta, setSetting } from "../db/queries";

export const CUSTOM_COOKIE_KEY = "weibo_custom_cookie";
export const VISITOR_COOKIE_KEY = "weibo_visitor_cookie";

const VISITOR_COOKIE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const DEFAULT_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export interface WeiboCookieResult {
  cookie: string;
  source: "custom" | "visitor";
}

interface GenVisitorResponse {
  retcode?: number;
  data?: {
    sub?: string;
    subp?: string;
  };
}

export async function mintVisitorCookie(): Promise<string> {
  const body = new URLSearchParams({
    cb: "visitor_gray_callback",
    tid: "",
    from: "weibo",
  });

  const resp = await fetch("https://visitor.passport.weibo.cn/visitor/genvisitor2", {
    method: "POST",
    headers: {
      "User-Agent": DEFAULT_UA,
      "Content-Type": "application/x-www-form-urlencoded",
      Referer: "https://visitor.passport.weibo.cn/",
      Accept: "*/*",
    },
    body: body.toString(),
  });

  if (!resp.ok) {
    throw new Error(`获取微博访客凭证失败（HTTP ${resp.status}）`);
  }

  const text = await resp.text();
  const match = text.match(/\(\s*(\{[\s\S]*\})\s*\)/);
  if (!match) {
    throw new Error("微博访客凭证返回格式异常");
  }

  const parsed = JSON.parse(match[1]) as GenVisitorResponse;
  const sub = parsed.data?.sub;
  const subp = parsed.data?.subp ?? "";
  if (!sub) {
    throw new Error("微博访客接口未返回有效 SUB 凭证");
  }

  return `SUB=${sub}; SUBP=${subp}`;
}

export async function getWeiboCookie(
  db: D1Database,
  options?: { forceRefresh?: boolean }
): Promise<WeiboCookieResult> {
  const customMeta = await getSettingWithMeta(db, CUSTOM_COOKIE_KEY);
  const custom = customMeta?.value?.trim();
  if (custom) {
    return { cookie: custom, source: "custom" };
  }

  if (!options?.forceRefresh) {
    const visitorMeta = await getSettingWithMeta(db, VISITOR_COOKIE_KEY);
    if (
      visitorMeta?.value &&
      Date.now() - visitorMeta.updatedAt < VISITOR_COOKIE_TTL_MS
    ) {
      return { cookie: visitorMeta.value, source: "visitor" };
    }
  }

  const fresh = await mintVisitorCookie();
  await setSetting(db, VISITOR_COOKIE_KEY, fresh);
  return { cookie: fresh, source: "visitor" };
}

export async function clearVisitorCookieCache(db: D1Database): Promise<void> {
  await deleteSetting(db, VISITOR_COOKIE_KEY);
}

export function maskCookiePreview(cookie: string | null): string | null {
  if (!cookie) return null;
  const trimmed = cookie.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 20) return `${trimmed.slice(0, 6)}••••`;
  return `${trimmed.slice(0, 14)}••••${trimmed.slice(-8)}`;
}

export { DEFAULT_UA };
