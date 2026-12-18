"use client";

import { DialogShell, type DialogShellProps } from "@/components/ui/dialog-shell";
/** Translated adapter for the shared suite modal. */
import { useT } from "@/i18n/client";
export function Modal(props: Omit<DialogShellProps, "closeLabel" | "layer" | "role">) {
  const t = useT();
  return <DialogShell {...props} closeLabel={t("common.close")} />;
}
