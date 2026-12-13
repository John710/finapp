"use client";

/** Shared suite modal geometry; applications supply translated labels, never their own behavior. */
import { X } from "lucide-react";
import { type ReactNode, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { useBodyScrollLock, useEscapeLayer, useFocusTrap } from "@/lib/focus-trap";
import { OverlayLayerContext, UI_LAYERS, useOverlayLayer } from "@/lib/ui-layers";
export interface DialogShellProps {
  open?: boolean;
  title: string;
  closeLabel: string;
  descriptionId?: string;
  size?: "md" | "lg";
  onClose: () => void;
  children: ReactNode;
  layer?: number;
  role?: "dialog" | "alertdialog";
}
export function DialogShell({
  open = true,
  title,
  closeLabel,
  descriptionId,
  size = "md",
  onClose,
  children,
  layer,
  role = "dialog",
}: DialogShellProps) {
  const scope = useOverlayLayer(open, layer ?? UI_LAYERS.dialog);
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  useEscapeLayer(open, onClose, scope.level, scope);
  useFocusTrap(box, open, scope.level, scope);
  useBodyScrollLock(open);
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <OverlayLayerContext.Provider value={scope}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: clicking the backdrop dismisses this modal */}
      <div
        className="widget-no-drag fixed inset-0 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:items-center"
        style={{ zIndex: scope.level }}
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
          aria-describedby={descriptionId}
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
    </OverlayLayerContext.Provider>,
    document.body,
  );
}
