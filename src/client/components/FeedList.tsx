import {
  CheckCheck,
  CircleDot,
  Folder,
  Image as ImageIcon,
  Inbox,
  Loader2,
  Menu,
  Play,
  RefreshCw,
  Repeat2,
  Search,
  Star,
  X,
} from "lucide-react";
import type { PostDto } from "../../shared/types";
import { proxyMediaUrl } from "../api";
import { formatRelativeTime } from "../utils/format";
import { Avatar } from "./Avatar";
import type { SelectedView } from "./Sidebar";

interface FeedListProps {
  title: string;
  showAuthor: boolean;
  posts: PostDto[];
  selectedPostId: number | null;
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  unreadOnly: boolean;
  lockUnreadFilter: boolean;
  isStarredView: boolean;
  searchQuery: string;
  originalOnly: boolean;
  mediaOnly: boolean;
  daysFilter: number;
  syncErrorBanner: string | null;
  syncing: boolean;
  selectedView: SelectedView;
  totalUnread: number;
  totalStarred: number;
  onOpenMenu: () => void;
  onToggleUnreadOnly: (unreadOnly: boolean) => void;
  onSearchChange: (q: string) => void;
  onToggleOriginalOnly: (next: boolean) => void;
  onToggleMediaOnly: (next: boolean) => void;
  onDaysFilterChange: (days: number) => void;
  onResetFilters: () => void;
  onMarkAllRead: () => void;
  onSync: () => void;
  onSelectPost: (post: PostDto) => void;
  onToggleStar: (post: PostDto) => void;
  onSelectView: (view: SelectedView) => void;
  onLoadMore: () => void;
}

