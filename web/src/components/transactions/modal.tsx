"use client";

/**
 * FinApp web — the window a screen opens over itself.
 *
 * The backdrop and the Escape key close it, the panel scrolls when its content does not fit, and
 * the title doubles as the dialog's accessible name. Used by the transactions screen for its form.
 */

import { type ReactNode, useEffect } from "react";

export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the backdrop closes the window
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:items-center"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="my-auto flex w-full max-w-lg flex-col gap-4 rounded-box border border-base-300 bg-base-100 p-4 shadow-lg"
      >
        <h2 className="font-semibold font-serif text-lg">{title}</h2>
        {children}
      </div>
    </div>
  );
}
