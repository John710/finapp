"use client";

/**
 * FinApp web — a labelled form field.
 *
 * The same shape everywhere: the label above, the control below. The control is passed as children
 * (the label wraps it, so a click on the text focuses it), which keeps inputs and selects alike.
 */

import type { ReactNode } from "react";

export function FormField({ label, children }: { label: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is passed in as children
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="text-base-content/60">{label}</span>
      {children}
    </label>
  );
}
