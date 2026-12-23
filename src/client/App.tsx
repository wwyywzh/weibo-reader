import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import type { GroupDto, MediaItem, PostDto, SubscriptionDto } from "../shared/types";
import { api, setUnauthorizedHandler } from "./api";
import { AddSubscriptionModal } from "./components/AddSubscriptionModal";
import { AuthGate } from "./components/AuthGate";
import { FeedList } from "./components/FeedList";
import { GroupManagerModal } from "./components/GroupManagerModal";
import { Lightbox } from "./components/Lightbox";
import { PostReader } from "./components/PostReader";
import { SettingsModal } from "./components/SettingsModal";
import { Sidebar, type SelectedView } from "./components/Sidebar";
import { SubscriptionActionModal } from "./components/SubscriptionActionModal";

type AuthPhase = "loading" | "setup" | "login" | "ready";

interface ToastItem {
  id: number;
  message: string;
  isError?: boolean;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function isStandaloneDisplay(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    nav.standalone === true
  );
}

export function App() {
  const [authPhase, setAuthPhase] = useState<AuthPhase>("loading");
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light"
  );

  const [subscriptions, setSubscriptions] = useState<SubscriptionDto[]>([]);
  const [groups, setGroups] = useState<GroupDto[]>([]);
  const [totalUnread, setTotalUnread] = useState(0);
  const [totalStarred, setTotalStarred] = useState(0);
  const [selectedView, setSelectedView] = useState<SelectedView>({ type: "all" });
  const [unreadOnlyToggle, setUnreadOnlyToggle] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [originalOnly, setOriginalOnly] = useState(false);
  const [mediaOnly, setMediaOnly] = useState(false);
  const [daysFilter, setDaysFilter] = useState(0);

  const [posts, setPosts] = useState<PostDto[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [selectedPostId, setSelectedPostId] = useState<number | null>(null);
  const [expandingPostId, setExpandingPostId] = useState<number | null>(null);

  const [syncingAll, setSyncingAll] = useState(false);
  const [refreshingUid, setRefreshingUid] = useState<string | null>(null);
  const [quickAddingUid, setQuickAddingUid] = useState<string | null>(null);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [mobileReaderOpen, setMobileReaderOpen] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [actionSub, setActionSub] = useState<SubscriptionDto | null>(null);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [lightboxState, setLightboxState] = useState<{
    items: MediaItem[];
    index: number;
  } | null>(null);

  const [deferredInstallPrompt, setDeferredInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState<boolean>(() =>
    isStandaloneDisplay()
  );

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastSeq = useRef(0);
  const fetchSeq = useRef(0);
  const pushedMobileHistoryRef = useRef(false);

  const notify = useCallback((message: string, isError = false) => {
    const id = ++toastSeq.current;
    setToasts((prev) => [...prev.slice(-2), { id, message, isError }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  // Theme & theme-color meta sync
  useEffect(() => {
    if (theme === "dark") {
      document.documentElement.setAttribute("data-theme", "dark");
    } else {
      document.documentElement.removeAttribute("data-theme");
    }
    const metaTheme = document.getElementById("meta-theme-color");
    if (metaTheme) {
      metaTheme.setAttribute("content", theme === "dark" ? "#181816" : "#F3F2EE");
    }
    try {
      localStorage.setItem("weibo_reader_theme", theme);
    } catch {
      // ignore storage quota errors
    }
  }, [theme]);

  // PWA install prompt listeners
  useEffect(() => {
    function onBeforeInstall(e: Event) {
      e.preventDefault();
      setDeferredInstallPrompt(e as BeforeInstallPromptEvent);
    }
    function onInstalled() {
      setDeferredInstallPrompt(null);
      setIsStandalone(true);
      notify("「微阅」已安装到设备主屏幕");
    }
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, [notify]);

  const handleInstallPwa = useCallback(async () => {
    if (!deferredInstallPrompt) return;
    try {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setDeferredInstallPrompt(null);
      }
    } catch {
      notify("当前浏览器暂不支持直接拉起安装弹窗", true);
    }
  }, [deferredInstallPrompt, notify]);

  // Mobile hardware/browser Back button support
  useEffect(() => {
    function onPopState() {
      pushedMobileHistoryRef.current = false;
      setMobileReaderOpen(false);
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const closeMobileReader = useCallback(() => {
    setMobileReaderOpen(false);
    if (pushedMobileHistoryRef.current) {
      pushedMobileHistoryRef.current = false;
      window.history.back();
    }
  }, []);

  // Debounce search query
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Auth bootstrap
  const checkAuth = useCallback(async () => {
    try {
      const status = await api.getAuthStatus();
      if (status.authenticated) {
        setAuthPhase("ready");
      } else {
        setAuthPhase(status.initialized ? "login" : "setup");
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "连接服务端失败", true);
      setAuthPhase("login");
    }
  }, [notify]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthPhase("login");
    });
    void checkAuth();
  }, [checkAuth]);

  const loadSubscriptions = useCallback(async () => {
    const data = await api.getSubscriptions();
    setSubscriptions(data.subscriptions);
    setGroups(data.groups ?? []);
    setTotalUnread(data.totalUnread);
    setTotalStarred(data.totalStarred ?? 0);
  }, []);

  const isStarredView = selectedView.type === "starred";
  const effectiveUnreadOnly =
    selectedView.type === "unread" ? true : unreadOnlyToggle;
  const activeUid = selectedView.type === "user" ? selectedView.uid : undefined;
  const activeGroupId: number | "ungrouped" | undefined =
    selectedView.type === "group"
      ? selectedView.groupId
      : selectedView.type === "ungrouped"
        ? "ungrouped"
        : undefined;

  const loadPosts = useCallback(
    async (options?: { append?: boolean; cursor?: string }) => {
      const append = Boolean(options?.append);
      const currentSeq = ++fetchSeq.current;
      if (append) {
        setLoadingMore(true);
      } else {
        setLoadingPosts(true);
      }
      try {
        const res = await api.getPosts({
          uid: activeUid,
          groupId: activeGroupId,
          unreadOnly: effectiveUnreadOnly,
          starredOnly: isStarredView,
          originalOnly: originalOnly || undefined,
          mediaOnly: mediaOnly || undefined,
          days: daysFilter > 0 ? daysFilter : undefined,
          q: debouncedQuery || undefined,
          cursor: append ? options?.cursor : undefined,
          limit: 30,
        });
        if (currentSeq !== fetchSeq.current) return;

        setPosts((prev) => (append ? [...prev, ...res.posts] : res.posts));
        setNextCursor(res.nextCursor);
        setHasMore(res.hasMore);
        if (!append) {
          setSelectedPostId((prevId) => {
            if (prevId && res.posts.some((p) => p.id === prevId)) return prevId;
            return res.posts[0]?.id ?? null;
          });
        }
      } catch (err) {
        if (currentSeq === fetchSeq.current) {
          notify(err instanceof Error ? err.message : "加载微博列表失败", true);
        }
      } finally {
        if (currentSeq === fetchSeq.current) {
          setLoadingPosts(false);
          setLoadingMore(false);
        }
      }
    },
    [
      activeGroupId,
      activeUid,
      daysFilter,
      debouncedQuery,
      effectiveUnreadOnly,
      isStarredView,
      mediaOnly,
      notify,
      originalOnly,
    ]
  );

  useEffect(() => {
    if (authPhase !== "ready") return;
    void loadSubscriptions().catch((err) => {
      notify(err instanceof Error ? err.message : "加载订阅失败", true);
    });
  }, [authPhase, loadSubscriptions, notify]);

  useEffect(() => {
    if (authPhase !== "ready") return;
    void loadPosts({ append: false });
  }, [authPhase, loadPosts]);

  const selectedSub = useMemo(
    () =>
      selectedView.type === "user"
        ? subscriptions.find((s) => s.weiboUid === selectedView.uid) ?? null
        : null,
    [selectedView, subscriptions]
  );

  const selectedGroup = useMemo(
    () =>
      selectedView.type === "group"
        ? groups.find((g) => g.id === selectedView.groupId) ?? null
        : null,
    [selectedView, groups]
  );

  const selectedPostIndex = useMemo(
    () => posts.findIndex((p) => p.id === selectedPostId),
    [posts, selectedPostId]
  );
  const selectedPost = selectedPostIndex >= 0 ? posts[selectedPostIndex] : null;

  const updatePostReadState = useCallback(
    async (post: PostDto, isRead: boolean) => {
      if (post.isRead === isRead) return;
      const delta = isRead ? -1 : 1;

      setPosts((prev) =>
        prev.map((p) => (p.id === post.id ? { ...p, isRead } : p))
      );
      setTotalUnread((prev) => Math.max(0, prev + delta));
      setSubscriptions((prev) =>
        prev.map((s) =>
          s.weiboUid === post.weiboUid
            ? { ...s, unreadCount: Math.max(0, s.unreadCount + delta) }
            : s
        )
      );

      try {
        await api.setPostRead(post.id, isRead);
      } catch (err) {
        // Revert optimistic update on failure
        setPosts((prev) =>
          prev.map((p) =>
            p.id === post.id ? { ...p, isRead: !isRead } : p
          )
        );
        setTotalUnread((prev) => Math.max(0, prev - delta));
        setSubscriptions((prev) =>
          prev.map((s) =>
            s.weiboUid === post.weiboUid
              ? { ...s, unreadCount: Math.max(0, s.unreadCount - delta) }
              : s
          )
        );
        notify(err instanceof Error ? err.message : "更新已读状态失败", true);
      }
    },
    [notify]
  );

  const updatePostStarState = useCallback(
    async (post: PostDto, isStarred: boolean) => {
      if (post.isStarred === isStarred) return;
      const delta = isStarred ? 1 : -1;
      const prevStarredAt = post.starredAt;
      const optimisticStarredAt = isStarred ? Date.now() : null;

      setPosts((prev) => {
        if (isStarredView && !isStarred) {
          return prev.filter((p) => p.id !== post.id);
        }
        return prev.map((p) =>
          p.id === post.id
            ? { ...p, isStarred, starredAt: optimisticStarredAt }
            : p
        );
      });
      setTotalStarred((prev) => Math.max(0, prev + delta));

      try {
        const res = await api.setPostStar(post.id, isStarred);
        if (!isStarredView || isStarred) {
          setPosts((prev) =>
            prev.map((p) =>
              p.id === post.id
                ? { ...p, isStarred: res.isStarred, starredAt: res.starredAt }
                : p
            )
          );
        }
        notify(isStarred ? "已加入星标收藏" : "已取消收藏");
      } catch (err) {
        setTotalStarred((prev) => Math.max(0, prev - delta));
        if (isStarredView && !isStarred) {
          void loadPosts({ append: false });
        } else {
          setPosts((prev) =>
            prev.map((p) =>
              p.id === post.id
                ? { ...p, isStarred: !isStarred, starredAt: prevStarredAt }
                : p
            )
          );
        }
        notify(err instanceof Error ? err.message : "更新收藏状态失败", true);
      }
    },
    [isStarredView, loadPosts, notify]
  );

  const handleSelectPost = useCallback(
    (post: PostDto) => {
      setSelectedPostId(post.id);
      if (window.innerWidth <= 768 && !mobileReaderOpen) {
        try {
          window.history.pushState({ mobileReader: true }, "");
          pushedMobileHistoryRef.current = true;
        } catch {
          // ignore history errors
        }
      }
      setMobileReaderOpen(true);
      if (!post.isRead) {
        void updatePostReadState(post, true);
      }
    },
    [mobileReaderOpen, updatePostReadState]
  );

  const handleSyncAll = useCallback(async () => {
    if (syncingAll) return;
    setSyncingAll(true);
    try {
      const res = await api.syncAll();
      await Promise.all([loadSubscriptions(), loadPosts({ append: false })]);
      if (res.skippedLocked) {
        notify("已有同步任务正在执行，请稍后再试");
      } else if (res.failedCount > 0) {
        notify(
          `同步完成：新增 ${res.newPostsCount} 条，${res.failedCount} 个博主失败`,
          true
        );
      } else {
        notify(`同步完成，新增 ${res.newPostsCount} 条微博`);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "同步失败", true);
    } finally {
      setSyncingAll(false);
    }
  }, [loadPosts, loadSubscriptions, notify, syncingAll]);

  const handleRefreshOne = useCallback(
    async (uid: string) => {
      if (refreshingUid) return;
      setRefreshingUid(uid);
      try {
        const res = await api.refreshSubscription(uid);
        await loadSubscriptions();
        if (activeUid === uid || selectedView.type !== "user") {
          await loadPosts({ append: false });
        }
        notify(`已刷新「${res.subscription.screenName}」，新增 ${res.newPostsCount} 条`);
      } catch (err) {
        notify(err instanceof Error ? err.message : "刷新博主失败", true);
        void loadSubscriptions();
      } finally {
        setRefreshingUid(null);
      }
    },
    [activeUid, loadPosts, loadSubscriptions, notify, refreshingUid, selectedView.type]
  );

  const handleDeleteOne = useCallback(
    async (sub: SubscriptionDto) => {
      const confirmed = window.confirm(
        `确定取消订阅「${sub.screenName}」吗？该博主的已抓取记录也会一并移除。`
      );
      if (!confirmed) return;

      try {
        await api.deleteSubscription(sub.weiboUid);
        if (selectedView.type === "user" && selectedView.uid === sub.weiboUid) {
          setSelectedView({ type: "all" });
        }
        await loadSubscriptions();
        await loadPosts({ append: false });
        notify(`已取消订阅「${sub.screenName}」`);
      } catch (err) {
        notify(err instanceof Error ? err.message : "取消订阅失败", true);
      }
    },
    [loadPosts, loadSubscriptions, notify, selectedView]
  );

  const handleAssignSubGroup = useCallback(
    async (uid: string, groupId: number | null) => {
      try {
        await api.updateSubscriptionGroup(uid, groupId);
        await loadSubscriptions();
        if (selectedView.type === "group" || selectedView.type === "ungrouped") {
          await loadPosts({ append: false });
        }
        const targetName =
          groupId === null
            ? "未分组"
            : groups.find((g) => g.id === groupId)?.name ?? "目标分组";
        notify(`已移至「${targetName}」`);
      } catch (err) {
        notify(err instanceof Error ? err.message : "移动分组失败", true);
      }
    },
    [groups, loadPosts, loadSubscriptions, notify, selectedView.type]
  );

  const handleMarkAllRead = useCallback(async () => {
    try {
      const res = await api.markAllRead({
        uid: activeUid,
        groupId: activeGroupId,
        starredOnly: isStarredView || undefined,
      });
      await Promise.all([loadSubscriptions(), loadPosts({ append: false })]);
      notify(`已将 ${res.updatedCount} 条微博标为已读`);
    } catch (err) {
      notify(err instanceof Error ? err.message : "操作失败", true);
    }
  }, [activeGroupId, activeUid, isStarredView, loadPosts, loadSubscriptions, notify]);

  const handleQuickAdd = useCallback(
    async (uid: string) => {
      if (quickAddingUid) return;
      setQuickAddingUid(uid);
      try {
        const res = await api.addSubscription(uid);
        await loadSubscriptions();
        setSelectedView({ type: "user", uid: res.subscription.weiboUid });
        notify(`已订阅「${res.subscription.screenName}」，抓取 ${res.newPostsCount} 条微博`);
      } catch (err) {
        notify(err instanceof Error ? err.message : "添加失败", true);
      } finally {
        setQuickAddingUid(null);
      }
    },
    [loadSubscriptions, notify, quickAddingUid]
  );

  // Keyboard shortcuts
  useEffect(() => {
    if (authPhase !== "ready") return;
    function onKeyDown(e: KeyboardEvent) {
      if (
        showAddModal ||
        showGroupModal ||
        actionSub ||
        showSettingsModal ||
        lightboxState
      ) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        target?.isContentEditable
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "j" && selectedPostIndex < posts.length - 1) {
        e.preventDefault();
        handleSelectPost(posts[selectedPostIndex + 1]);
      } else if (e.key === "k" && selectedPostIndex > 0) {
        e.preventDefault();
        handleSelectPost(posts[selectedPostIndex - 1]);
      } else if (e.key === "m" && selectedPost) {
        e.preventDefault();
        void updatePostReadState(selectedPost, !selectedPost.isRead);
      } else if (e.key === "s" && selectedPost) {
        e.preventDefault();
        void updatePostStarState(selectedPost, !selectedPost.isStarred);
      } else if (e.key === "o" && selectedPost) {
        e.preventDefault();
        window.open(selectedPost.originalUrl, "_blank", "noopener,noreferrer");
      } else if (e.key === "r") {
        e.preventDefault();
        if (activeUid) {
          void handleRefreshOne(activeUid);
        } else {
          void handleSyncAll();
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    actionSub,
    activeUid,
    authPhase,
    handleRefreshOne,
    handleSelectPost,
    handleSyncAll,
    lightboxState,
    posts,
    selectedPost,
    selectedPostIndex,
    showAddModal,
    showGroupModal,
    showSettingsModal,
    updatePostReadState,
    updatePostStarState,
  ]);

  if (authPhase === "loading") {
    return (
      <div className="auth-screen">
        <Loader2 size={24} className="spin" style={{ color: "var(--accent)" }} />
      </div>
    );
  }

  if (authPhase === "setup" || authPhase === "login") {
    return (
      <AuthGate
        mode={authPhase}
        onAuthenticated={() => setAuthPhase("ready")}
      />
    );
  }

  const listTitle =
    selectedView.type === "all"
      ? "全部时间线"
      : selectedView.type === "unread"
        ? "仅看未读"
        : selectedView.type === "starred"
          ? "星标收藏"
          : selectedView.type === "group"
            ? selectedGroup?.name ?? "分组动态"
            : selectedView.type === "ungrouped"
              ? "未分组"
              : selectedSub?.screenName ?? "博主动态";

  const handleExpandPost = useCallback(
    async (post: PostDto) => {
      if (expandingPostId !== null) return;
      setExpandingPostId(post.id);
      try {
        const res = await api.expandPost(post.id);
        setPosts((prev) => prev.map((p) => (p.id === post.id ? res.post : p)));
        notify(res.expanded ? "已加载完整长文内容" : "当前已是最新全文或暂无法展开");
      } catch (err) {
        notify(err instanceof Error ? err.message : "拉取长文失败", true);
      } finally {
        setExpandingPostId(null);
      }
    },
    [expandingPostId, notify]
  );

  const handleViewChange = (view: SelectedView) => {
    setSelectedView(view);
    if (mobileReaderOpen) {
      closeMobileReader();
    }
  };

  return (
    <>
      <div
        className={`app-shell ${sidebarOpen ? "sidebar-open" : ""} ${
          mobileReaderOpen ? "mobile-reader-open" : ""
        }`}
      >
        <Sidebar
          subscriptions={subscriptions}
          groups={groups}
          totalUnread={totalUnread}
          totalStarred={totalStarred}
          selectedView={selectedView}
          syncingAll={syncingAll}
          refreshingUid={refreshingUid}
          theme={theme}
          onSelectView={handleViewChange}
          onOpenAdd={() => setShowAddModal(true)}
          onOpenGroupManager={() => setShowGroupModal(true)}
          onManageSub={(sub) => setActionSub(sub)}
          onOpenSettings={() => setShowSettingsModal(true)}
          onSyncAll={() => void handleSyncAll()}
          onRefreshOne={(uid) => void handleRefreshOne(uid)}
          onDeleteOne={(sub) => void handleDeleteOne(sub)}
          onToggleTheme={() =>
            setTheme((prev) => (prev === "dark" ? "light" : "dark"))
          }
          onCloseMobile={() => setSidebarOpen(false)}
        />

        <FeedList
          title={listTitle}
          showAuthor={selectedView.type !== "user"}
          posts={posts}
          selectedPostId={selectedPostId}
          loading={loadingPosts}
          loadingMore={loadingMore}
          hasMore={hasMore}
          unreadOnly={effectiveUnreadOnly}
          lockUnreadFilter={selectedView.type === "unread"}
          isStarredView={isStarredView}
          searchQuery={searchInput}
          originalOnly={originalOnly}
          mediaOnly={mediaOnly}
          daysFilter={daysFilter}
          syncErrorBanner={
            selectedSub?.status === "error" ? selectedSub.lastError : null
          }
          syncing={syncingAll || refreshingUid !== null}
          selectedView={selectedView}
          totalUnread={totalUnread}
          totalStarred={totalStarred}
          onOpenMenu={() => setSidebarOpen(true)}
          onToggleUnreadOnly={setUnreadOnlyToggle}
          onSearchChange={setSearchInput}
          onToggleOriginalOnly={setOriginalOnly}
          onToggleMediaOnly={setMediaOnly}
          onDaysFilterChange={setDaysFilter}
          onResetFilters={() => {
            setOriginalOnly(false);
            setMediaOnly(false);
            setDaysFilter(0);
          }}
          onMarkAllRead={() => void handleMarkAllRead()}
          onSync={() => {
            if (activeUid) {
              void handleRefreshOne(activeUid);
            } else {
              void handleSyncAll();
            }
          }}
          onSelectPost={handleSelectPost}
          onToggleStar={(post) => void updatePostStarState(post, !post.isStarred)}
          onSelectView={handleViewChange}
          onLoadMore={() => {
            if (nextCursor) void loadPosts({ append: true, cursor: nextCursor });
          }}
        />

        <PostReader
          post={selectedPost}
          hasSubscriptions={subscriptions.length > 0}
          canPrev={selectedPostIndex > 0}
          canNext={selectedPostIndex >= 0 && selectedPostIndex < posts.length - 1}
          expandingPostId={expandingPostId}
          quickAddingUid={quickAddingUid}
          onBackMobile={closeMobileReader}
          onToggleRead={() => {
            if (selectedPost) {
              void updatePostReadState(selectedPost, !selectedPost.isRead);
            }
          }}
          onToggleStar={() => {
            if (selectedPost) {
              void updatePostStarState(selectedPost, !selectedPost.isStarred);
            }
          }}
          onExpandPost={(post) => void handleExpandPost(post)}
          onPrev={() => {
            if (selectedPostIndex > 0) handleSelectPost(posts[selectedPostIndex - 1]);
          }}
          onNext={() => {
            if (selectedPostIndex >= 0 && selectedPostIndex < posts.length - 1) {
              handleSelectPost(posts[selectedPostIndex + 1]);
            }
          }}
          onOpenLightbox={(items, index) => setLightboxState({ items, index })}
          onOpenAdd={() => setShowAddModal(true)}
          onQuickAdd={(uid) => void handleQuickAdd(uid)}
        />
      </div>

      {showAddModal && (
        <AddSubscriptionModal
          groups={groups}
          defaultGroupId={selectedView.type === "group" ? selectedView.groupId : null}
          onClose={() => setShowAddModal(false)}
          onAdded={({ subscription, newPostsCount, alreadySubscribed }) => {
            setShowAddModal(false);
            void loadSubscriptions();
            const sameView =
              selectedView.type === "user" &&
              selectedView.uid === subscription.weiboUid &&
              !unreadOnlyToggle;
            setSelectedView({ type: "user", uid: subscription.weiboUid });
            setUnreadOnlyToggle(false);
            if (sameView) {
              void loadPosts({ append: false });
            }
            notify(
              alreadySubscribed
                ? `已刷新「${subscription.screenName}」，新增 ${newPostsCount} 条`
                : `已订阅「${subscription.screenName}」，抓取 ${newPostsCount} 条微博`
            );
          }}
        />
      )}

      {showGroupModal && (
        <GroupManagerModal
          groups={groups}
          subscriptions={subscriptions}
          onClose={() => setShowGroupModal(false)}
          onChanged={async () => {
            await loadSubscriptions();
            if (selectedView.type === "group" || selectedView.type === "ungrouped") {
              await loadPosts({ append: false });
            }
          }}
          onGroupDeleted={(deletedId) => {
            if (selectedView.type === "group" && selectedView.groupId === deletedId) {
              setSelectedView({ type: "all" });
            }
          }}
          onNotify={notify}
        />
      )}

      {actionSub && (
        <SubscriptionActionModal
          subscription={actionSub}
          groups={groups}
          refreshing={refreshingUid === actionSub.weiboUid}
          onAssignGroup={handleAssignSubGroup}
          onRefresh={(uid) => void handleRefreshOne(uid)}
          onDelete={(sub) => void handleDeleteOne(sub)}
          onOpenGroupManager={() => setShowGroupModal(true)}
          onClose={() => setActionSub(null)}
        />
      )}

      {showSettingsModal && (
        <SettingsModal
          groups={groups}
          subscriptions={subscriptions}
          canInstallPwa={deferredInstallPrompt !== null}
          isStandalone={isStandalone}
          onInstallPwa={handleInstallPwa}
          onRefreshSubscription={handleRefreshOne}
          onDataChanged={async () => {
            await Promise.all([loadSubscriptions(), loadPosts({ append: false })]);
          }}
          onClose={() => setShowSettingsModal(false)}
          onLoggedOut={() => {
            setShowSettingsModal(false);
            setSubscriptions([]);
            setGroups([]);
            setPosts([]);
            setTotalStarred(0);
            setSelectedPostId(null);
            setAuthPhase("login");
          }}
          onNotify={notify}
        />
      )}

      {lightboxState && (
        <Lightbox
          items={lightboxState.items}
          index={lightboxState.index}
          onChangeIndex={(index) =>
            setLightboxState((prev) => (prev ? { ...prev, index } : null))
          }
          onClose={() => setLightboxState(null)}
        />
      )}

      {toasts.length > 0 && (
        <div className="toast-container" aria-live="polite">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`toast ${t.isError ? "toast-error" : ""}`}
            >
              {t.message}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
