import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  Activity,
  Check,
  Copy,
  Download,
  FileDown,
  Loader2,
  LogOut,
  RefreshCw,
  Rss,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { api } from "../api";
import type {
  CookieTestResultDto,
  GroupDto,
  SettingsDto,
  SubscriptionDto,
} from "../../shared/types";
import { formatFullDateTime, formatRelativeTime } from "../utils/format";

interface SettingsModalProps {
  groups: GroupDto[];
  subscriptions: SubscriptionDto[];
  canInstallPwa: boolean;
  isStandalone: boolean;
  onInstallPwa: () => Promise<void> | void;
  onRefreshSubscription: (uid: string) => Promise<void>;
  onDataChanged: () => Promise<void>;
  onClose: () => void;
  onLoggedOut: () => void;
  onNotify: (message: string, isError?: boolean) => void;
}

const RETENTION_OPTIONS = [
  { value: 0, label: "永久保留（不自动清理）" },
  { value: 30, label: "保留近 30 天" },
  { value: 60, label: "保留近 60 天" },
  { value: 90, label: "保留近 90 天" },
  { value: 180, label: "保留近 180 天" },
  { value: 365, label: "保留近 365 天" },
];

/**
 * Works over plain HTTP on LAN (where navigator.clipboard is undefined)
 * by falling back to a temporary textarea + execCommand("copy").
 */
async function copyTextWithFallback(text: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.top = "-9999px";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  try {
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    if (!ok) throw new Error("execCommand copy failed");
  } finally {
    document.body.removeChild(textarea);
  }
}

