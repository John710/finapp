"use client";

/**
 * FinApp web — confirmation windows.
 *
 * A promise-returning `confirm()` instead of `window.confirm`: the window is drawn by the app (so it
 * follows the theme and the language) and the caller simply awaits a boolean.
 */

import { createContext, type ReactNode, useCallback, useContext, useState } from "react";
import { useT } from "@/lib/i18n";

export interface ConfirmOptions {
  title?: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn>(async () => false);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const [request, setRequest] = useState<{
    options: ConfirmOptions;
    resolve: (value: boolean) => void;
  } | null>(null);

  const confirm = useCallback<ConfirmFn>(
    (options) => new Promise<boolean>((resolve) => setRequest({ options, resolve })),
    [],
  );

  function answer(value: boolean) {
    request?.resolve(value);
    setRequest(null);
  }

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {request && (
        // biome-ignore lint/a11y/noStaticElementInteractions: the backdrop closes the window
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) answer(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="flex w-full max-w-sm flex-col gap-3 rounded-box border border-base-300 bg-base-100 p-4 shadow-lg"
          >
            <h2 className="font-semibold font-serif text-lg">
              {request.options.title ?? t("common.confirm")}
            </h2>
            <p className="text-base-content/70 text-sm">{request.options.description}</p>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-ghost" onClick={() => answer(false)}>
                {request.options.cancelLabel ?? t("common.cancel")}
              </button>
              <button
                type="button"
                className={`btn ${request.options.danger ? "btn-error" : "btn-primary"}`}
                onClick={() => answer(true)}
              >
                {request.options.confirmLabel ?? t("common.delete")}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  return useContext(ConfirmContext);
}
