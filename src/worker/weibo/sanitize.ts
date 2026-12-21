const EMOJI_ALLOWED_HOSTS = new Set(["face.t.sinajs.cn", "h5.sinaimg.cn"]);

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function decodeEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, code: string) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const n = parseInt(hex, 16);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    });
}

function getAttr(attrString: string, name: string): string | null {
  const regex = new RegExp(
    `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>` + "`" + `]+))`,
    "i"
  );
  const m = attrString.match(regex);
  if (!m) return null;
  return decodeEntities(m[1] ?? m[2] ?? m[3] ?? "").trim();
}

function normalizeHref(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^javascript:/i.test(trimmed) || /^vbscript:/i.test(trimmed) || /^data:/i.test(trimmed)) {
    return null;
  }
  let candidate = trimmed;
  if (candidate.startsWith("//")) {
    candidate = `https:${candidate}`;
  } else if (candidate.startsWith("/")) {
    candidate = `https://m.weibo.cn${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function normalizeEmojiSrc(raw: string | null): string | null {
  if (!raw) return null;
  let candidate = raw.trim();
  if (!candidate) return null;
  if (candidate.startsWith("//")) {
    candidate = `https:${candidate}`;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    const allowed =
      EMOJI_ALLOWED_HOSTS.has(host) ||
      host.endsWith(".sinajs.cn") ||
      host.endsWith(".sinaimg.cn");
    if (!allowed) return null;
    parsed.protocol = "https:";
    return `/api/media/proxy?url=${encodeURIComponent(parsed.toString())}`;
  } catch {
    return null;
  }
}

/**
 * Strict allowlist HTML sanitizer for Weibo post rich text.
 * Strips scripts/styles/iframes/events and rewrites links & emoji images safely.
 */
export function sanitizeWeiboHtml(rawHtml: string | null | undefined): string {
  if (!rawHtml) return "";

  // Drop dangerous container elements and their content first.
  const withoutDangerousBlocks = rawHtml
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");

  const tokenRegex = /(<\/?[a-zA-Z][a-zA-Z0-9-]*\b[^>]*>)/g;
  const parts = withoutDangerousBlocks.split(tokenRegex);
  const out: string[] = [];
  const openAnchorStack: boolean[] = [];

  for (const part of parts) {
    if (!part) continue;
    if (part.startsWith("<") && part.endsWith(">")) {
      const match = part.match(/^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)\b([\s\S]*?)\/?>$/);
      if (!match) continue;
      const isClosing = match[1] === "/";
      const tag = match[2].toLowerCase();
      const attrs = match[3] ?? "";

      if (tag === "br") {
        if (!isClosing) out.push("<br />");
        continue;
      }

      if (tag === "p") {
        out.push(isClosing ? "</p>" : "<p>");
        continue;
      }

      if (tag === "span") {
        out.push(isClosing ? "</span>" : "<span>");
        continue;
      }

      if (tag === "a") {
        if (isClosing) {
          const wasOpened = openAnchorStack.pop();
          if (wasOpened) out.push("</a>");
        } else {
          const href = normalizeHref(getAttr(attrs, "href"));
          if (href) {
            openAnchorStack.push(true);
            out.push(
              `<a href="${escapeHtmlAttr(href)}" target="_blank" rel="noopener noreferrer">`
            );
          } else {
            openAnchorStack.push(false);
          }
        }
        continue;
      }

      if (tag === "img" && !isClosing) {
        const src = normalizeEmojiSrc(getAttr(attrs, "src"));
        if (src) {
          const alt = getAttr(attrs, "alt") ?? "";
          out.push(
            `<img src="${escapeHtmlAttr(src)}" alt="${escapeHtmlAttr(alt)}" class="wb-emoji" loading="lazy" />`
          );
        } else {
          const alt = getAttr(attrs, "alt");
          if (alt) out.push(escapeHtmlText(alt));
        }
        continue;
      }

      // All other tags are stripped (their inner text tokens remain).
    } else {
      // Preserve decoded-then-escaped text so entities aren't double-escaped.
      out.push(escapeHtmlText(decodeEntities(part)));
    }
  }

  while (openAnchorStack.length > 0) {
    if (openAnchorStack.pop()) {
      out.push("</a>");
    }
  }

  return out.join("").trim();
}

export function htmlToPlainText(rawHtml: string | null | undefined): string {
  if (!rawHtml) return "";
  const withEmojiAlt = rawHtml.replace(
    /<img\b[^>]*\balt\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>/gi,
    (_m, d: string | undefined, s: string | undefined) => d ?? s ?? ""
  );
  const withBreaks = withEmojiAlt.replace(/<br\s*\/?>|<\/p>/gi, " ");
  const stripped = withBreaks.replace(/<[^>]+>/g, "");
  return decodeEntities(stripped).replace(/\s+/g, " ").trim();
}

/**
 * Parses Weibo's varied created_at strings into Unix epoch milliseconds.
 * Note: relative Chinese times are evaluated in UTC+8 (CST).
 */
export function parseWeiboDate(raw: string | null | undefined): number {
  const now = Date.now();
  if (!raw) return now;
  const text = raw.trim();
  if (!text) return now;

  // Standard RFC 2822 / ISO dates (e.g. "Sat Nov 21 19:09:45 +0800 2026")
  const direct = Date.parse(text);
  if (!Number.isNaN(direct)) {
    return direct;
  }

  if (text === "刚刚") return now;

  const minMatch = text.match(/^(\d+)\s*分钟前$/);
  if (minMatch) return now - Number(minMatch[1]) * 60_000;

  const hourMatch = text.match(/^(\d+)\s*小时前$/);
  if (hourMatch) return now - Number(hourMatch[1]) * 3_600_000;

  const secMatch = text.match(/^(\d+)\s*秒前$/);
  if (secMatch) return now - Number(secMatch[1]) * 1_000;

  // Compute current date in UTC+8
  const cstOffsetMs = 8 * 60 * 60 * 1000;
  const cstNow = new Date(now + cstOffsetMs);
  const cstYear = cstNow.getUTCFullYear();
  const cstMonth = cstNow.getUTCMonth();
  const cstDay = cstNow.getUTCDate();

  const yesterdayMatch = text.match(/^昨天\s*(\d{1,2}):(\d{2})$/);
  if (yesterdayMatch) {
    const h = Number(yesterdayMatch[1]);
    const m = Number(yesterdayMatch[2]);
    return Date.UTC(cstYear, cstMonth, cstDay - 1, h, m) - cstOffsetMs;
  }

  const mmddMatch = text.match(/^(\d{1,2})-(\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?$/);
  if (mmddMatch) {
    const mo = Number(mmddMatch[1]) - 1;
    const d = Number(mmddMatch[2]);
    const h = mmddMatch[3] ? Number(mmddMatch[3]) : 0;
    const m = mmddMatch[4] ? Number(mmddMatch[4]) : 0;
    let ts = Date.UTC(cstYear, mo, d, h, m) - cstOffsetMs;
    if (ts > now + 24 * 60 * 60 * 1000) {
      ts = Date.UTC(cstYear - 1, mo, d, h, m) - cstOffsetMs;
    }
    return ts;
  }

  const ymdMatch = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?$/);
  if (ymdMatch) {
    const y = Number(ymdMatch[1]);
    const mo = Number(ymdMatch[2]) - 1;
    const d = Number(ymdMatch[3]);
    const h = ymdMatch[4] ? Number(ymdMatch[4]) : 0;
    const m = ymdMatch[5] ? Number(ymdMatch[5]) : 0;
    return Date.UTC(y, mo, d, h, m) - cstOffsetMs;
  }

  return now;
}
