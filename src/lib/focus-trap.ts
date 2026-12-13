"use client";

/** Shared suite keyboard layers, focus restoration and reference-counted body locks. */
import { type RefObject, useContext, useEffect, useRef } from "react";
import { OverlayLayerContext, type OverlayScope } from "@/lib/ui-layers";

type EscapeLayer = { token: symbol; level: number; scopeOrder: number };
const escapeLayers: EscapeLayer[] = [];
type Trap = { root: HTMLElement; previous: HTMLElement | null; level: number; scopeOrder: number };
const traps: Trap[] = [];
function top<T extends { level: number; scopeOrder: number }>(layers: T[]): T | undefined {
  return layers.reduce<T | undefined>(
    (current, next) =>
      !current ||
      next.level > current.level ||
      (next.level === current.level && next.scopeOrder >= current.scopeOrder)
        ? next
        : current,
    undefined,
  );
}
const scrollLocks = new WeakMap<Document, { count: number; previous: string }>();

export function useEscapeLayer(
  open: boolean,
  onEscape: () => void,
  level?: number,
  scope?: OverlayScope,
): void {
  const inherited = useContext(OverlayLayerContext);
  const actualLevel = level ?? (scope ?? inherited).level;
  const scopeOrder = (scope ?? inherited).order;
  const latest = useRef(onEscape);
  useEffect(() => {
    latest.current = onEscape;
  }, [onEscape]);
  useEffect(() => {
    if (!open) return;
    const layer = { token: Symbol("escape-layer"), level: actualLevel, scopeOrder };
    escapeLayers.push(layer);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || top(escapeLayers) !== layer) return;
      event.preventDefault();
      latest.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      const index = escapeLayers.indexOf(layer);
      if (index >= 0) escapeLayers.splice(index, 1);
    };
  }, [open, actualLevel, scopeOrder]);
}

export function useBodyScrollLock(open: boolean): void {
  useEffect(() => {
    if (!open) return;
    const doc = document;
    const lock = scrollLocks.get(doc) ?? { count: 0, previous: doc.body.style.overflow };
    lock.count++;
    scrollLocks.set(doc, lock);
    doc.body.style.overflow = "hidden";
    return () => {
      lock.count--;
      if (lock.count === 0) {
        doc.body.style.overflow = lock.previous;
        scrollLocks.delete(doc);
      }
    };
  }, [open]);
}

const FOCUSABLE = "button,a[href],input,select,textarea,[tabindex],[contenteditable=true]";
function focusableIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((element) => {
    if (
      element.tabIndex < 0 ||
      element.matches(":disabled,input[type=hidden]") ||
      element.closest("[hidden],[inert],[aria-hidden=true]")
    )
      return false;
    for (let parent: HTMLElement | null = element; parent; parent = parent.parentElement) {
      const style = window.getComputedStyle(parent);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        style.visibility === "collapse"
      )
        return false;
    }
    return true;
  });
}
function focusFirst(root: HTMLElement): void {
  (focusableIn(root)[0] ?? root).focus();
}

export function useFocusTrap(
  ref: RefObject<HTMLElement | null>,
  open: boolean,
  level?: number,
  scope?: OverlayScope,
): void {
  const inherited = useContext(OverlayLayerContext);
  const actualLevel = level ?? (scope ?? inherited).level;
  const scopeOrder = (scope ?? inherited).order;
  const wasOpen = useRef(false);
  const openingFocus = useRef<HTMLElement | null>(null);
  if (open && !wasOpen.current)
    openingFocus.current =
      typeof document !== "undefined" && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
  wasOpen.current = open;
  useEffect(() => {
    const root = ref.current;
    if (!open || !root) return;
    const trap: Trap = { root, previous: openingFocus.current, level: actualLevel, scopeOrder };
    const hadTabIndex = root.hasAttribute("tabindex");
    if (!hadTabIndex) root.tabIndex = -1;
    traps.push(trap);
    const isTop = () => top(traps) === trap;
    if (isTop()) focusFirst(root);
    const onFocus = (event: FocusEvent) => {
      if (isTop() && !root.contains(event.target as Node)) focusFirst(root);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || !isTop() || event.defaultPrevented) return;
      const controls = focusableIn(root);
      const first = controls[0];
      const last = controls.at(-1);
      const active = document.activeElement;
      if (!first || !last) {
        event.preventDefault();
        root.focus();
      } else if (event.shiftKey && (active === first || !root.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !root.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocus);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("focusin", onFocus);
      const wasTop = isTop();
      const index = traps.indexOf(trap);
      if (index >= 0) traps.splice(index, 1);
      // A child surviving an out-of-order close must restore to the parent's opener.
      for (const remaining of traps) {
        if (remaining.previous && root.contains(remaining.previous))
          remaining.previous = trap.previous;
      }
      if (!hadTabIndex) root.removeAttribute("tabindex");
      if (!wasTop) return;
      const current = top(traps);
      if (trap.previous?.isConnected && (!current || current.root.contains(trap.previous)))
        trap.previous.focus();
      else if (current) focusFirst(current.root);
    };
  }, [ref, open, actualLevel, scopeOrder]);
}
