"use client";

/**
 * FinApp web — the icon grid shared by the account and category forms.
 *
 * The API keeps an icon as a plain string (the name of a preset), so the grid only ever writes the
 * names of the map it is given.
 */

import type { ComponentType } from "react";
import { cn } from "@/lib/utils";

export type IconMap = Record<string, ComponentType<{ className?: string }>>;

export function IconPicker({
  label,
  names,
  icons,
  value,
  onChange,
}: {
  label: string;
  names: string[];
  icons: IconMap;
  value: string | null;
  onChange: (name: string) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="text-base-content/60 text-sm">{label}</legend>
      <div className="grid grid-cols-7 gap-1.5">
        {names.map((name) => {
          const Icon = icons[name];
          if (!Icon) return null;
          return (
            <button
              key={name}
              type="button"
              aria-label={name}
              aria-pressed={value === name}
              onClick={() => onChange(name)}
              className={cn(
                "flex aspect-square items-center justify-center rounded-field border transition-colors",
                value === name
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-base-300 text-base-content/60 hover:bg-base-200",
              )}
            >
              <Icon className="size-4" />
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
