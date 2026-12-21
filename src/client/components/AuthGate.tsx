import { useState, type FormEvent } from "react";
import { Lock, Rss, Loader2 } from "lucide-react";
import { api } from "../api";

interface AuthGateProps {
  mode: "setup" | "login";
  onAuthenticated: () => void;
}

export function AuthGate({ mode, onAuthenticated }: AuthGateProps) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isSetup = mode === "setup";

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (isSetup) {
      if (password.length < 6) {
        setError("访问口令长度至少为 6 位");
        return;
      }
      if (password !== confirmPassword) {
        setError("两次输入的口令不一致");
        return;
      }
    } else if (!password) {
      setError("请输入访问口令");
      return;
    }

    setSubmitting(true);
    try {
      if (isSetup) {
        await api.setupPassword(password);
      } else {
        await api.login(password);
      }
      onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作失败，请重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-screen">
      <div className="auth-card">
        <div className="auth-brand">
          <span className="brand-icon" aria-hidden="true">
            <Rss size={15} strokeWidth={2.2} />
          </span>
          <h1>微阅</h1>
        </div>
        <p className="auth-desc">
          {isSetup
            ? "首次访问，请设置一个个人访问口令。设置后所有设备浏览器均可使用该口令同步同一份订阅与阅读进度。"
            : "请输入你的访问口令以解锁个人微博 RSS 阅读器。"}
        </p>

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label className="field-label" htmlFor="auth-password">
              {isSetup ? "设置访问口令" : "访问口令"}
            </label>
            <input
              id="auth-password"
              type="password"
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={isSetup ? "至少 6 位字符" : "输入口令"}
              autoFocus
              autoComplete={isSetup ? "new-password" : "current-password"}
            />
          </div>

          {isSetup && (
            <div className="field">
              <label className="field-label" htmlFor="auth-confirm">
                确认访问口令
              </label>
              <input
                id="auth-confirm"
                type="password"
                className="input"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="再次输入口令"
                autoComplete="new-password"
              />
            </div>
          )}

          <button
            id="auth-submit-btn"
            type="submit"
            className="btn btn-primary"
            style={{ width: "100%", marginTop: 6 }}
            disabled={submitting}
          >
            {submitting ? (
              <Loader2 size={15} className="spin" />
            ) : (
              <Lock size={14} />
            )}
            <span>{isSetup ? "设置并进入阅读器" : "解锁阅读器"}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
