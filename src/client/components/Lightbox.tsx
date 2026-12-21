import { useEffect, useRef, type TouchEvent } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, X } from "lucide-react";
import type { MediaItem } from "../../shared/types";
import { proxyMediaUrl } from "../api";

interface LightboxProps {
  items: MediaItem[];
  index: number;
  onChangeIndex: (next: number) => void;
  onClose: () => void;
}

export function Lightbox({ items, index, onChangeIndex, onClose }: LightboxProps) {
  const current = items[index];
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowLeft" && index > 0) {
        onChangeIndex(index - 1);
      } else if (e.key === "ArrowRight" && index < items.length - 1) {
        onChangeIndex(index + 1);
      }
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [index, items.length, onChangeIndex, onClose]);

  if (!current) return null;

  const proxiedLarge = proxyMediaUrl(current.largeUrl);

  function handleTouchStart(e: TouchEvent) {
    if (e.touches.length !== 1) return;
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
    };
  }

  function handleTouchEnd(e: TouchEvent) {
    if (!touchStartRef.current || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
    touchStartRef.current = null;

    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      if (dx < 0 && index < items.length - 1) {
        onChangeIndex(index + 1);
      } else if (dx > 0 && index > 0) {
        onChangeIndex(index - 1);
      }
    }
  }

  return (
    <div
      className="lightbox"
      role="dialog"
      aria-modal="true"
      aria-label="图片预览"
      onClick={onClose}
    >
      <div className="lightbox-toolbar" onClick={(e) => e.stopPropagation()}>
        <span className="tabular-nums" style={{ fontSize: 13 }}>
          {index + 1} / {items.length}
        </span>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <a
            href={proxiedLarge}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm"
            style={{ color: "#EBE9E4", background: "rgba(255,255,255,0.14)" }}
          >
            <ExternalLink size={13} />
            <span>原图</span>
          </a>
          <button
            type="button"
            className="icon-btn"
            style={{ color: "#EBE9E4" }}
            onClick={onClose}
            aria-label="关闭预览"
          >
            <X size={20} />
          </button>
        </div>
      </div>

      <div
        className="lightbox-stage"
        onClick={onClose}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {items.length > 1 && (
          <button
            type="button"
            className="lightbox-nav lightbox-nav-prev"
            disabled={index === 0}
            onClick={(e) => {
              e.stopPropagation();
              onChangeIndex(index - 1);
            }}
            aria-label="上一张"
          >
            <ChevronLeft size={22} />
          </button>
        )}

        <img
          src={proxiedLarge}
          alt=""
          className="lightbox-img"
          onClick={(e) => e.stopPropagation()}
        />

        {items.length > 1 && (
          <button
            type="button"
            className="lightbox-nav lightbox-nav-next"
            disabled={index === items.length - 1}
            onClick={(e) => {
              e.stopPropagation();
              onChangeIndex(index + 1);
            }}
            aria-label="下一张"
          >
            <ChevronRight size={22} />
          </button>
        )}
      </div>
    </div>
  );
}
