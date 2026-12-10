"use client";

/**
 * FinApp web — toasts.
 *
 * A small stack in the corner, drawn by the app; `toast.success(...)`, `.error(...)`, `.warning(...)`
 * and `.info(...)` are available anywhere through `useToast()`.
 */

import { createContext, type ReactNode, useCallback, useContext, useState } from "react";

type ToastKind = "success" | "error" | "warning" | "info";

interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}

interface ToastApi {
  success: (message: string, ms?: number) => void;
  error: (message: string, ms?: number) => void;
  warning: (message: string, ms?: number) => void;
  info: (message: string, ms?: number) => void;
}

const ToastContext = createContext<ToastApi>({
  success: () => {},
  error: () => {},
  warning: () => {},
  info: () => {},
});

const KIND_CLASS: Record<ToastKind, string> = {
  success: "alert-success",
  error: "alert-error",
  warning: "alert-warning",
  info: "alert-info",
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const push = useCallback((kind: ToastKind, message: string, ms = 4000) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, kind, message }]);
    window.setTimeout(() => setToasts((prev) => prev.filter((toast) => toast.id !== id)), ms);
  }, []);

  const api: ToastApi = {
    success: (message, ms) => push("success", message, ms),
    error: (message, ms) => push("error", message, ms),
    warning: (message, ms) => push("warning", message, ms),
    info: (message, ms) => push("info", message, ms),
  };

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-4 z-[80] flex w-[min(22rem,90vw)] flex-col gap-2">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role="status"
            className={`alert pointer-events-auto shadow-lg ${KIND_CLASS[toast.kind]}`}
          >
            <span className="text-sm">{toast.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  return useContext(ToastContext);
}
