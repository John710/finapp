"use client";

import { useEffect } from "react";

/** Hash targets in gated settings mount after the session check. */
export function SettingsAnchorFocus({ titleId }: { titleId?: string }) {
  useEffect(() => {
    function reveal() {
      const id = window.location.hash.slice(1);
      const target = id && document.getElementById(id);
      if (target instanceof HTMLElement) {
        target.scrollIntoView({ block: "start" });
        target.focus({ preventScroll: true });
      } else if (titleId && !id) {
        window.scrollTo({ top: 0, behavior: "instant" });
        document.getElementById(titleId)?.focus({ preventScroll: true });
      }
    }
    const frame = requestAnimationFrame(reveal);
    window.addEventListener("hashchange", reveal);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", reveal);
    };
  }, [titleId]);
  return null;
}
