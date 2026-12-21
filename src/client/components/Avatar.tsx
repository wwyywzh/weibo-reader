import { useState } from "react";
import { proxyMediaUrl } from "../api";

interface AvatarProps {
  src: string | null | undefined;
  name: string;
  size?: "xs" | "sm" | "md";
}

export function Avatar({ src, name, size = "sm" }: AvatarProps) {
  const [failed, setFailed] = useState(false);
  const initial = (name.trim().charAt(0) || "微").toUpperCase();
  const sizeClass = `avatar avatar-${size}`;

  if (!src || failed) {
    return (
      <span className={sizeClass} aria-hidden="true">
        {initial}
      </span>
    );
  }

  return (
    <img
      src={proxyMediaUrl(src)}
      alt={name}
      className={sizeClass}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}