export function FeedList({
  title,
  showAuthor,
  posts,
  selectedPostId,
  loading,
  loadingMore,
  hasMore,
  unreadOnly,
  lockUnreadFilter,
  isStarredView,
  searchQuery,
  originalOnly,
  mediaOnly,
  daysFilter,
  syncErrorBanner,
  syncing,
  selectedView,
  totalUnread,
  totalStarred,
  onOpenMenu,
  onToggleUnreadOnly,
  onSearchChange,
  onToggleOriginalOnly,
  onToggleMediaOnly,
  onDaysFilterChange,
  onResetFilters,
  onMarkAllRead,
  onSync,
  onSelectPost,
  onToggleStar,
  onSelectView,
  onLoadMore,
}: FeedListProps) {
  const hasUnreadInList = posts.some((p) => !p.isRead);
  const hasActiveFilters = originalOnly || mediaOnly || daysFilter > 0;

  return (
    <section className="list-panel" aria-label="微博列表">
      <header className="list-header">
        <div className="list-header-top">
          <div className="list-title-wrap">
            <button
              type="button"
              className="icon-btn mobile-menu-btn"
              onClick={onOpenMenu}
              aria-label="打开订阅菜单"
            >
              <Menu size={18} />
            </button>
            <h2 className="list-title">{title}</h2>
          </div>

          <div className="list-header-actions">
            <button
              type="button"
              className="icon-btn mobile-sync-btn"
              disabled={syncing}
              onClick={onSync}
              aria-label="同步更新"
              title="立即同步"
            >
              <RefreshCw size={15} className={syncing ? "spin" : undefined} />
            </button>
            <button
              id="btn-mark-all-read"
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={!hasUnreadInList}
              onClick={onMarkAllRead}
              title="将当前视图所有未读微博标为已读"
            >
              <CheckCheck size={14} />
              <span className="hide-xs-label">全部已读</span>
            </button>
          </div>
        </div>

        <div className="list-controls-row">
          {!lockUnreadFilter && (
            <div className="segmented" role="tablist" aria-label="阅读状态筛选">
              <button
                type="button"
                role="tab"
                aria-selected={!unreadOnly}
                className={`segmented-btn ${!unreadOnly ? "active" : ""}`}
                onClick={() => onToggleUnreadOnly(false)}
              >
                全部
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={unreadOnly}
                className={`segmented-btn ${unreadOnly ? "active" : ""}`}
                onClick={() => onToggleUnreadOnly(true)}
              >
                未读
              </button>
            </div>
          )}

          <div className="search-wrap">
            <Search size={13} className="search-icon" />
            <input
              id="feed-search-input"
              type="search"
              className="search-input"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="搜索正文/转发（空格多词）…"
              aria-label="搜索微博正文"
            />
            {searchQuery && (
              <button
                type="button"
                className="search-clear"
                onClick={() => onSearchChange("")}
                aria-label="清空搜索"
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>

        <div className="filter-chips-row" role="group" aria-label="条件筛选">
          <button
            id="filter-original-only"
            type="button"
            className={`filter-chip ${originalOnly ? "active" : ""}`}
            aria-pressed={originalOnly}
            onClick={() => onToggleOriginalOnly(!originalOnly)}
          >
            仅原创
          </button>
          <button
            id="filter-media-only"
            type="button"
            className={`filter-chip ${mediaOnly ? "active" : ""}`}
            aria-pressed={mediaOnly}
            onClick={() => onToggleMediaOnly(!mediaOnly)}
          >
            <ImageIcon size={11} />
            <span>含图/视频</span>
          </button>
          <select
            id="filter-days-select"
            className={`filter-chip filter-select ${daysFilter > 0 ? "active" : ""}`}
            aria-label="时间范围筛选"
            value={daysFilter}
            onChange={(e) => onDaysFilterChange(Number(e.target.value))}
          >
            <option value={0}>全部时间</option>
            <option value={1}>近 24 小时</option>
            <option value={7}>近 7 天</option>
            <option value={30}>近 30 天</option>
          </select>
          {hasActiveFilters && (
            <button
              type="button"
              className="filter-chip filter-chip-reset"
              onClick={onResetFilters}
            >
              重置
            </button>
          )}
        </div>
      </header>

      {syncErrorBanner && (
        <div className="inline-error-banner" role="status">
          <span>该博主最近同步异常：{syncErrorBanner}</span>
        </div>
      )}

      <div className="list-scroll">
        {loading ? (
          <div className="empty-state" style={{ height: 260 }}>
            <Loader2 size={22} className="spin" />
            <p style={{ marginTop: 12, marginBottom: 0 }}>正在加载时间线…</p>
          </div>
        ) : posts.length === 0 ? (
          <div className="empty-state" style={{ height: 300 }}>
            <h3>
              {searchQuery || hasActiveFilters
                ? "没有匹配的微博"
                : isStarredView
                  ? "暂无星标收藏"
                  : unreadOnly
                    ? "已全部读完"
                    : "暂无微博内容"}
            </h3>
            <p>
              {searchQuery || hasActiveFilters
                ? "试试放宽筛选条件、更换关键词，或清空筛选查看全部内容。"
                : isStarredView
                  ? "点击微博上的星标按钮（或按 s 键）即可收藏重要动态，跨设备同步保存。"
                  : unreadOnly
                    ? "太棒了，当前视图下没有未读微博。"
                    : "添加微博博主后，最新动态会在这里按时间倒序聚合显示。"}
            </p>
          </div>
        ) : (
          <>
            {posts.map((post) => {
              const isSelected = selectedPostId === post.id;
              const allMedia =
                post.media.length > 0 ? post.media : post.retweeted?.media ?? [];
              const firstThumb = allMedia[0]?.url;
              const hasVideo =
                post.pageInfo?.type === "video" ||
                post.retweeted?.pageInfo?.type === "video";
              const snippet =
                post.textPlain ||
                (post.retweeted
                  ? `转发 @${post.retweeted.screenName}: ${post.retweeted.textPlain}`
                  : "（无文字内容）");

              return (
                <div
                  key={post.id}
                  id={`post-item-${post.id}`}
                  role="button"
                  tabIndex={0}
                  className={`feed-card ${isSelected ? "selected" : ""} ${
                    post.isRead ? "read" : "unread"
                  }`}
                  onClick={() => onSelectPost(post)}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectPost(post);
                    }
                  }}
                >
                  {!post.isRead && (
                    <span className="feed-unread-dot" aria-label="未读" />
                  )}

                  <div className="feed-card-body">
                    <div className="feed-meta-row">
                      <div className="feed-author">
                        {showAuthor && (
                          <>
                            <Avatar
                              src={post.avatarUrl}
                              name={post.screenName}
                              size="xs"
                            />
                            <span className="feed-author-name">{post.screenName}</span>
                          </>
                        )}
                      </div>
                      <div className="feed-meta-right">
                        <span className="feed-time tabular-nums">
                          {formatRelativeTime(post.publishedAt)}
                        </span>
                        <button
                          type="button"
                          className={`feed-star-btn ${post.isStarred ? "starred" : ""}`}
                          aria-label={post.isStarred ? "取消收藏" : "星标收藏"}
                          title={post.isStarred ? "取消收藏" : "星标收藏"}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleStar(post);
                          }}
                        >
                          <Star
                            size={13}
                            fill={post.isStarred ? "currentColor" : "none"}
                          />
                        </button>
                      </div>
                    </div>

                    <p className="feed-snippet">{snippet}</p>

                    {(post.isTop ||
                      post.isRetweet ||
                      post.isLongText ||
                      allMedia.length > 0 ||
                      hasVideo) && (
                      <div className="feed-tags">
                        {post.isTop && <span className="tag tag-accent">置顶</span>}
                        {post.isRetweet && (
                          <span className="tag">
                            <Repeat2 size={11} />
                            转发
                          </span>
                        )}
                        {post.isLongText && <span className="tag">长文</span>}
                        {allMedia.length > 0 && (
                          <span className="tag tabular-nums">
                            <ImageIcon size={11} />
                            {allMedia.length}
                          </span>
                        )}
                        {hasVideo && (
                          <span className="tag">
                            <Play size={10} />
                            视频
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {firstThumb && (
                    <div className="feed-thumb-wrap">
                      <img
                        src={proxyMediaUrl(firstThumb)}
                        alt=""
                        loading="lazy"
                      />
                      {allMedia.length > 1 && (
                        <span className="feed-thumb-count tabular-nums">
                          +{allMedia.length - 1}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {hasMore && (
              <div className="load-more-wrap">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={loadingMore}
                  onClick={onLoadMore}
                >
                  {loadingMore && <Loader2 size={13} className="spin" />}
                  <span>{loadingMore ? "加载中…" : "加载更多微博"}</span>
                </button>
              </div>
            )}
          </>
        )}
      </div>

      <nav className="mobile-bottom-nav" aria-label="快捷导航">
        <button
          type="button"
          className={`mobile-nav-btn ${selectedView.type === "all" ? "active" : ""}`}
          onClick={() => onSelectView({ type: "all" })}
        >
          <span className="mobile-nav-icon-wrap">
            <Inbox size={19} />
            {totalUnread > 0 && (
              <span className="mobile-nav-badge tabular-nums">
                {totalUnread > 99 ? "99+" : totalUnread}
              </span>
            )}
          </span>
          <span>全部</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-btn ${selectedView.type === "unread" ? "active" : ""}`}
          onClick={() => onSelectView({ type: "unread" })}
        >
          <span className="mobile-nav-icon-wrap">
            <CircleDot size={19} />
          </span>
          <span>未读</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-btn ${selectedView.type === "starred" ? "active" : ""}`}
          onClick={() => onSelectView({ type: "starred" })}
        >
          <span className="mobile-nav-icon-wrap">
            <Star size={19} />
            {totalStarred > 0 && (
              <span className="mobile-nav-badge mobile-nav-badge-star tabular-nums">
                {totalStarred > 99 ? "99+" : totalStarred}
              </span>
            )}
          </span>
          <span>收藏</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-btn ${
            selectedView.type === "group" ||
            selectedView.type === "ungrouped" ||
            selectedView.type === "user"
              ? "active"
              : ""
          }`}
          onClick={onOpenMenu}
        >
          <span className="mobile-nav-icon-wrap">
            <Folder size={19} />
          </span>
          <span>订阅</span>
        </button>
      </nav>
    </section>
  );
}
