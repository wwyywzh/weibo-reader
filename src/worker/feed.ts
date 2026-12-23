import type { PostDto } from "../shared/types";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wrapCdata(html: string): string {
  return `<![CDATA[${html.replace(/]]>/g, "]]]]><![CDATA[>")}]]>`;
}

/**
 * Unwraps `/api/media/proxy?url=...` inside sanitized HTML so external RSS readers
 * (which do not hold the app's session cookie) receive direct HTTPS image URLs.
 */
function unwrapProxiedHtml(html: string): string {
  return html.replace(/\/api\/media\/proxy\?url=([^"'\s>]+)/g, (_m, encoded: string) => {
    try {
      return escapeXml(decodeURIComponent(encoded));
    } catch {
      return encoded;
    }
  });
}

function buildPostFeedHtml(post: PostDto): string {
  const parts: string[] = [];
  if (post.textHtml) {
    parts.push(`<div>${unwrapProxiedHtml(post.textHtml)}</div>`);
  }

  if (post.media.length > 0) {
    const imgs = post.media
      .map(
        (m) =>
          `<p><img src="${escapeXml(m.largeUrl)}" alt="" referrerpolicy="no-referrer" /></p>`
      )
      .join("");
    parts.push(imgs);
  }

  if (post.pageInfo) {
    const info = post.pageInfo;
    const title = escapeXml(info.title || (info.type === "video" ? "视频内容" : "外部链接"));
    if (info.url) {
      parts.push(`<p><a href="${escapeXml(info.url)}">${title}</a></p>`);
    } else if (info.title) {
      parts.push(`<p>${title}</p>`);
    }
  }

  if (post.retweeted) {
    const rt = post.retweeted;
    const rtParts: string[] = [];
    rtParts.push(`<p><strong>@${escapeXml(rt.screenName)}</strong></p>`);
    if (rt.isDeleted) {
      rtParts.push(`<p><em>${escapeXml(rt.textPlain || "该原微博已删除或暂不可见")}</em></p>`);
    } else {
      if (rt.textHtml) {
        rtParts.push(`<div>${unwrapProxiedHtml(rt.textHtml)}</div>`);
      }
      if (rt.media.length > 0) {
        rtParts.push(
          rt.media
            .map(
              (m) =>
                `<p><img src="${escapeXml(m.largeUrl)}" alt="" referrerpolicy="no-referrer" /></p>`
            )
            .join("")
        );
      }
    }
    parts.push(`<blockquote>${rtParts.join("")}</blockquote>`);
  }

  return parts.join("\n");
}

function buildPostTitle(post: PostDto): string {
  const raw =
    post.textPlain ||
    (post.retweeted ? `转发 @${post.retweeted.screenName}: ${post.retweeted.textPlain}` : "微博动态");
  const compact = raw.replace(/\s+/g, " ").trim();
  const clipped = compact.length > 68 ? `${compact.slice(0, 68)}…` : compact;
  return `${post.screenName}: ${clipped}`;
}

export interface FeedMeta {
  title: string;
  description: string;
  siteUrl: string;
  selfUrl: string;
}

export function renderRssXml(posts: PostDto[], meta: FeedMeta): string {
  const lastBuild = posts.length > 0 ? new Date(posts[0].publishedAt).toUTCString() : new Date().toUTCString();
  const items = posts
    .map((post) => {
      const title = escapeXml(buildPostTitle(post));
      const link = escapeXml(post.originalUrl);
      const pubDate = new Date(post.publishedAt).toUTCString();
      const guid = escapeXml(`weibo-reader:post:${post.mid}`);
      const author = escapeXml(post.screenName);
      const html = buildPostFeedHtml(post);
      return [
        "    <item>",
        `      <title>${title}</title>`,
        `      <link>${link}</link>`,
        `      <guid isPermaLink="false">${guid}</guid>`,
        `      <pubDate>${pubDate}</pubDate>`,
        `      <author>${author}</author>`,
        `      <description>${wrapCdata(html)}</description>`,
        "    </item>",
      ].join("\n");
    })
    .join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    `    <title>${escapeXml(meta.title)}</title>`,
    `    <link>${escapeXml(meta.siteUrl)}</link>`,
    `    <description>${escapeXml(meta.description)}</description>`,
    `    <atom:link href="${escapeXml(meta.selfUrl)}" rel="self" type="application/rss+xml" />`,
    `    <language>zh-CN</language>`,
    `    <lastBuildDate>${lastBuild}</lastBuildDate>`,
    items,
    "  </channel>",
    "</rss>",
  ].join("\n");
}