export function SettingsModal({
  groups,
  subscriptions,
  canInstallPwa,
  isStandalone,
  onInstallPwa,
  onRefreshSubscription,
  onDataChanged,
  onClose,
  onLoggedOut,
  onNotify,
}: SettingsModalProps) {
  const [settings, setSettings] = useState<SettingsDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [cookieInput, setCookieInput] = useState("");
  const [savingCookie, setSavingCookie] = useState(false);
  const [testingCookie, setTestingCookie] = useState(false);
  const [cookieTestResult, setCookieTestResult] = useState<CookieTestResultDto | null>(null);

  const [retentionDays, setRetentionDays] = useState(0);
  const [savingRetention, setSavingRetention] = useState(false);
  const [runningCleanup, setRunningCleanup] = useState(false);

  const [bloggerUid, setBloggerUid] = useState("");
  const [bloggerOriginalOnly, setBloggerOriginalOnly] = useState(false);
  const [copiedBloggerRss, setCopiedBloggerRss] = useState(false);
  const [rssScope, setRssScope] = useState("all");
  const [rssFormat, setRssFormat] = useState<"rss" | "atom">("rss");
  const [rssOriginalOnly, setRssOriginalOnly] = useState(false);
  const [updatingRss, setUpdatingRss] = useState(false);
  const [copiedRss, setCopiedRss] = useState(false);

  const [importing, setImporting] = useState(false);
  const [retryingUid, setRetryingUid] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [savingPwd, setSavingPwd] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  async function reloadSettings() {
    const data = await api.getSettings();
    setSettings(data);
    setRetentionDays(data.retentionDays ?? 0);
  }

  useEffect(() => {
    let active = true;
    api
      .getSettings()
      .then((data) => {
        if (active) {
          setSettings(data);
          setRetentionDays(data.retentionDays ?? 0);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "加载设置失败");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const effectiveBloggerUid = subscriptions.some(
    (s) => s.weiboUid === bloggerUid
  )
    ? bloggerUid
    : (subscriptions[0]?.weiboUid ?? "");

  const bloggerFeedUrl = useMemo(() => {
    if (!effectiveBloggerUid || typeof window === "undefined") return "";
    const base = `${window.location.origin}/weibo/user/${effectiveBloggerUid}`;
    return bloggerOriginalOnly ? `${base}?originalOnly=1` : base;
  }, [bloggerOriginalOnly, effectiveBloggerUid]);

  const rssFeedUrl = useMemo(() => {
    if (!settings?.rssToken || typeof window === "undefined") return "";
    const base = `${window.location.origin}/api/feed/${settings.rssToken}/${
      rssFormat === "atom" ? "atom.xml" : "rss.xml"
    }`;
    const qs = new URLSearchParams();
    if (rssScope === "starred") {
      qs.set("starredOnly", "1");
    } else if (rssScope === "ungrouped") {
      qs.set("groupId", "ungrouped");
    } else if (rssScope.startsWith("group:")) {
      qs.set("groupId", rssScope.slice(6));
    }
    if (rssOriginalOnly) {
      qs.set("originalOnly", "1");
    }
    const qStr = qs.toString();
    return qStr ? `${base}?${qStr}` : base;
  }, [rssFormat, rssOriginalOnly, rssScope, settings?.rssToken]);

  async function handleCopyBloggerRss() {
    if (!bloggerFeedUrl) return;
    try {
      await copyTextWithFallback(bloggerFeedUrl);
      setCopiedBloggerRss(true);
      window.setTimeout(() => setCopiedBloggerRss(false), 1800);
      onNotify("已复制博主 RSS 链接");
    } catch {
      onNotify("复制失败，请手动选中链接复制", true);
    }
  }

  async function handleSaveCookie(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setSavingCookie(true);
    try {
      const res = await api.updateSettings({ weiboCookie: cookieInput.trim() });
      setSettings(res.settings);
      setCookieInput("");
      setCookieTestResult(null);
      setSuccessMsg("微博 Cookie 设置已保存");
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSavingCookie(false);
    }
  }

  async function handleTestCookie() {
    setError(null);
    setSuccessMsg(null);
    setTestingCookie(true);
    try {
      const res = await api.testCookie(cookieInput.trim() || undefined);
      setCookieTestResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "检测 Cookie 失败");
    } finally {
      setTestingCookie(false);
    }
  }

  async function handleClearCookie() {
    setError(null);
    setSuccessMsg(null);
    setSavingCookie(true);
    try {
      const res = await api.updateSettings({ weiboCookie: "", clearVisitorCache: true });
      setSettings(res.settings);
      setCookieInput("");
      setCookieTestResult(null);
      setSuccessMsg("已恢复自动访客态并清除缓存");
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作失败");
    } finally {
      setSavingCookie(false);
    }
  }

  async function handleRefreshVisitor() {
    setError(null);
    setSuccessMsg(null);
    setSavingCookie(true);
    try {
      const res = await api.updateSettings({ clearVisitorCache: true });
      setSettings(res.settings);
      setCookieTestResult(null);
      setSuccessMsg("已清除访客态缓存，下次抓取时将重新获取");
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作失败");
    } finally {
      setSavingCookie(false);
    }
  }

  async function handleRetrySub(uid: string) {
    setRetryingUid(uid);
    try {
      await onRefreshSubscription(uid);
      await reloadSettings();
    } finally {
      setRetryingUid(null);
    }
  }

  async function handleSaveRetention(nextDays: number) {
    setError(null);
    setSuccessMsg(null);
    setRetentionDays(nextDays);
    setSavingRetention(true);
    try {
      const res = await api.updateSettings({ retentionDays: nextDays });
      setSettings(res.settings);
      setSuccessMsg(
        nextDays === 0
          ? "已设为永久保留，不自动清理旧微博"
          : `已更新自动清理策略：保留近 ${nextDays} 天已读微博（收藏永久保留）`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存清理策略失败");
    } finally {
      setSavingRetention(false);
    }
  }

  async function handleRunCleanupNow() {
    if (retentionDays <= 0) {
      setError("请先选择大于 0 的保留天数后再执行手动清理");
      return;
    }
    const confirmed = window.confirm(
      `确定立即清理 ${retentionDays} 天前所有「已读且未收藏」的微博吗？未读微博和星标收藏不会被删除。`
    );
    if (!confirmed) return;

    setError(null);
    setSuccessMsg(null);
    setRunningCleanup(true);
    try {
      const res = await api.runCleanup(retentionDays);
      await Promise.all([reloadSettings(), onDataChanged()]);
      setSuccessMsg(
        res.deletedCount > 0
          ? `清理完成：已移除 ${res.deletedCount} 条旧微博，剩余 ${res.remainingPosts} 条`
          : `没有符合清理条件的旧微博（当前共 ${res.remainingPosts} 条）`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "执行清理失败");
    } finally {
      setRunningCleanup(false);
    }
  }

  async function handleGenerateRssToken() {
    if (settings?.rssToken) {
      const confirmed = window.confirm(
        "重置私有 RSS 令牌后，旧链接将立即失效，需要在外部 RSS 客户端中更新地址。确定继续吗？"
      );
      if (!confirmed) return;
    }
    setError(null);
    setSuccessMsg(null);
    setUpdatingRss(true);
    try {
      const res = await api.generateRssToken();
      setSettings(res.settings);
      setSuccessMsg("已生成新的私有 RSS 订阅链接");
    } catch (err) {
      setError(err instanceof Error ? err.message : "生成 RSS 令牌失败");
    } finally {
      setUpdatingRss(false);
    }
  }

  async function handleDisableRssToken() {
    const confirmed = window.confirm("停用后，当前所有私有 RSS/Atom 链接都将失效。确定停用吗？");
    if (!confirmed) return;
    setError(null);
    setSuccessMsg(null);
    setUpdatingRss(true);
    try {
      const res = await api.deleteRssToken();
      setSettings(res.settings);
      setSuccessMsg("已停用私有 RSS 订阅源");
    } catch (err) {
      setError(err instanceof Error ? err.message : "停用失败");
    } finally {
      setUpdatingRss(false);
    }
  }

  async function handleCopyRssUrl() {
    if (!rssFeedUrl) return;
    try {
      await copyTextWithFallback(rssFeedUrl);
      setCopiedRss(true);
      window.setTimeout(() => setCopiedRss(false), 1800);
      onNotify("已复制私有 RSS 链接");
    } catch {
      onNotify("复制失败，请手动选中链接复制", true);
    }
  }

  async function handleImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setError(null);
    setSuccessMsg(null);
    setImporting(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const res = await api.importSubscriptions(parsed);
      await Promise.all([reloadSettings(), onDataChanged()]);
      setSuccessMsg(
        `导入完成：新建分组 ${res.groupsCreated} 个，新增订阅 ${res.subscriptionsAdded} 个，更新分组 ${res.subscriptionsUpdated} 个，跳过已有 ${res.subscriptionsSkipped} 个`
      );
    } catch (err) {
      setError(
        err instanceof SyntaxError
          ? "导入失败：文件不是有效的 JSON 格式"
          : err instanceof Error
            ? err.message
            : "导入失败"
      );
    } finally {
      setImporting(false);
    }
  }

  async function handleUpdatePassword(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    if (newPassword.length < 6) {
      setError("新口令长度至少为 6 位");
      return;
    }
    setSavingPwd(true);
    try {
      const res = await api.updateSettings({ currentPassword, newPassword });
      setSettings(res.settings);
      setCurrentPassword("");
      setNewPassword("");
      setSuccessMsg("访问口令已更新");
    } catch (err) {
      setError(err instanceof Error ? err.message : "修改口令失败");
    } finally {
      setSavingPwd(false);
    }
  }

  async function handleLogout() {
    try {
      await api.logout();
      onLoggedOut();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "退出失败", true);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      onClick={onClose}
    >
      <div
        className="modal-card modal-card-wide"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="settings-title">设置与运维中心</h2>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="关闭"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {error && (
            <div className="alert alert-error" role="alert">
              {error}
            </div>
          )}
          {successMsg && (
            <div className="alert alert-ok" role="status">
              {successMsg}
            </div>
          )}

          {loading || !settings ? (
            <div style={{ padding: 28, textAlign: "center", color: "var(--ink-muted)" }}>
              <Loader2 size={20} className="spin" />
            </div>
          ) : (
            <>
              <section className="settings-section">
                <div className="settings-section-title">
                  <span>微博抓取凭证</span>
                  <span
                    className={`status-pill ${
                      settings.cookieSource === "custom"
                        ? "status-pill-ok"
                        : "status-pill-warn"
                    }`}
                  >
                    {settings.cookieSource === "custom"
                      ? "自定义 Cookie"
                      : "自动访客态"}
                  </span>
                </div>

                <p className="field-help" style={{ marginTop: 0, marginBottom: 12 }}>
                  默认使用自动生成的微博访客凭证（无需登录）。若部分博主仅登录后可见或云端 IP 遇到风控，可在此填入个人浏览器抓取的 Cookie（至少包含 <code>SUB=...</code>），保存前可先一键检测有效性。
                </p>

                {settings.hasCustomCookie && settings.customCookiePreview && (
                  <p className="field-help" style={{ marginTop: 0, marginBottom: 10 }}>
                    当前已配置：<code>{settings.customCookiePreview}</code>
                  </p>
                )}

                {cookieTestResult && (
                  <div
                    className={`alert ${cookieTestResult.ok ? "alert-ok" : "alert-error"}`}
                    role="status"
                    style={{ marginBottom: 10 }}
                  >
                    {cookieTestResult.message}
                  </div>
                )}

                <form onSubmit={handleSaveCookie}>
                  <div className="field">
                    <textarea
                      className="textarea"
                      value={cookieInput}
                      onChange={(e) => setCookieInput(e.target.value)}
                      placeholder="粘贴新的微博 Cookie（例如 SUB=...; SUBP=...），保存后将覆盖当前配置"
                    />
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    <button
                      type="submit"
                      className="btn btn-primary btn-sm"
                      disabled={savingCookie || !cookieInput.trim()}
                    >
                      保存 Cookie
                    </button>
                    <button
                      id="btn-test-cookie"
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={testingCookie}
                      onClick={() => void handleTestCookie()}
                    >
                      {testingCookie ? (
                        <Loader2 size={12} className="spin" />
                      ) : (
                        <ShieldCheck size={13} />
                      )}
                      <span>
                        {cookieInput.trim() ? "检测输入 Cookie" : "检测当前凭证"}
                      </span>
                    </button>
                    {settings.hasCustomCookie ? (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={savingCookie}
                        onClick={handleClearCookie}
                      >
                        清除并恢复自动访客态
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={savingCookie}
                        onClick={handleRefreshVisitor}
                      >
                        <RefreshCw size={12} />
                        <span>重置访客缓存</span>
                      </button>
                    )}
                  </div>
                </form>
              </section>

              <section className="settings-section">
                <div className="settings-section-title">
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <Activity size={14} />
                    <span>抓取健康监控</span>
                  </span>
                  <span
                    className={`status-pill ${
                      settings.errorSubscriptionCount > 0
                        ? "status-pill-err"
                        : "status-pill-ok"
                    }`}
                  >
                    {settings.errorSubscriptionCount > 0
                      ? `${settings.errorSubscriptionCount} 个异常`
                      : "全部正常"}
                  </span>
                </div>

                {settings.subscriptionHealth.length === 0 ? (
                  <p className="field-help" style={{ marginTop: 0 }}>暂无订阅账号。</p>
                ) : (
                  <div style={{ overflowX: "auto", marginBottom: 14 }}>
                    <table className="sync-log-table">
                      <thead>
                        <tr>
                          <th>博主</th>
                          <th>状态</th>
                          <th>最近抓取</th>
                          <th>连续失败</th>
                          <th>操作</th>
                        </tr>
                      </thead>
                      <tbody className="tabular-nums">
                        {settings.subscriptionHealth.map((item) => {
                          const isErr = item.status === "error" || item.consecutiveErrors > 0;
                          return (
                            <tr key={item.weiboUid} title={item.lastError ?? undefined}>
                              <td>
                                <div style={{ fontWeight: 550 }}>{item.screenName}</div>
                                {item.lastError && (
                                  <div className="health-error-note">{item.lastError}</div>
                                )}
                              </td>
                              <td>
                                <span
                                  className={`status-pill ${
                                    isErr ? "status-pill-err" : "status-pill-ok"
                                  }`}
                                >
                                  {isErr ? "异常" : "正常"}
                                </span>
                              </td>
                              <td style={{ whiteSpace: "nowrap" }}>
                                {item.lastFetchedAt
                                  ? formatRelativeTime(item.lastFetchedAt)
                                  : "尚未抓取"}
                              </td>
                              <td
                                style={{
                                  color: isErr ? "var(--status-err)" : "var(--ink-muted)",
                                }}
                              >
                                {item.consecutiveErrors}
                              </td>
                              <td>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  disabled={retryingUid !== null}
                                  onClick={() => void handleRetrySub(item.weiboUid)}
                                  style={{ padding: "3px 8px" }}
                                >
                                  <RefreshCw
                                    size={12}
                                    className={retryingUid === item.weiboUid ? "spin" : undefined}
                                  />
                                  <span>重试</span>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="settings-section-title" style={{ marginTop: 6 }}>
                  <span>定时刷新日志</span>
                  <span className="status-pill status-pill-ok">
                    {settings.cronSchedule}
                  </span>
                </div>
                {settings.recentSyncLogs.length === 0 ? (
                  <p className="field-help">暂无批量同步记录。</p>
                ) : (
                  <div style={{ overflowX: "auto" }}>
                    <table className="sync-log-table">
                      <thead>
                        <tr>
                          <th>时间</th>
                          <th>触发</th>
                          <th>检查</th>
                          <th>新增</th>
                          <th>失败</th>
                        </tr>
                      </thead>
                      <tbody className="tabular-nums">
                        {settings.recentSyncLogs.map((log) => (
                          <tr key={log.id} title={log.errorSummary ?? undefined}>
                            <td style={{ whiteSpace: "nowrap" }}>
                              {formatFullDateTime(log.startedAt)}
                            </td>
                            <td>{log.triggerType === "cron" ? "定时" : "手动"}</td>
                            <td>{log.checkedCount}</td>
                            <td>{log.newPostsCount}</td>
                            <td
                              style={{
                                color:
                                  log.failedCount > 0
                                    ? "var(--status-err)"
                                    : "var(--ink-muted)",
                              }}
                            >
                              {log.failedCount}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="settings-section">
                <div className="settings-section-title">
                  <span>数据保留与自动清理</span>
                  <span className="status-pill status-pill-ok">
                    {retentionDays > 0 ? `保留 ${retentionDays} 天` : "永久保留"}
                  </span>
                </div>
                <p className="field-help" style={{ marginTop: 0, marginBottom: 10 }}>
                  自动清理仅删除超出保留天数的<strong>已读且未收藏</strong>微博；未读微博与星标收藏始终永久保留。
                </p>
                <div className="settings-inline-controls">
                  <select
                    id="retention-days-select"
                    className="select"
                    value={retentionDays}
                    disabled={savingRetention}
                    onChange={(e) => void handleSaveRetention(Number(e.target.value))}
                    aria-label="数据保留周期"
                  >
                    {RETENTION_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <button
                    id="btn-run-cleanup"
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={runningCleanup || retentionDays <= 0}
                    onClick={() => void handleRunCleanupNow()}
                  >
                    {runningCleanup ? (
                      <Loader2 size={12} className="spin" />
                    ) : (
                      <Trash2 size={13} />
                    )}
                    <span>立即清理</span>
                  </button>
                </div>
                {settings.lastCleanupAt && (
                  <p className="field-help" style={{ marginTop: 8, marginBottom: 0 }}>
                    上次清理：{formatFullDateTime(settings.lastCleanupAt)}（清理 {settings.lastCleanupDeleted} 条）
                  </p>
                )}
              </section>

              <section className="settings-section">
                <div className="settings-section-title">
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <Rss size={14} />
                    <span>RSS / Atom 订阅源</span>
                  </span>
                </div>

                <div style={{ marginBottom: 16 }}>
                  <p className="field-help" style={{ marginTop: 0, marginBottom: 8 }}>
                    <strong>单博主 RSS（RSSHub 兼容格式）</strong>：地址为 <code>/weibo/user/&lt;UID&gt;</code>，无需令牌，可直接替换 RSSHub 的同格式订阅地址，客户端无需修改已有链接。
                  </p>
                  {subscriptions.length === 0 ? (
                    <p className="field-help" style={{ margin: 0 }}>
                      当前还没有订阅博主，添加订阅后这里会自动生成对应的 RSS 链接。
                    </p>
                  ) : (
                    <>
                      <div className="settings-inline-controls" style={{ marginBottom: 10 }}>
                        <select
                          className="select"
                          value={effectiveBloggerUid}
                          onChange={(e) => setBloggerUid(e.target.value)}
                          aria-label="选择博主生成 RSS"
                        >
                          {subscriptions.map((s) => (
                            <option key={s.weiboUid} value={s.weiboUid}>
                              博主：{s.screenName}
                            </option>
                          ))}
                        </select>
                        <label className="inline-check-label">
                          <input
                            type="checkbox"
                            checked={bloggerOriginalOnly}
                            onChange={(e) => setBloggerOriginalOnly(e.target.checked)}
                          />
                          <span>仅原创</span>
                        </label>
                      </div>
                      <div className="rss-url-row">
                        <input
                          id="blogger-rss-feed-url-input"
                          type="text"
                          className="input"
                          readOnly
                          value={bloggerFeedUrl}
                          onFocus={(e) => e.currentTarget.select()}
                        />
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => void handleCopyBloggerRss()}
                        >
                          {copiedBloggerRss ? <Check size={13} /> : <Copy size={13} />}
                          <span>{copiedBloggerRss ? "已复制" : "复制"}</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>

                <div
                  className="field-help"
                  style={{ marginTop: 0, marginBottom: 10, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}
                >
                  <span>聚合 / 分组 / 星标订阅源（带私有令牌保护，支持 RSS 2.0 / Atom 1.0）</span>
                  <span
                    className={`status-pill ${settings.rssToken ? "status-pill-ok" : "status-pill-warn"}`}
                  >
                    {settings.rssToken ? "已启用" : "未启用"}
                  </span>
                </div>

                {!settings.rssToken ? (
                  <button
                    id="btn-enable-rss"
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={updatingRss}
                    onClick={() => void handleGenerateRssToken()}
                  >
                    {updatingRss ? <Loader2 size={12} className="spin" /> : <Rss size={13} />}
                    <span>生成私有 RSS 链接</span>
                  </button>
                ) : (
                  <div className="rss-config-box">
                    <div className="settings-inline-controls" style={{ marginBottom: 10 }}>
                      <select
                        className="select"
                        value={rssScope}
                        onChange={(e) => setRssScope(e.target.value)}
                        aria-label="RSS 输出范围"
                      >
                        <option value="all">全部时间线</option>
                        <option value="starred">星标收藏</option>
                        <option value="ungrouped">未分组订阅</option>
                        {groups.map((g) => (
                          <option key={g.id} value={`group:${g.id}`}>
                            分组：{g.name}
                          </option>
                        ))}
                      </select>

                      <select
                        className="select"
                        style={{ maxWidth: 130 }}
                        value={rssFormat}
                        onChange={(e) => setRssFormat(e.target.value as "rss" | "atom")}
                        aria-label="RSS 格式"
                      >
                        <option value="rss">RSS 2.0</option>
                        <option value="atom">Atom 1.0</option>
                      </select>

                      <label className="inline-check-label">
                        <input
                          type="checkbox"
                          checked={rssOriginalOnly}
                          onChange={(e) => setRssOriginalOnly(e.target.checked)}
                        />
                        <span>仅原创</span>
                      </label>
                    </div>

                    <div className="rss-url-row">
                      <input
                        id="rss-feed-url-input"
                        type="text"
                        className="input"
                        readOnly
                        value={rssFeedUrl}
                        onFocus={(e) => e.currentTarget.select()}
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => void handleCopyRssUrl()}
                      >
                        {copiedRss ? <Check size={13} /> : <Copy size={13} />}
                        <span>{copiedRss ? "已复制" : "复制"}</span>
                      </button>
                    </div>

                    <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={updatingRss}
                        onClick={() => void handleGenerateRssToken()}
                      >
                        <RefreshCw size={12} />
                        <span>重置令牌</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        disabled={updatingRss}
                        onClick={() => void handleDisableRssToken()}
                      >
                        停用订阅源
                      </button>
                    </div>
                  </div>
                )}
              </section>

              <section className="settings-section">
                <div className="settings-section-title">
                  <span>数据备份、导入与导出</span>
                </div>
                <p className="field-help" style={{ marginTop: 0, marginBottom: 10 }}>
                  支持导出全部订阅与分组配置（JSON）以便备份迁移，以及将星标收藏导出为 Markdown 归档文件。
                </p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  <a
                    id="btn-export-subs"
                    href="/api/export/subscriptions"
                    download="weibo-reader-subscriptions.json"
                    className="btn btn-secondary btn-sm"
                  >
                    <FileDown size={13} />
                    <span>导出订阅与分组 (JSON)</span>
                  </a>

                  <button
                    id="btn-import-subs"
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={importing}
                    onClick={() => importInputRef.current?.click()}
                  >
                    {importing ? (
                      <Loader2 size={13} className="spin" />
                    ) : (
                      <Upload size={13} />
                    )}
                    <span>导入订阅 (JSON)</span>
                  </button>
                  <input
                    ref={importInputRef}
                    type="file"
                    accept="application/json,.json"
                    style={{ display: "none" }}
                    onChange={(e) => void handleImportFile(e)}
                  />

                  <a
                    id="btn-export-starred-md"
                    href="/api/export/starred?format=markdown"
                    download="weibo-reader-starred.md"
                    className="btn btn-secondary btn-sm"
                  >
                    <Download size={13} />
                    <span>导出星标收藏 (Markdown)</span>
                  </a>
                </div>
              </section>

              <section className="settings-section">
                <div className="settings-section-title">
                  <span>应用安装（PWA）</span>
                  {isStandalone && (
                    <span className="status-pill status-pill-ok">已安装运行中</span>
                  )}
                </div>
                {isStandalone ? (
                  <p className="field-help" style={{ marginTop: 0 }}>
                    当前正以独立应用模式运行，支持全屏阅读与桌面/主屏幕快捷启动。
                  </p>
                ) : canInstallPwa ? (
                  <div>
                    <p className="field-help" style={{ marginTop: 0, marginBottom: 10 }}>
                      将「微阅」安装到设备主屏幕，享受全屏无地址栏的原生阅读体验。
                    </p>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => void onInstallPwa()}
                    >
                      <Download size={13} />
                      <span>安装到设备主屏幕</span>
                    </button>
                  </div>
                ) : (
                  <p className="field-help" style={{ marginTop: 0 }}>
                    iOS Safari 可点击底部「分享」→「添加到主屏幕」；桌面 Chrome / Edge 可点击地址栏右侧的安装图标。
                  </p>
                )}
              </section>

              {!settings.usesEnvPassword && (
                <section className="settings-section">
                  <div className="settings-section-title">
                    <span>修改访问口令</span>
                  </div>
                  <form onSubmit={handleUpdatePassword}>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                        gap: 10,
                        marginBottom: 10,
                      }}
                    >
                      <input
                        type="password"
                        className="input"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        placeholder="当前口令"
                        autoComplete="current-password"
                      />
                      <input
                        type="password"
                        className="input"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="新口令（至少 6 位）"
                        autoComplete="new-password"
                      />
                    </div>
                    <button
                      type="submit"
                      className="btn btn-secondary btn-sm"
                      disabled={savingPwd || !currentPassword || !newPassword}
                    >
                      更新口令
                    </button>
                  </form>
                </section>
              )}
            </>
          )}
        </div>

        <div className="modal-footer" style={{ justifyContent: "space-between" }}>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            onClick={handleLogout}
          >
            <LogOut size={14} />
            <span>退出登录</span>
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            完成
          </button>
        </div>
      </div>
    </div>
  );
}
