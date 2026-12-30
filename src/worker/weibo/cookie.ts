import { deleteSetting, getSettingWithMeta, setSetting } from "../db/queries";

export const CUSTOM_COOKIE_KEY = "weibo_custom_cookie";
export const VISITOR_COOKIE_KEY = "weibo_visitor_cookie";

const VISITOR_COOKIE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const DEFAULT_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 11_0 like Mac OS X) AppleWebKit/604.1.38 (KHTML, like Gecko) Version/11.0 Mobile/15A372 Safari/604.1";
const DESKTOP_UA =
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

/**
 * Mints a full visitor cookie using the browser-equivalent flow (verified against
 * RSSHub's weibo-utils): fetch https://m.weibo.cn/ first to obtain `ver` and
 * `request_id`, submit them to `genvisitor2`, and collect all Set-Cookie entries
 * (SVB/SUB/SUBP/SRT/SRF) plus JSONP sub/subp fallback.
 */
export async function mintVisitorCookie(): Promise<string> {
  const homeResp = await fetch("https://m.weibo.cn/", {
    method: "GET",
    redirect: "manual",
    headers: {
      "User-Agent": DEFAULT_UA,
      Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
    },
  });
  const html = await homeResp.text();
  const ver = html.match(/&ver=(\d+)/)?.[1] ?? "";
  const requestId = html.match(/request_id = "(\w+)"/)?.[1] ?? "";

  const body = new URLSearchParams({
    cb: "visitor_gray_callback",
    ver,
    request_id: requestId,
    tid: "",
    from: "weibo",
    webdriver: "false",
    rid: String(Date.now()),
    return_url: "https://m.weibo.cn/",
  });

  const resp = await fetch("https://visitor.passport.weibo.cn/visitor/genvisitor2", {
    method: "POST",
    headers: {
      "User-Agent": DEFAULT_UA,
      "Content-Type": "application/x-www-form-urlencoded",
      Referer: "https://m.weibo.cn/",
      Accept: "*/*",
    },
    body: body.toString(),
  });

  if (!resp.ok) {
    throw new Error(`获取微博访客凭证失败（HTTP ${resp.status}）`);
  }

  const jar = new Map<string, string>();
  for (const setCookie of resp.headers.getSetCookie()) {
    const pair = setCookie.split(";", 1)[0]?.trim();
    const eq = pair?.indexOf("=") ?? -1;
    if (pair && eq > 0) {
      jar.set(pair.slice(0, eq), pair.slice(eq + 1));
    }
  }

  const text = await resp.text();
  const match = text.match(/\(\s*(\{[\s\S]*\})\s*\)/);
  if (match) {
    try {
      const parsed = JSON.parse(match[1]) as GenVisitorResponse;
      if (parsed.data?.sub && !jar.get("SUB")) jar.set("SUB", parsed.data.sub);
      if (parsed.data?.subp && !jar.get("SUBP")) jar.set("SUBP", parsed.data.subp);
    } catch {
      // Ignore malformed JSONP if Set-Cookie already supplied SUB.
    }
  }

  if (!jar.get("SUB")) {
    throw new Error("微博访客接口未返回有效 SUB 凭证");
  }

  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

export async function getWeiboCookie(
  db: D1Database,
  options?: { forceRefresh?: boolean; preferVisitor?: boolean }
): Promise<WeiboCookieResult> {
  if (!options?.preferVisitor) {
    const customMeta = await getSettingWithMeta(db, CUSTOM_COOKIE_KEY);
    const custom = customMeta?.value?.trim();
    if (custom) {
      return { cookie: custom, source: "custom" };
    }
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

export { DEFAULT_UA, DESKTOP_UA };
