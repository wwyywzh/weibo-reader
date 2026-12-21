import { useState, type FormEvent } from "react";
import { Loader2, Plus, X } from "lucide-react";
import { api } from "../api";
import type { GroupDto, SubscriptionDto } from "../../shared/types";

interface AddSubscriptionModalProps {
  groups: GroupDto[];
  defaultGroupId?: number | null;
  onClose: () => void;
  onAdded: (result: {
    subscription: SubscriptionDto;
    newPostsCount: number;
    alreadySubscribed: boolean;
  }) => void;
}

export function AddSubscriptionModal({
  groups,
  defaultGroupId,
  onClose,
  onAdded,
}: AddSubscriptionModalProps) {
  const [input, setInput] = useState("");
  const [selectedGroupId, setSelectedGroupId] = useState<string>(
    defaultGroupId ? String(defaultGroupId) : ""
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) {
      setError("请输入微博用户 UID 或主页链接");
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const groupIdValue = selectedGroupId === "" ? null : Number(selectedGroupId);
      const result = await api.addSubscription(
        trimmed,
        groups.length > 0 ? groupIdValue : undefined
      );
      onAdded(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "添加订阅失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-sub-title"
      onClick={onClose}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="add-sub-title">添加微博订阅</h2>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="关闭"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            {error && (
              <div className="alert alert-error" role="alert">
                {error}
              </div>
            )}

            <div className="field">
              <label className="field-label" htmlFor="weibo-uid-input">
                微博用户 UID 或主页链接
              </label>
              <input
                id="weibo-uid-input"
                type="text"
                className="input"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="例如：1195230310 或 https://weibo.com/u/1195230310"
                autoFocus
                disabled={submitting}
              />
              <p className="field-help">
                支持纯数字 UID、<code>weibo.com/u/...</code>、<code>m.weibo.cn/u/...</code>、个性域名或 <code>/n/昵称</code> 链接。添加后会立即抓取该博主的最新微博。
              </p>
            </div>

            {groups.length > 0 && (
              <div className="field">
                <label className="field-label" htmlFor="weibo-group-select">
                  所属分组（可选）
                </label>
                <select
                  id="weibo-group-select"
                  className="select"
                  value={selectedGroupId}
                  onChange={(e) => setSelectedGroupId(e.target.value)}
                  disabled={submitting}
                >
                  <option value="">未分组</option>
                  {groups.map((group) => (
                    <option key={group.id} value={group.id}>
                      {group.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="modal-footer">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onClose}
              disabled={submitting}
            >
              取消
            </button>
            <button
              id="btn-confirm-add-sub"
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
            >
              {submitting ? (
                <Loader2 size={14} className="spin" />
              ) : (
                <Plus size={14} />
              )}
              <span>{submitting ? "解析并抓取中…" : "添加订阅"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
