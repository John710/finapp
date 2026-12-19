"use client";

/**
 * FinApp web — the colour swatches of the account, category and tag forms.
 *
 * The palette is the one the Vue app shipped; the API stores the chosen colour as a plain string, so
 * anything the picker returns goes straight into the body.
 */

import { cn } from "@/lib/utils";

export const PRESET_COLORS = [
  "#10b981",
  "#14b8a6",
  "#0ea5e9",
  "#3b82f6",
  "#6366f1",
  "#7c6fde",
  "#8b5cf6",
  "#ec4899",
  "#f43f5e",
  "#f59e0b",
  "#84cc16",
  "#64748b",
];

export function ColorPicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | null;
  onChange: (color: string) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="text-base-content/60 text-sm">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {PRESET_COLORS.map((color) => (
          <button
            key={color}
            type="button"
            aria-label={color}
            aria-pressed={value === color}
            onClick={() => onChange(color)}
            style={{ backgroundColor: color }}
            className={cn(
              "size-8 rounded-full border border-base-300 transition-transform",
              value === color
                ? "scale-110 ring-2 ring-primary ring-offset-2 ring-offset-base-100"
                : "hover:scale-105",
            )}
          />
        ))}
      </div>
    </fieldset>
  );
}
