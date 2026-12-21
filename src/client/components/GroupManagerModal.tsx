import { useState, type FormEvent } from "react";
import { Check, FolderPlus, Loader2, Pencil, Trash2, X } from "lucide-react";
import type { GroupDto, SubscriptionDto } from "../../shared/types";
import { api } from "../api";
import { Avatar } from "./Avatar";

interface GroupManagerModalProps {
  groups: GroupDto[];
  subscriptions: SubscriptionDto[];
  onClose: () => void;
  onChanged: () => Promise<void> | void;
  onGroupDeleted: (deletedId: number) => void;
  onNotify: (message: string, isError?: boolean) => void;
}

export function GroupManagerModal({
  groups,
  subscriptions,
  onClose,
  onChanged,
  onGroupDeleted,
  onNotify,
}: GroupManagerModalProps) {
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState("");
  const [savingId, setSavingId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [updatingUid, setUpdatingUid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setError("请输入分组名称");
      return;
    }
    setError(null);
    setCreating(true);
    try {
      await api.createGroup(trimmed);
      setNewName("");
      await onChanged();
      onNotify(`已新建分组「${trimmed}」`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "新建分组失败");
    } finally {
      setCreating(false);
    }
  }

  async function handleRename(group: GroupDto) {
    const trimmed = editingName.trim();
    if (!trimmed) {
      setError("分组名称不能为空");
      return;
    }
    if (trimmed === group.name) {
      setEditingId(null);
      return;
    }
    setError(null);
    setSavingId(group.id);
    try {
      await api.updateGroup(group.id, { name: trimmed });
      setEditingId(null);
      await onChanged();
      onNotify(`分组已重命名为「${trimmed}」`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "重命名失败");
    } finally {
      setSavingId(null);
    }
  }

  async function handleDelete(group: GroupDto) {
    const confirmed = window.confirm(
      `确定删除分组「${group.name}」吗？该分组下的博主将自动移至「未分组」，不会被取消订阅。`
    );
    if (!confirmed) return;

    setError(null);
    setDeletingId(group.id);
    try {
      await api.deleteGroup(group.id);
      onGroupDeleted(group.id);
      await onChanged();
      onNotify(`已删除分组「${group.name}」`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除分组失败");
    } finally {
      setDeletingId(null);
    }
  }

  async function handleAssign(sub: SubscriptionDto, rawValue: string) {
    const nextGroupId = rawValue === "" ? null : Number(rawValue);
    if (nextGroupId === sub.groupId) return;
    setError(null);
    setUpdatingUid(sub.weiboUid);
    try {
      await api.updateSubscriptionGroup(sub.weiboUid, nextGroupId);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "调整分组失败");
    } finally {
      setUpdatingUid(null);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="group-manager-title"
      onClick={onClose}
    >
      <div
        className="modal-card modal-card-wide"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="group-manager-title">分组管理</h2>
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

          <section className="settings-section">
            <form className="group-create-form" onSubmit={handleCreate}>
              <input
                id="group-new-name-input"
                type="text"
                className="input"
                value={newName}
                maxLength={30}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="输入新分组名称（例如：新闻、科技、生活）"
                disabled={creating}
              />
              <button
                id="btn-create-group"
                type="submit"
                className="btn btn-primary"
                disabled={creating || !newName.trim()}
              >
                {creating ? (
                  <Loader2 size={14} className="spin" />
                ) : (
                  <FolderPlus size={14} />
                )}
                <span>新建</span>
              </button>
            </form>
          </section>

          <section className="settings-section">
            <div className="settings-section-title">
              <span>已有分组 ({groups.length})</span>
            </div>

            {groups.length === 0 ? (
              <p className="field-help" style={{ marginTop: 0 }}>
                还没有创建分组。创建后可以把订阅博主归类到不同文件夹，按分组集中阅读或一键已读。
              </p>
            ) : (
              <div className="group-manager-list">
                {groups.map((group) => {
                  const isEditing = editingId === group.id;
                  const count = subscriptions.filter(
                    (s) => s.groupId === group.id
                  ).length;

                  return (
                    <div key={group.id} className="group-manager-row">
                      {isEditing ? (
                        <form
                          className="group-edit-form"
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleRename(group);
                          }}
                        >
                          <input
                            type="text"
                            className="input"
                            value={editingName}
                            maxLength={30}
                            autoFocus
                            onChange={(e) => setEditingName(e.target.value)}
                            disabled={savingId === group.id}
                          />
                          <button
                            type="submit"
                            className="icon-btn"
                            title="保存"
                            disabled={savingId === group.id || !editingName.trim()}
                          >
                            {savingId === group.id ? (
                              <Loader2 size={14} className="spin" />
                            ) : (
                              <Check size={15} />
                            )}
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            title="取消"
                            onClick={() => setEditingId(null)}
                          >
                            <X size={15} />
                          </button>
                        </form>
                      ) : (
                        <>
                          <div className="group-manager-info">
                            <span className="group-manager-name">{group.name}</span>
                            <span className="group-manager-count tabular-nums">
                              {count} 位博主
                            </span>
                          </div>
                          <div className="group-manager-actions">
                            <button
                              type="button"
                              className="icon-btn"
                              title="重命名分组"
                              onClick={() => {
                                setEditingId(group.id);
                                setEditingName(group.name);
                                setError(null);
                              }}
                            >
                              <Pencil size={14} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              title="删除分组"
                              disabled={deletingId === group.id}
                              onClick={() => void handleDelete(group)}
                            >
                              {deletingId === group.id ? (
                                <Loader2 size={14} className="spin" />
                              ) : (
                                <Trash2 size={14} />
                              )}
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {subscriptions.length > 0 && (
            <section className="settings-section">
              <div className="settings-section-title">
                <span>博主归类 ({subscriptions.length})</span>
              </div>
              <div className="group-assign-list">
                {subscriptions.map((sub) => (
                  <div key={sub.weiboUid} className="group-assign-row">
                    <div className="group-assign-author">
                      <Avatar src={sub.avatarUrl} name={sub.screenName} size="xs" />
                      <span className="group-assign-name">{sub.screenName}</span>
                    </div>
                    <select
                      className="select group-assign-select"
                      aria-label={`${sub.screenName} 的分组`}
                      value={sub.groupId ?? ""}
                      disabled={updatingUid === sub.weiboUid}
                      onChange={(e) => void handleAssign(sub, e.target.value)}
                    >
                      <option value="">未分组</option>
                      {groups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            完成
          </button>
        </div>
      </div>
    </div>
  );
}
