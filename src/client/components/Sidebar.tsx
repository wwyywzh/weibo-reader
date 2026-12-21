import { useState } from "react";
import {
  BadgeCheck,
  ChevronDown,
  ChevronRight,
  CircleDot,
  Clock,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Inbox,
  Moon,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Rss,
  Settings,
  Star,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import type { GroupDto, SubscriptionDto } from "../../shared/types";
import { formatRelativeTime } from "../utils/format";
import { Avatar } from "./Avatar";

export type SelectedView =
  | { type: "all" }
  | { type: "unread" }
  | { type: "starred" }
  | { type: "group"; groupId: number }
  | { type: "ungrouped" }
  | { type: "user"; uid: string };

const COLLAPSED_STORAGE_KEY = "weibo_reader_collapsed_groups";

function loadCollapsedKeys(): Set<string> {
  try {
    const raw = localStorage.getItem(COLLAPSED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((v): v is string => typeof v === "string"));
    }
  } catch {
    // ignore storage errors
  }
  return new Set();
}

function saveCollapsedKeys(keys: Set<string>): void {
  try {
    localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify([...keys]));
  } catch {
    // ignore storage errors
  }
}

interface SidebarProps {
  subscriptions: SubscriptionDto[];
  groups: GroupDto[];
  totalUnread: number;
  totalStarred: number;
  selectedView: SelectedView;
  syncingAll: boolean;
  refreshingUid: string | null;
  theme: "light" | "dark";
  onSelectView: (view: SelectedView) => void;
  onOpenAdd: () => void;
  onOpenGroupManager: () => void;
  onManageSub: (sub: SubscriptionDto) => void;
  onOpenSettings: () => void;
  onSyncAll: () => void;
  onRefreshOne: (uid: string) => void;
  onDeleteOne: (sub: SubscriptionDto) => void;
  onToggleTheme: () => void;
  onCloseMobile: () => void;
}

