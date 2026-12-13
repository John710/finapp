"use client";

/** Shared suite confirmation queue. Every request settles, including provider teardown. */
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { DialogShell } from "@/components/ui/dialog-shell";
import { UI_LAYERS } from "@/lib/ui-layers";
export interface ConfirmOptions {
  title?: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}
type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;
type Request = { options: ConfirmOptions; resolve: (value: boolean) => void; id: number };
const ConfirmContext = createContext<ConfirmFn | null>(null);
export function useConfirm(): ConfirmFn {
  const value = useContext(ConfirmContext);
  if (!value) throw new Error("useConfirm must be called inside ConfirmProvider");
  return value;
}
export function SharedConfirmProvider({
  children,
  labels,
}: {
  children: ReactNode;
  labels: { confirm: string; cancel: string; close: string };
}) {
  const descriptionId = useId();
  const pending = useRef<Request[]>([]);
  const serial = useRef(0);
  const mounted = useRef(true);
  const [current, setCurrent] = useState<Request | null>(null);
  useLayoutEffect(() => {
    mounted.current = true;
    setCurrent(pending.current[0] ?? null);
    return () => {
      mounted.current = false;
      const requests = pending.current.splice(0);
      for (const request of requests) request.resolve(false);
    };
  }, []);
  const confirm = useCallback<ConfirmFn>((options) => {
    if (!mounted.current) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      const request = { options, resolve, id: ++serial.current };
      pending.current.push(request);
      if (pending.current.length === 1) setCurrent(request);
    });
  }, []);
  const answer = (value: boolean) => {
    const request = pending.current[0];
    // A repeated event from the previous button cannot answer the next request.
    if (!request || request.id !== current?.id) return;
    pending.current.shift();
    request.resolve(value);
    setCurrent(pending.current[0] ?? null);
  };
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {current && (
        <DialogShell
          key={current.id}
          title={current.options.title ?? labels.confirm}
          closeLabel={labels.close}
          descriptionId={descriptionId}
          onClose={() => answer(false)}
          layer={UI_LAYERS.confirm}
          role="alertdialog"
        >
          <p id={descriptionId} className="text-base-content/70 text-sm">
            {current.options.description}
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-ghost" onClick={() => answer(false)}>
              {current.options.cancelLabel ?? labels.cancel}
            </button>
            <button
              type="button"
              className={`btn ${current.options.danger ? "btn-error" : "btn-primary"}`}
              onClick={() => answer(true)}
            >
              {current.options.confirmLabel ?? labels.confirm}
            </button>
          </div>
        </DialogShell>
      )}
    </ConfirmContext.Provider>
  );
}
