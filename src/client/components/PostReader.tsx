import { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  BadgeCheck,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Heart,
  Loader2,
  Maximize2,
  MessageCircle,
  PlayCircle,
  Plus,
  Repeat2,
  Rss,
  Star,
} from "lucide-react";
import type { MediaItem, PageInfo, PostDto } from "../../shared/types";
import { proxyMediaUrl } from "../api";
import { formatCount, formatFullDateTime } from "../utils/format";
import { Avatar } from "./Avatar";

const SAMPLE_ACCOUNTS = [
  { uid: "1195230310", name: "何炅" },
  { uid: "2656274875", name: "央视新闻" },
  { uid: "1642088277", name: "财经网" },
];

interface MediaGalleryProps {
  media: MediaItem[];
  onOpenLightbox: (items: MediaItem[], index: number) => void;
}

function MediaGallery({ media, onOpenLightbox }: MediaGalleryProps) {
  if (media.length === 0) return null;
  const colsClass =
    media.length === 1 ? "cols-1" : media.length <= 4 ? "cols-2" : "cols-3";

  return (
    <div className={`media-grid ${colsClass}`}>
      {media.map((item, idx) => (
        <button
          key={`${item.url}-${idx}`}
          type="button"
          className="media-tile"
          onClick={() => onOpenLightbox(media, idx)}
          aria-label={`查看大图 ${idx + 1}/${media.length}`}
        >
          <img
            src={proxyMediaUrl(media.length === 1 ? item.largeUrl : item.url)}
            alt=""
            loading="lazy"
          />
          {item.type === "livephoto" && (
            <span className="media-badge">Live</span>
          )}
        </button>
      ))}
    </div>
  );
}

