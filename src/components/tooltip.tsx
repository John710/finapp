"use client";

/** Shared suite portal tooltip: one layer above modal, confirmation and palette content. */
import {
  Children,
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { OverlayLayerContext, UI_LAYERS } from "@/lib/ui-layers";
export function Tooltip({
  label,
  children,
  className,
}: {
  label: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const trigger = useRef<HTMLSpanElement>(null);
  const scope = useContext(OverlayLayerContext);
  const tip = useRef<HTMLSpanElement>(null);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const anchor = trigger.current;
    const bubble = tip.current;
    if (!open || !anchor || !bubble) return;
    const place = () => {
      const rect = anchor.getBoundingClientRect();
      const { width, height } = bubble.getBoundingClientRect();
      const margin = 8;
      const gap = 6;
      const topRoom = rect.top - margin;
      const bottomRoom = window.innerHeight - rect.bottom - margin;
      const above = topRoom >= height + gap || topRoom > bottomRoom;
      const left = rect.left + (rect.width - width) / 2;
      const top = above ? rect.top - height - gap : rect.bottom + gap;
      setPosition({
        left: Math.max(margin, Math.min(window.innerWidth - width - margin, left)),
        top: Math.max(margin, Math.min(window.innerHeight - height - margin, top)),
      });
    };
    place();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    observer?.observe(anchor);
    observer?.observe(bubble);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: wrapper reacts to pointer and focus
    <span
      ref={trigger}
      className={className}
      aria-describedby={open ? id : undefined}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {Children.map(children, (child) => {
        if (!isValidElement(child)) return child;
        const element = child as ReactElement<{ "aria-describedby"?: string }>;
        return cloneElement(element, {
          "aria-describedby":
            [element.props["aria-describedby"], open ? id : null].filter(Boolean).join(" ") ||
            undefined,
        });
      })}
      {open &&
        createPortal(
          <span
            ref={tip}
            id={id}
            role="tooltip"
            style={{
              left: position?.left,
              top: position?.top,
              visibility: position ? undefined : "hidden",
              zIndex: Math.max(UI_LAYERS.tooltip, scope.level + 1),
            }}
            className="rounded-box border-base-300 bg-base-100 pointer-events-none fixed max-w-[calc(100vw-1rem)] border px-2 py-1 text-xs whitespace-normal shadow-lg"
          >
            {label}
          </span>,
          document.body,
        )}
    </span>
  );
}
