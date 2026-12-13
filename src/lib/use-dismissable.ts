"use client";

/** Shared suite dropdowns: navigation, outside click and Escape within the owning overlay scope. */
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useEscapeLayer } from "@/lib/focus-trap";
export function useDismissable<T extends HTMLElement = HTMLDivElement>(onEscape?: () => void) {
  const [open, setOpen] = useState(false);
  const ref = useRef<T>(null);
  const pathname = usePathname();
  const toggle = useCallback(() => setOpen((value) => !value), []);
  const close = useCallback(() => setOpen(false), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: navigation is the close trigger
  useEffect(() => {
    setOpen(false);
  }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [open]);
  useEscapeLayer(open, () => {
    setOpen(false);
    onEscape?.();
  });
  return { open, setOpen, toggle, close, ref };
}