export function Sidebar({
  subscriptions,
  groups,
  totalUnread,
  totalStarred,
  selectedView,
  syncingAll,
  refreshingUid,
  theme,
  onSelectView,
  onOpenAdd,
  onOpenGroupManager,
  onManageSub,
  onOpenSettings,
  onSyncAll,
  onRefreshOne,
  onDeleteOne,
  onToggleTheme,
  onCloseMobile,
}: SidebarProps) {
  const [collapsedKeys, setCollapsedKeys] = useState<Set<string>>(() =>
    loadCollapsedKeys()
  );

  const latestFetch = subscriptions.reduce<number | null>((acc, s) => {
    if (!s.lastFetchedAt) return acc;
    if (!acc || s.lastFetchedAt > acc) return s.lastFetchedAt;
    return acc;
  }, null);

  function select(view: SelectedView) {
    onSelectView(view);
    onCloseMobile();
  }

  function toggleCollapse(key: string) {
    setCollapsedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      saveCollapsedKeys(next);
      return next;
    });
  }

  function renderSubRow(sub: SubscriptionDto, indented = false) {
    const isActive =
      selectedView.type === "user" && selectedView.uid === sub.weiboUid;
    const isRefreshing = refreshingUid === sub.weiboUid;

    return (
      <div
        key={sub.weiboUid}
        className={`nav-item-sub-row ${isActive ? "active" : ""} ${
          indented ? "sub-indented" : ""
        }`}
      >
        <button
          id={`nav-sub-${sub.weiboUid}`}
          type="button"
          className="nav-item"
          onClick={() => select({ type: "user", uid: sub.weiboUid })}
          title={
            sub.status === "error" && sub.lastError
              ? `同步异常：${sub.lastError}`
              : sub.description || sub.screenName
          }
        >
          <Avatar src={sub.avatarUrl} name={sub.screenName} size="xs" />
          <span className="nav-item-label">{sub.screenName}</span>
          {sub.verified && (
            <span className="verified-badge" aria-label="已认证">
              <BadgeCheck size={13} />
            </span>
          )}
          {sub.status === "error" && (
            <span
              className="sub-error-dot"
              title={sub.lastError || "最近同步失败"}
            />
          )}
        </button>

        <span
          className={`sub-badge tabular-nums ${
            sub.unreadCount > 0 ? "has-unread" : ""
          }`}
        >
          {sub.unreadCount > 0 ? sub.unreadCount : ""}
        </span>

        <button
          type="button"
          className="icon-btn icon-btn-sm sub-mobile-more-btn"
          aria-label={`管理 ${sub.screenName}`}
          onClick={(e) => {
            e.stopPropagation();
            onManageSub(sub);
          }}
        >
          <MoreHorizontal size={14} />
        </button>

        <div className="sub-hover-actions">
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            title="移动分组 / 管理"
            onClick={(e) => {
              e.stopPropagation();
              onManageSub(sub);
            }}
          >
            <FolderInput size={12} />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            title="刷新该博主"
            disabled={isRefreshing}
            onClick={(e) => {
              e.stopPropagation();
              onRefreshOne(sub.weiboUid);
            }}
          >
            <RefreshCw size={12} className={isRefreshing ? "spin" : undefined} />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            title="取消订阅"
            onClick={(e) => {
              e.stopPropagation();
              onDeleteOne(sub);
            }}
          >
            <Trash2 size={12} />
          </button>
        </div>
      </div>
    );
  }

  const ungroupedSubs = subscriptions.filter(
    (s) => s.groupId === null || !groups.some((g) => g.id === s.groupId)
  );
  const ungroupedUnread = ungroupedSubs.reduce((sum, s) => sum + s.unreadCount, 0);

  return (
    <>
      <div className="sidebar-backdrop" onClick={onCloseMobile} />
      <aside className="sidebar-panel" aria-label="订阅导航">
        <div className="sidebar-header">
          <h1 className="brand-mark">
            <span className="brand-icon" aria-hidden="true">
              <Rss size={14} strokeWidth={2.3} />
            </span>
            <span>微阅</span>
          </h1>
          <div className="sidebar-actions">
            <button
              id="btn-open-add"
              type="button"
              className="icon-btn"
              title="添加微博订阅"
              onClick={onOpenAdd}
            >
              <Plus size={17} />
            </button>
            <button
              id="btn-sync-all"
              type="button"
              className="icon-btn"
              title="立即同步全部订阅"
              disabled={syncingAll || subscriptions.length === 0}
              onClick={onSyncAll}
            >
              <RefreshCw size={15} className={syncingAll ? "spin" : undefined} />
            </button>
            <button
              id="btn-toggle-theme"
              type="button"
              className="icon-btn"
              title={theme === "dark" ? "切换到浅色模式" : "切换到深色模式"}
              onClick={onToggleTheme}
            >
              {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            <button
              id="btn-open-settings"
              type="button"
              className="icon-btn"
              title="设置与同步日志"
              onClick={onOpenSettings}
            >
              <Settings size={15} />
            </button>
            <button
              type="button"
              className="icon-btn mobile-close-btn"
              aria-label="关闭订阅抽屉"
              onClick={onCloseMobile}
            >
              <X size={17} />
            </button>
          </div>
        </div>

        <div className="sidebar-scroll">
          <div className="nav-section">
            <div className="nav-section-header">
              <span>视图</span>
            </div>
            <button
              id="nav-view-all"
              type="button"
              className={`nav-item ${selectedView.type === "all" ? "active" : ""}`}
              onClick={() => select({ type: "all" })}
            >
              <Inbox size={16} />
              <span className="nav-item-label">全部时间线</span>
              {totalUnread > 0 && (
                <span className="sub-badge has-unread tabular-nums">{totalUnread}</span>
              )}
            </button>
            <button
              id="nav-view-unread"
              type="button"
              className={`nav-item ${selectedView.type === "unread" ? "active" : ""}`}
              onClick={() => select({ type: "unread" })}
            >
              <CircleDot size={16} />
              <span className="nav-item-label">仅看未读</span>
              {totalUnread > 0 && (
                <span className="sub-badge has-unread tabular-nums">{totalUnread}</span>
              )}
            </button>
            <button
              id="nav-view-starred"
              type="button"
              className={`nav-item ${selectedView.type === "starred" ? "active" : ""}`}
              onClick={() => select({ type: "starred" })}
            >
              <Star
                size={16}
                className={totalStarred > 0 ? "nav-star-icon" : undefined}
              />
              <span className="nav-item-label">星标收藏</span>
              {totalStarred > 0 && (
                <span className="sub-badge sub-badge-star tabular-nums">
                  {totalStarred}
                </span>
              )}
            </button>
          </div>

          <div className="nav-section">
            <div className="nav-section-header">
              <span>
                {groups.length > 0
                  ? `订阅与分组 (${subscriptions.length})`
                  : `已订阅博主 (${subscriptions.length})`}
              </span>
              <button
                id="btn-manage-groups"
                type="button"
                className="section-action-btn"
                title="管理分组"
                onClick={onOpenGroupManager}
              >
                <FolderPlus size={13} />
                <span>管理分组</span>
              </button>
            </div>

            {subscriptions.length === 0 && groups.length === 0 ? (
              <div className="sidebar-empty">
                尚未添加任何微博博主。点击下方按钮或右上角 <strong>+</strong> 输入 UID 或主页链接即可开始阅读。
                <button
                  type="button"
                  className="btn btn-primary btn-sm sidebar-add-cta"
                  onClick={onOpenAdd}
                >
                  <Plus size={14} />
                  <span>添加第一个订阅</span>
                </button>
              </div>
            ) : groups.length === 0 ? (
              subscriptions.map((sub) => renderSubRow(sub, false))
            ) : (
              <>
                {groups.map((group) => {
                  const key = `g:${group.id}`;
                  const isCollapsed = collapsedKeys.has(key);
                  const members = subscriptions.filter((s) => s.groupId === group.id);
                  const groupUnread = members.reduce((sum, s) => sum + s.unreadCount, 0);
                  const isActive =
                    selectedView.type === "group" &&
                    selectedView.groupId === group.id;

                  return (
                    <div key={group.id} className="group-block">
                      <div className={`group-row ${isActive ? "active" : ""}`}>
                        <button
                          type="button"
                          className="group-toggle-btn"
                          aria-label={isCollapsed ? `展开 ${group.name}` : `折叠 ${group.name}`}
                          aria-expanded={!isCollapsed}
                          onClick={() => toggleCollapse(key)}
                        >
                          {isCollapsed ? (
                            <ChevronRight size={14} />
                          ) : (
                            <ChevronDown size={14} />
                          )}
                        </button>
                        <button
                          id={`nav-group-${group.id}`}
                          type="button"
                          className="group-select-btn"
                          onClick={() => select({ type: "group", groupId: group.id })}
                        >
                          {isCollapsed ? <Folder size={14} /> : <FolderOpen size={14} />}
                          <span className="nav-item-label">{group.name}</span>
                        </button>
                        {groupUnread > 0 && (
                          <span className="sub-badge has-unread tabular-nums">
                            {groupUnread}
                          </span>
                        )}
                      </div>

                      {!isCollapsed && (
                        <div className="group-children">
                          {members.length === 0 ? (
                            <div className="group-empty-hint">暂无博主</div>
                          ) : (
                            members.map((sub) => renderSubRow(sub, true))
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}

                {ungroupedSubs.length > 0 && (
                  <div className="group-block">
                    <div
                      className={`group-row ${
                        selectedView.type === "ungrouped" ? "active" : ""
                      }`}
                    >
                      <button
                        type="button"
                        className="group-toggle-btn"
                        aria-label={
                          collapsedKeys.has("ungrouped")
                            ? "展开 未分组"
                            : "折叠 未分组"
                        }
                        aria-expanded={!collapsedKeys.has("ungrouped")}
                        onClick={() => toggleCollapse("ungrouped")}
                      >
                        {collapsedKeys.has("ungrouped") ? (
                          <ChevronRight size={14} />
                        ) : (
                          <ChevronDown size={14} />
                        )}
                      </button>
                      <button
                        id="nav-group-ungrouped"
                        type="button"
                        className="group-select-btn"
                        onClick={() => select({ type: "ungrouped" })}
                      >
                        {collapsedKeys.has("ungrouped") ? (
                          <Folder size={14} />
                        ) : (
                          <FolderOpen size={14} />
                        )}
                        <span className="nav-item-label">未分组</span>
                      </button>
                      {ungroupedUnread > 0 && (
                        <span className="sub-badge has-unread tabular-nums">
                          {ungroupedUnread}
                        </span>
                      )}
                    </div>

                    {!collapsedKeys.has("ungrouped") && (
                      <div className="group-children">
                        {ungroupedSubs.map((sub) => renderSubRow(sub, true))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        <div className="sidebar-footer">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <Clock size={12} />
            <span>
              {syncingAll
                ? "正在同步…"
                : latestFetch
                  ? `更新于 ${formatRelativeTime(latestFetch)}`
                  : "等待首次同步"}
            </span>
          </span>
          <span title="Cloudflare Cron Trigger 每 15 分钟自动抓取">15 分钟/次</span>
        </div>
      </aside>
    </>
  );
}
