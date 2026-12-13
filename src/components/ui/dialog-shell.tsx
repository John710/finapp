"use client";

/** Shared suite modal geometry; applications supply translated labels, never their own behavior. */
import { X } from "lucide-react";
import { createContext, type ReactNode, useContext, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { useBodyScrollLock, useEscapeLayer, useFocusTrap } from "@/lib/focus-trap";
import { UI_LAYERS } from "@/lib/ui-layers";
export interface DialogShellProps {
  open?: boolean;
  title: string;
  closeLabel: string;
  size?: "md" | "lg";
  onClose: () => void;
  children: ReactNode;
  layer?: number;
  role?: "dialog" | "alertdialog";
}
const DialogLayerContext = createContext(0);
export function DialogShell({
  open = true,
  title,
  closeLabel,
  size = "md",
  onClose,
  children,
  layer,
  role = "dialog",
}: DialogShellProps) {
  const parentLayer = useContext(DialogLayerContext);
  const effectiveLayer = Math.max(layer ?? UI_LAYERS.dialog, parentLayer + 1);
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  useEscapeLayer(open, onClose, effectiveLayer);
  useFocusTrap(box, open, effectiveLayer);
  useBodyScrollLock(open);
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <DialogLayerContext.Provider value={effectiveLayer}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: clicking the backdrop dismisses this modal */}
      <div
        className="widget-no-drag fixed inset-0 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:items-center"
        style={{ zIndex: effectiveLayer }}
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role is restricted to dialog or alertdialog */}
        <div
          ref={box}
          role={role}
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
          className={`rounded-box border-base-300 bg-base-100 my-auto flex w-full flex-col gap-4 border p-5 shadow-lg ${size === "lg" ? "max-w-lg" : "max-w-md"}`}
        >
          <div className="flex items-center justify-between gap-3">
            <h2 id={titleId} className="font-serif text-lg font-semibold">
              {title}
            </h2>
            <button
              type="button"
              className="btn btn-circle btn-ghost btn-sm"
              onClick={onClose}
              aria-label={closeLabel}
            >
              <X className="size-4" />
            </button>
          </div>
          {children}
        </div>
      </div>
    </DialogLayerContext.Provider>,
    document.body,
  );
}