function PageInfoCard({ info }: { info: PageInfo }) {
  const [videoFailed, setVideoFailed] = useState(false);

  useEffect(() => {
    setVideoFailed(false);
  }, [info.videoHdUrl, info.videoUrl, info.url]);

  if (info.type === "video") {
    const streamUrl = info.videoHdUrl || info.videoUrl;
    if (streamUrl && !videoFailed) {
      return (
        <div className="page-card">
          <video
            className="page-card-video"
            controls
            playsInline
            preload="metadata"
            poster={info.picUrl ? proxyMediaUrl(info.picUrl) : undefined}
            src={proxyMediaUrl(streamUrl)}
            onError={() => setVideoFailed(true)}
          />
          {(info.title || info.url) && (
            <div className="page-card-video-footer">
              <span className="page-card-video-title">
                {info.title || "视频内容"}
              </span>
              {info.url && (
                <a
                  href={info.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="page-card-video-ext"
                >
                  原链接 ↗
                </a>
              )}
            </div>
          )}
        </div>
      );
    }
    return (
      <div className="page-card">
        <a
          className="page-card-link"
          href={info.url || "#"}
          target="_blank"
          rel="noopener noreferrer"
        >
          {info.picUrl ? (
            <img
              src={proxyMediaUrl(info.picUrl)}
              alt=""
              className="page-card-thumb"
              loading="lazy"
            />
          ) : (
            <div
              className="page-card-thumb"
              style={{ display: "flex", alignItems: "center", justifyContent: "center" }}
            >
              <PlayCircle size={22} />
            </div>
          )}
          <div className="page-card-info">
            <span className="page-card-title">{info.title || "视频内容"}</span>
            <span className="page-card-subtitle">
              {videoFailed ? "内嵌播放受限，点击前往微博观看视频 ↗" : "点击前往微博观看视频 ↗"}
            </span>
          </div>
        </a>
      </div>
    );
  }

  return (
    <div className="page-card">
      <a
        className="page-card-link"
        href={info.url || "#"}
        target="_blank"
        rel="noopener noreferrer"
      >
        {info.picUrl ? (
          <img
            src={proxyMediaUrl(info.picUrl)}
            alt=""
            className="page-card-thumb"
            loading="lazy"
          />
        ) : (
          <div
            className="page-card-thumb"
            style={{ display: "flex", alignItems: "center", justifyContent: "center" }}
          >
            <FileText size={20} />
          </div>
        )}
        <div className="page-card-info">
          <span className="page-card-title">{info.title || "外部链接"}</span>
          {info.subtitle && (
            <span className="page-card-subtitle">{info.subtitle}</span>
          )}
        </div>
      </a>
    </div>
  );
}

interface PostReaderProps {
  post: PostDto | null;
  hasSubscriptions: boolean;
  canPrev: boolean;
  canNext: boolean;
  expandingPostId: number | null;
  quickAddingUid: string | null;
  onBackMobile: () => void;
  onToggleRead: () => void;
  onToggleStar: () => void;
  onExpandPost: (post: PostDto) => void;
  onPrev: () => void;
  onNext: () => void;
  onOpenLightbox: (items: MediaItem[], index: number) => void;
  onOpenAdd: () => void;
  onQuickAdd: (uid: string) => void;
}

export function PostReader({
  post,
  hasSubscriptions,
  canPrev,
  canNext,
  expandingPostId,
  quickAddingUid,
  onBackMobile,
  onToggleRead,
  onToggleStar,
  onExpandPost,
  onPrev,
  onNext,
  onOpenLightbox,
  onOpenAdd,
  onQuickAdd,
}: PostReaderProps) {
  if (!post) {
    return (
      <main className="reader-panel" aria-label="微博正文阅读区">
        <div className="empty-state">
          <div className="empty-state-icon">
            <Rss size={24} />
          </div>
          {!hasSubscriptions ? (
            <>
              <h2>欢迎使用微阅</h2>
              <p>
                这是一个简洁的三栏式新浪微博 RSS 阅读器。所有订阅与阅读进度保存在 Cloudflare D1，每 15 分钟自动抓取更新，跨设备打开完全一致。
              </p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={onOpenAdd}
              >
                <Plus size={15} />
                <span>添加第一个微博订阅</span>
              </button>
              <div style={{ marginTop: 22, fontSize: 12, color: "var(--ink-muted)" }}>
                或者一键试订公开账号：
              </div>
              <div className="quick-add-grid">
                {SAMPLE_ACCOUNTS.map((acct) => (
                  <button
                    key={acct.uid}
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={quickAddingUid !== null}
                    onClick={() => onQuickAdd(acct.uid)}
                  >
                    {quickAddingUid === acct.uid ? "添加中…" : `+ ${acct.name}`}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <h3>选择一条微博开始阅读</h3>
              <p>
                从中间列表点击任意动态即可在此处展开全文、无损大图与转发内容。
              </p>
              <div className="keyboard-hint-bar" style={{ justifyContent: "center" }}>
                <span><kbd>j</kbd> / <kbd>k</kbd> 切换</span>
                <span><kbd>m</kbd> 已读/未读</span>
                <span><kbd>s</kbd> 收藏</span>
                <span><kbd>o</kbd> 打开原文</span>
                <span><kbd>r</kbd> 刷新</span>
              </div>
            </>
          )}
        </div>
      </main>
    );
  }

  return (
    <main className="reader-panel" aria-label="微博正文阅读区">
      <div className="reader-toolbar">
        <div className="reader-toolbar-group reader-toolbar-left">
          <button
            type="button"
            className="icon-btn mobile-back-btn"
            onClick={onBackMobile}
            aria-label="返回列表"
          >
            <ArrowLeft size={18} />
          </button>

          <span className="mobile-reader-title">{post.screenName}</span>

          <button
            id="btn-toggle-read"
            type="button"
            className="btn btn-ghost btn-sm reader-desktop-action"
            onClick={onToggleRead}
            title="切换已读/未读 (m)"
          >
            {post.isRead ? <EyeOff size={14} /> : <Eye size={14} />}
            <span>{post.isRead ? "标为未读" : "标为已读"}</span>
          </button>

          <button
            id="btn-toggle-star"
            type="button"
            className={`btn btn-ghost btn-sm reader-desktop-action ${
              post.isStarred ? "btn-starred" : ""
            }`}
            onClick={onToggleStar}
            title={post.isStarred ? "取消收藏 (s)" : "星标收藏 (s)"}
          >
            <Star size={14} fill={post.isStarred ? "currentColor" : "none"} />
            <span>{post.isStarred ? "已收藏" : "收藏"}</span>
          </button>

          <button
            type="button"
            className="icon-btn reader-desktop-action"
            disabled={!canPrev}
            onClick={onPrev}
            title="上一条 (k)"
            aria-label="上一条微博"
          >
            <ChevronUp size={17} />
          </button>
          <button
            type="button"
            className="icon-btn reader-desktop-action"
            disabled={!canNext}
            onClick={onNext}
            title="下一条 (j)"
            aria-label="下一条微博"
          >
            <ChevronDown size={17} />
          </button>
        </div>

        <div className="reader-toolbar-group">
          <div className="keyboard-hint-bar" style={{ marginRight: 6 }}>
            <span className="hint-desktop"><kbd>j</kbd>/<kbd>k</kbd></span>
            <span className="hint-desktop"><kbd>m</kbd></span>
            <span className="hint-desktop"><kbd>s</kbd></span>
          </div>
          <a
            id="btn-open-original"
            className="btn btn-secondary btn-sm"
            href={post.originalUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span>微博原文</span>
            <ExternalLink size={13} />
          </a>
        </div>
      </div>

      <div className="reader-scroll">
        <article className="reader-article">
          <header className="reader-author-bar">
            <Avatar src={post.avatarUrl} name={post.screenName} size="md" />
            <div className="reader-author-info">
              <div className="reader-author-name-row">
                <h2 className="reader-author-name">{post.screenName}</h2>
                {post.verified && (
                  <span
                    className="verified-badge"
                    title={post.verifiedReason || "微博认证用户"}
                  >
                    <BadgeCheck size={16} />
                  </span>
                )}
                {post.isTop && <span className="tag tag-accent">置顶</span>}
              </div>
              <div className="reader-submeta tabular-nums">
                <span>{formatFullDateTime(post.publishedAt)}</span>
                {post.sourceClient && <span>来自 {post.sourceClient}</span>}
                <span>UID {post.weiboUid}</span>
              </div>
            </div>
          </header>

          {/* Content is strictly sanitized by allowlist sanitizer on the Worker */}
          <div
            className="reader-body"
            dangerouslySetInnerHTML={{ __html: post.textHtml }}
          />

          {(post.isLongText ||
            post.textPlain.includes("全文") ||
            Boolean(
              post.retweeted &&
                !post.retweeted.isDeleted &&
                (post.retweeted.isLongText || post.retweeted.textPlain.includes("全文"))
            )) && (
            <div className="reader-expand-row">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={expandingPostId === post.id}
                onClick={() => onExpandPost(post)}
              >
                {expandingPostId === post.id ? (
                  <Loader2 size={13} className="spin" />
                ) : (
                  <Maximize2 size={13} />
                )}
                <span>{expandingPostId === post.id ? "正在拉取完整长文…" : "获取完整长文"}</span>
              </button>
            </div>
          )}

          <MediaGallery media={post.media} onOpenLightbox={onOpenLightbox} />

          {post.pageInfo && <PageInfoCard info={post.pageInfo} />}

          {post.retweeted && (
            <div className="retweet-card">
              <div className="retweet-header">
                <span className="retweet-author">
                  @{post.retweeted.screenName}
                </span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8, color: "var(--ink-muted)", fontSize: 12 }}>
                  {post.retweeted.publishedAt && (
                    <span className="tabular-nums">
                      {formatFullDateTime(post.retweeted.publishedAt)}
                    </span>
                  )}
                  {post.retweeted.originalUrl && !post.retweeted.isDeleted && (
                    <a
                      href={post.retweeted.originalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="查看被转发的原微博"
                    >
                      原文 ↗
                    </a>
                  )}
                </span>
              </div>

              {post.retweeted.isDeleted ? (
                <div className="retweet-deleted">
                  <AlertCircle size={15} style={{ flexShrink: 0 }} />
                  <span>
                    {post.retweeted.textPlain || "该原微博已被作者删除、设为仅自己可见或暂不可查看"}
                  </span>
                </div>
              ) : (
                <>
                  <div
                    className="retweet-body"
                    dangerouslySetInnerHTML={{ __html: post.retweeted.textHtml }}
                  />
                  <MediaGallery
                    media={post.retweeted.media}
                    onOpenLightbox={onOpenLightbox}
                  />
                  {post.retweeted.pageInfo && (
                    <PageInfoCard info={post.retweeted.pageInfo} />
                  )}
                </>
              )}
            </div>
          )}

          <footer className="reader-stats tabular-nums">
            <span className="stat-item">
              <Repeat2 size={14} />
              转发 {formatCount(post.repostsCount)}
            </span>
            <span className="stat-item">
              <MessageCircle size={14} />
              评论 {formatCount(post.commentsCount)}
            </span>
            <span className="stat-item">
              <Heart size={14} />
              点赞 {formatCount(post.attitudesCount)}
            </span>
            <span className="reader-fetched-at">
              抓取于 {formatFullDateTime(post.fetchedAt)}
            </span>
          </footer>
        </article>
      </div>

      <div className="mobile-reader-bar" role="toolbar" aria-label="阅读快捷操作">
        <button
          type="button"
          className="mobile-reader-bar-btn"
          disabled={!canPrev}
          onClick={onPrev}
        >
          <ChevronUp size={19} />
          <span>上一条</span>
        </button>

        <button
          type="button"
          className="mobile-reader-bar-btn"
          onClick={onToggleRead}
        >
          {post.isRead ? <EyeOff size={18} /> : <Eye size={18} />}
          <span>{post.isRead ? "标未读" : "标已读"}</span>
        </button>

        <button
          type="button"
          className={`mobile-reader-bar-btn ${post.isStarred ? "starred" : ""}`}
          onClick={onToggleStar}
        >
          <Star size={18} fill={post.isStarred ? "currentColor" : "none"} />
          <span>{post.isStarred ? "已收藏" : "收藏"}</span>
        </button>

        <button
          type="button"
          className="mobile-reader-bar-btn"
          disabled={!canNext}
          onClick={onNext}
        >
          <ChevronDown size={19} />
          <span>下一条</span>
        </button>
      </div>
    </main>
  );
}
