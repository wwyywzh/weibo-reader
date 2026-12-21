import { useEffect, useState, type FormEvent } from "react";
import { Download, Loader2, LogOut, RefreshCw, X } from "lucide-react";
import { api } from "../api";
import type { SettingsDto } from "../../shared/types";
import { formatFullDateTime } from "../utils/format";

interface SettingsModalProps {
  canInstallPwa: boolean;
  isStandalone: boolean;
  onInstallPwa: () => Promise<void> | void;
  onClose: () => void;
  onLoggedOut: () => void;
  onNotify: (message: string, isError?: boolean) => void;
}

export function SettingsModal({
  canInstallPwa,
  isStandalone,
  onInstallPwa,
  onClose,
  onLoggedOut,
  onNotify,
}: SettingsModalProps) {
  const [settings, setSettings] = useState<SettingsDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [cookieInput, setCookieInput] = useState("");
  const [savingCookie, setSavingCookie] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [savingPwd, setSavingPwd] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getSettings()
      .then((data) => {
        if (active) setSettings(data);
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

  async function handleSaveCookie(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setSavingCookie(true);
    try {
      const res = await api.updateSettings({ weiboCookie: cookieInput.trim() });
      setSettings(res.settings);
      setCookieInput("");
      setSuccessMsg("微博 Cookie 设置已保存");
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSavingCookie(false);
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
      setSuccessMsg("已清除访客态缓存，下次抓取时将重新获取");
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作失败");
    } finally {
      setSavingCookie(false);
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
          <h2 id="settings-title">设置与同步日志</h2>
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
                  默认使用自动生成的微博访客凭证（无需登录）。若部分博主仅登录后可见或云端 IP 遇到风控，可在此填入个人浏览器抓取的 Cookie（至少包含 <code>SUB=...</code>）。
                </p>

                {settings.hasCustomCookie && settings.customCookiePreview && (
                  <p className="field-help" style={{ marginTop: 0, marginBottom: 10 }}>
                    当前已配置：<code>{settings.customCookiePreview}</code>
                  </p>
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
                  <span>定时刷新状态</span>
                  <span className="status-pill status-pill-ok">
                    {settings.cronSchedule}
                  </span>
                </div>
                <p className="field-help" style={{ marginTop: 0, marginBottom: 12 }}>
                  已通过 Cloudflare Cron Triggers 配置为每 15 分钟自动检查最早更新的一批订阅并写入 D1。
                </p>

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