export function renderAtomXml(posts: PostDto[], meta: FeedMeta): string {
  const updated = posts.length > 0 ? new Date(posts[0].publishedAt).toISOString() : new Date().toISOString();
  const entries = posts
    .map((post) => {
      const title = escapeXml(buildPostTitle(post));
      const link = escapeXml(post.originalUrl);
      const published = new Date(post.publishedAt).toISOString();
      const id = escapeXml(`urn:weibo-reader:post:${post.mid}`);
      const author = escapeXml(post.screenName);
      const html = buildPostFeedHtml(post);
      return [
        "  <entry>",
        `    <id>${id}</id>`,
        `    <title>${title}</title>`,
        `    <link href="${link}" rel="alternate" />`,
        `    <published>${published}</published>`,
        `    <updated>${published}</updated>`,
        `    <author><name>${author}</name></author>`,
        `    <content type="html">${escapeXml(html)}</content>`,
        "  </entry>",
      ].join("\n");
    })
    .join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom">',
    `  <id>${escapeXml(meta.selfUrl)}</id>`,
    `  <title>${escapeXml(meta.title)}</title>`,
    `  <subtitle>${escapeXml(meta.description)}</subtitle>`,
    `  <link href="${escapeXml(meta.siteUrl)}" rel="alternate" />`,
    `  <link href="${escapeXml(meta.selfUrl)}" rel="self" type="application/atom+xml" />`,
    `  <updated>${updated}</updated>`,
    entries,
    "</feed>",
  ].join("\n");
}

function formatIsoUtc8(epochMs: number): string {
  const d = new Date(epochMs + 8 * 3600_000);
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  const h = String(d.getUTCHours()).padStart(2, "0");
  const m = String(d.getUTCMinutes()).padStart(2, "0");
  return `${y}-${mo}-${day} ${h}:${m}`;
}

export function renderStarredMarkdown(posts: PostDto[]): string {
  const lines: string[] = [
    "# 微阅 · 星标收藏导出",
    "",
    `> 导出时间：${formatIsoUtc8(Date.now())}（共 ${posts.length} 条）`,
    "",
  ];

  for (const post of posts) {
    lines.push(`## ${post.screenName} · ${formatIsoUtc8(post.publishedAt)}`);
    lines.push("");
    lines.push(post.textPlain || "（无文字内容）");
    lines.push("");

    if (post.media.length > 0) {
      post.media.forEach((m, idx) => {
        lines.push(`- 图片 ${idx + 1}：${m.largeUrl}`);
      });
      lines.push("");
    }

    if (post.pageInfo?.url) {
      lines.push(`- 附带链接：[${post.pageInfo.title || post.pageInfo.url}](${post.pageInfo.url})`);
      lines.push("");
    }

    if (post.retweeted) {
      const rt = post.retweeted;
      lines.push(`> **@${rt.screenName}**`);
      lines.push(">");
      if (rt.isDeleted) {
        lines.push(`> ${rt.textPlain || "该原微博已删除或暂不可见"}`);
      } else {
        lines.push(`> ${rt.textPlain || "（无文字内容）"}`);
        if (rt.media.length > 0) {
          lines.push(">");
          rt.media.forEach((m, idx) => {
            lines.push(`> - 原博图片 ${idx + 1}：${m.largeUrl}`);
          });
        }
      }
      lines.push("");
    }

    lines.push(`原文链接：${post.originalUrl}`);
    lines.push("");
    lines.push("---");
    lines.push("");
  }

  return lines.join("\n");
}
