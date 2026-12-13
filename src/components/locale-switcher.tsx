"use client";

/** Shared suite language control, used unchanged in the profile and before sign-in. */
import { Check, ChevronDown, Languages } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Tooltip } from "@/components/tooltip";
import type { LocaleControl, ShellLabels } from "@/lib/shell-types";
import { useDismissable } from "@/lib/use-dismissable";

export function LocaleSwitcher({
  labels,
  locale,
  locales,
  onLocaleChange,
  onChanged,
  variant = "button",
}: LocaleControl & { labels: ShellLabels; onChanged?: () => void; variant?: "button" | "row" }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useDismissable(() => trigger.current?.focus());
  const id = useId();
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const [error, setError] = useState(false);
  async function select(code: string) {
    if (busy.current) return;
    if (code === locale) {
      menu.close();
      return;
    }
    busy.current = true;
    setPending(true);
    setError(false);
    try {
      await onLocaleChange(code);
      menu.close();
      onChanged?.();
    } catch {
      setError(true);
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  const control = (
    <button
      ref={trigger}
      type="button"
      className={
        variant === "row"
          ? "rounded-field hover:bg-base-200 flex w-full items-center gap-3 px-3 py-2 text-left text-sm transition-colors disabled:opacity-60"
          : "btn btn-ghost btn-sm gap-2"
      }
      aria-label={labels.language}
      aria-expanded={menu.open}
      aria-controls={menu.open ? id : undefined}
      disabled={pending}
      onClick={menu.toggle}
    >
      <Languages
        className={variant === "row" ? "text-base-content/60 size-4" : "size-4"}
        aria-hidden
      />
      {variant === "row" && <span className="flex-1">{labels.language}</span>}
      <span
        className={
          variant === "row"
            ? "text-base-content/60 text-xs uppercase"
            : "hidden text-xs font-medium tracking-wide uppercase sm:inline"
        }
      >
        {locale}
      </span>
      {pending ? (
        <span className="loading loading-spinner loading-xs" aria-hidden />
      ) : variant === "row" ? (
        <ChevronDown
          className={`text-base-content/60 size-4 transition-transform ${menu.open ? "rotate-180" : ""}`}
          aria-hidden
        />
      ) : null}
    </button>
  );
  return (
    <div ref={menu.ref} className={variant === "button" ? "relative" : undefined}>
      {variant === "button" ? <Tooltip label={labels.language}>{control}</Tooltip> : control}
      {menu.open && (
        <ul
          id={id}
          className={
            variant === "row"
              ? "flex max-h-64 flex-col overflow-y-auto pl-6"
              : "menu rounded-box bg-base-100 ring-base-300 absolute right-0 z-30 mt-2 max-h-64 w-48 overflow-y-auto p-2 shadow-lg ring-1"
          }
        >
          {locales.map((option) => (
            <li key={option.code}>
              <button
                type="button"
                disabled={pending}
                onClick={() => void select(option.code)}
                className={`rounded-field hover:bg-base-200 flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition-colors disabled:opacity-60 ${option.code === locale ? "menu-active" : ""}`}
                aria-current={option.code === locale ? "true" : undefined}
              >
                {option.name}
                {option.code === locale && <Check className="size-4" aria-hidden />}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-error px-3 py-2 text-sm">
          {labels.error}
        </p>
      )}
    </div>
  );
}
