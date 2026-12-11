"use client";

/**
 * FinApp web — tooltip (HUD) in the household style.
 *
 * Unlike the native `title` it appears instantly, does not flicker when the content updates, and
 * renders into a portal (so a container with overflow does not clip it).
 */

import { type ReactNode, useRef, useState } from "react";
import { createPortal } from "react-dom";

export function Tooltip({
  label,
  children,
  className,
}: {
  label: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number; place: "top" | "bottom" } | null>(null);

  function show() {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const place = rect.top > 48 ? "top" : "bottom";
    setPos({
      x: rect.left + rect.width / 2,
      y: place === "top" ? rect.top - 6 : rect.bottom + 6,
      place,
    });
  }

  function hide() {
    setPos(null);
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: trigger wrapper for our own tooltip
    <span
      ref={ref}
      className={className}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
    >
      {children}
      {pos &&
        createPortal(
          <span
            role="tooltip"
            style={{ left: pos.x, top: pos.y }}
            className={`pointer-events-none fixed z-[60] -translate-x-1/2 whitespace-nowrap rounded-box border border-base-300 bg-base-100 px-2 py-1 text-xs shadow-lg ${
              pos.place === "top" ? "-translate-y-full" : ""
            }`}
          >
            {label}
          </span>,
          document.body,
        )}
    </span>
  );
}
