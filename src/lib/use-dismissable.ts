"use client";

/**
 * FinApp web — unified logic for dropdown elements (menus, popovers):
 * opening and closing, closing on an outside click, on Escape and on navigation.
 */

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

export function useDismissable<T extends HTMLElement = HTMLDivElement>(onEscape?: () => void) {
  const [open, setOpen] = useState(false);
  const ref = useRef<T>(null);
  const pathname = usePathname();
  const escapeRef = useRef(onEscape);
  escapeRef.current = onEscape;

  const toggle = useCallback(() => setOpen((value) => !value), []);
  const close = useCallback(() => setOpen(false), []);

  // Navigating to another page closes the dropdown.
  // biome-ignore lint/correctness/useExhaustiveDependencies: we close exactly on a path change
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        escapeRef.current?.();
      }
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return { open, setOpen, toggle, close, ref };
}
