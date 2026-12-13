"use client";

/** Shared suite portal tooltip: one layer above modal, confirmation and palette content. */
import {
  Children,
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useContext,
  useEffect,
  useId,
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
  const [position, setPosition] = useState({ x: 0, y: 0, bottom: true });
  // biome-ignore lint/correctness/useExhaustiveDependencies: translated label changes tooltip dimensions
  useEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = trigger.current?.getBoundingClientRect();
      if (!rect) return;
      const width = tip.current?.getBoundingClientRect().width ?? 0;
      const height = tip.current?.getBoundingClientRect().height ?? 32;
      const bottom = rect.top < height + 12;
      const half = width / 2;
      setPosition({
        x: Math.max(half + 8, Math.min(window.innerWidth - half - 8, rect.left + rect.width / 2)),
        y: bottom ? rect.bottom + 6 : rect.top - 6,
        bottom,
      });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, label]);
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
              left: position.x,
              top: position.y,
              zIndex: Math.max(UI_LAYERS.tooltip, scope.level + 1),
            }}
            className={`rounded-box border-base-300 bg-base-100 pointer-events-none fixed max-w-[calc(100vw-1rem)] -translate-x-1/2 border px-2 py-1 text-xs whitespace-normal shadow-lg ${position.bottom ? "" : "-translate-y-full"}`}
          >
            {label}
          </span>,
          document.body,
        )}
    </span>
  );
}
