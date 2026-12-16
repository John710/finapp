"use client";

/** Shared suite light/dark/system control. Translation is data, never a separate UI implementation. */
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useRef, useState } from "react";
import { Tooltip } from "@/components/tooltip";
import type { ShellLabels } from "@/lib/shell-types";
import { useDismissable } from "@/lib/use-dismissable";

export function ThemeToggle({ labels }: { labels: ShellLabels }) {
  const { theme, setTheme, resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useDismissable(() => trigger.current?.focus());
  useEffect(() => {
    setMounted(true);
  }, []);
  const Current = resolvedTheme === "dark" ? Moon : Sun;
  const options = [
    { value: "light", label: labels.lightTheme, Icon: Sun },
    { value: "dark", label: labels.darkTheme, Icon: Moon },
    { value: "system", label: labels.systemTheme, Icon: Monitor },
  ] as const;
  return (
    <div ref={menu.ref} className="relative">
      <Tooltip label={labels.theme}>
        <button
          ref={trigger}
          type="button"
          className="btn btn-ghost btn-sm btn-circle"
          aria-label={labels.theme}
          aria-expanded={menu.open}
          onClick={menu.toggle}
        >
          {mounted ? <Current className="size-4" /> : <span className="size-4" />}
        </button>
      </Tooltip>
      {menu.open && (
        <ul className="menu rounded-box bg-base-100 ring-base-300 absolute right-0 z-30 mt-2 w-48 p-2 shadow-lg ring-1">
          {options.map(({ value, label, Icon }) => (
            <li key={value}>
              <button
                type="button"
                onClick={() => {
                  menu.close();
                  setTheme(value);
                }}
                className={`flex items-center gap-2 ${mounted && theme === value ? "menu-active" : ""}`}
                aria-current={mounted && theme === value ? "true" : undefined}
              >
                <Icon className="size-4" />
                {label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
