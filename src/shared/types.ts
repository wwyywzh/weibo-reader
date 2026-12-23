export interface MediaItem {
  type: "image" | "livephoto";
  url: string;
  largeUrl: string;
  videoUrl?: string;
  width?: number;
  height?: number;
}

export interface PageInfo {
  type: "video" | "article" | "webpage";
  title?: string;
  subtitle?: string;
  url?: string;
  picUrl?: string;
  videoUrl?: string;
  videoHdUrl?: string;
}

export interface RetweetedPost {
  mid: string;
  bid?: string | null;
  weiboUid?: string | null;
  screenName: string;
  avatarUrl?: string | null;
  publishedAt?: number | null;
  textHtml: string;
  textPlain: string;
  isLongText: boolean;
  isDeleted?: boolean;
  media: MediaItem[];
  pageInfo?: PageInfo | null;
  originalUrl?: string | null;
  repostsCount?: number;
  commentsCount?: number;
  attitudesCount?: number;
}

export interface GroupDto {
  id: number;
  name: string;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
  subscriptionCount: number;
  unreadCount: number;
}

export interface SubscriptionDto {
  id: number;
  weiboUid: string;
  groupId: number | null;
  containerId: string | null;
  screenName: string;
  avatarUrl: string | null;
  description: string | null;
  verified: boolean;
  verifiedReason: string | null;
  followersCount: string | null;
  status: "active" | "paused" | "error";
  lastFetchedAt: number | null;
  lastPostId: string | null;
  consecutiveErrors: number;
  lastError: string | null;
  createdAt: number;
  updatedAt: number;
  unreadCount: number;
  totalCount: number;
}

export interface SubscriptionsResponse {
  subscriptions: SubscriptionDto[];
  groups: GroupDto[];
  totalUnread: number;
  totalPosts: number;
  totalStarred: number;
}

export interface PostDto {
  id: number;
  mid: string;
  bid: string | null;
  weiboUid: string;
  screenName: string;
  avatarUrl: string | null;
  verified: boolean;
  verifiedReason: string | null;
  publishedAt: number;
  textHtml: string;
  textPlain: string;
  isLongText: boolean;
  isTop: boolean;
  isRetweet: boolean;
  retweeted: RetweetedPost | null;
  media: MediaItem[];
  pageInfo: PageInfo | null;
  sourceClient: string | null;
  repostsCount: number;
  commentsCount: number;
  attitudesCount: number;
  isRead: boolean;
  readAt: number | null;
  isStarred: boolean;
  starredAt: number | null;
  fetchedAt: number;
  originalUrl: string;
}

export interface PostsResponse {
  posts: PostDto[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface SyncLogDto {
  id: number;
  triggerType: string;
  startedAt: number;
  finishedAt: number;
  checkedCount: number;
  newPostsCount: number;
  failedCount: number;
  errorSummary: string | null;
}

export interface AuthStatusDto {
  initialized: boolean;
  authenticated: boolean;
  usesEnvPassword: boolean;
}

export interface SubscriptionHealthDto {
  weiboUid: string;
  screenName: string;
  status: "active" | "paused" | "error";
  lastFetchedAt: number | null;
  consecutiveErrors: number;
  lastError: string | null;
  totalCount: number;
}

export interface CookieTestResultDto {
  ok: boolean;
  source: "custom" | "visitor";
  testedUid: string;
  screenName?: string;
  latencyMs: number;
  message: string;
}

export interface CleanupResultDto {
  ok: boolean;
  deletedCount: number;
  remainingPosts: number;
  retentionDays: number;
}

export interface ImportSubscriptionsResultDto {
  ok: boolean;
  groupsCreated: number;
  subscriptionsAdded: number;
  subscriptionsUpdated: number;
  subscriptionsSkipped: number;
}

export interface SettingsDto {
  hasCustomCookie: boolean;
  cookieSource: "custom" | "visitor";
  customCookiePreview: string | null;
  visitorCookieUpdatedAt: number | null;
  cronSchedule: string;
  usesEnvPassword: boolean;
  recentSyncLogs: SyncLogDto[];
  retentionDays: number;
  lastCleanupAt: number | null;
  lastCleanupDeleted: number;
  rssToken: string | null;
  subscriptionHealth: SubscriptionHealthDto[];
  errorSubscriptionCount: number;
}

export interface SyncResultDto {
  checkedCount: number;
  newPostsCount: number;
  failedCount: number;
  errors: Array<{ uid: string; name?: string; error: string }>;
  skippedLocked?: boolean;
}

