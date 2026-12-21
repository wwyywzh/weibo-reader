import { Check, Folder, RefreshCw, Trash2, X } from "lucide-react";
import type { GroupDto, SubscriptionDto } from "../../shared/types";
import { Avatar } from "./Avatar";

interface SubscriptionActionModalProps {
  subscription: SubscriptionDto;
  groups: GroupDto[];
  refreshing: boolean;
  onAssignGroup: (uid: string, groupId: number | null) => Promise<void> | void;
  onRefresh: (uid: string) => void;
  onDelete: (sub: SubscriptionDto) => void;
  onOpenGroupManager: () => void;
  onClose: () => void;
}

export function SubscriptionActionModal({
  subscription,
  groups,
  refreshing,
  onAssignGroup,
  onRefresh,
  onDelete,
  onOpenGroupManager,
  onClose,
}: SubscriptionActionModalProps) {
  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sub-action-title"
      onClick={onClose}
    >
      <div className="modal-card modal-card-compact" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            <Avatar src={subscription.avatarUrl} name={subscription.screenName} size="sm" />
            <h2
              id="sub-action-title"
              style={{
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {subscription.screenName}
            </h2>
          </div>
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
          <div className="settings-section">
            <div className="settings-section-title">
              <span>移动到分组</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  onClose();
                  onOpenGroupManager();
                }}
              >
                管理分组
              </button>
            </div>

            <div className="action-sheet-list">
              <button
                type="button"
                className={`action-sheet-item ${subscription.groupId === null ? "active" : ""}`}
                onClick={() => {
                  void onAssignGroup(subscription.weiboUid, null);
                  onClose();
                }}
              >
                <Folder size={15} />
                <span className="action-sheet-label">未分组</span>
                {subscription.groupId === null && <Check size={15} className="action-sheet-check" />}
              </button>

              {groups.map((group) => {
                const isSelected = subscription.groupId === group.id;
                return (
                  <button
                    key={group.id}
                    type="button"
                    className={`action-sheet-item ${isSelected ? "active" : ""}`}
                    onClick={() => {
                      void onAssignGroup(subscription.weiboUid, group.id);
                      onClose();
                    }}
                  >
                    <Folder size={15} />
                    <span className="action-sheet-label">{group.name}</span>
                    {isSelected && <Check size={15} className="action-sheet-check" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="action-sheet-list">
            <button
              type="button"
              className="action-sheet-item"
              disabled={refreshing}
              onClick={() => {
                onClose();
                onRefresh(subscription.weiboUid);
              }}
            >
              <RefreshCw size={15} className={refreshing ? "spin" : undefined} />
              <span className="action-sheet-label">立即刷新该博主</span>
            </button>
            <button
              type="button"
              className="action-sheet-item action-sheet-danger"
              onClick={() => {
                onClose();
                onDelete(subscription);
              }}
            >
              <Trash2 size={15} />
              <span className="action-sheet-label">取消订阅</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
