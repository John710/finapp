"use client";

import type { ReactNode } from "react";
import { SharedConfirmProvider } from "@/components/ui/confirm-dialog";
/** Translated adapter for the shared suite confirmation queue. */
import { useT } from "@/i18n/client";

export { type ConfirmOptions, useConfirm } from "@/components/ui/confirm-dialog";
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const t = useT();
  return (
    <SharedConfirmProvider
      labels={{
        confirm: t("common.confirm"),
        cancel: t("common.cancel"),
        close: t("common.close"),
      }}
    >
      {children}
    </SharedConfirmProvider>
  );
}
