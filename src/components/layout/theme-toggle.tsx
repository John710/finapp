"use client";

/**
 * FinApp web — choosing the theme.
 *
 * Three states: light, dark and "same as the system". Until mounted the real theme is unknown (the
 * next-themes script sets it), so the icon appears only after hydration — otherwise the server and
 * the browser would draw different icons. The dropdown closes through `useDismissable`, like every
 * other menu.
 */

import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { Tooltip } from "@/components/tooltip";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n";
import { useDismissable } from "@/lib/use-dismissable";

const OPTIONS = [
  { value: "light", key: "settings.theme_light", Icon: Sun },
  { value: "dark", key: "settings.theme_dark", Icon: Moon },
  { value: "system", key: "settings.theme_system", Icon: Monitor },
] as const;

export function ThemeToggle() {
  const t = useT();
  const { theme, setTheme, resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const menu = useDismissable<HTMLDivElement>();

  useEffect(() => setMounted(true), []);

  const CurrentIcon = resolvedTheme === "dark" ? Moon : Sun;

  return (
    <div ref={menu.ref} className="relative">
      <Tooltip label={t("settings.theme")}>
        <button
          type="button"
          className="btn btn-ghost btn-sm btn-circle"
          aria-label={t("settings.theme")}
          aria-expanded={menu.open}
          onClick={menu.toggle}
        >
          {mounted ? <CurrentIcon className="size-4" /> : <span className="size-4" />}
        </button>
      </Tooltip>

      {menu.open && (
        <ul className="menu absolute right-0 z-30 mt-2 w-48 rounded-box bg-base-100 p-2 shadow-lg ring-1 ring-base-300">
          {OPTIONS.map(({ value, key, Icon }) => (
            <li key={value}>
              <button
                type="button"
                onClick={() => {
                  menu.close();
                  setTheme(value);
                }}
                className={cn(
                  "flex items-center gap-2",
                  mounted && theme === value && "menu-active",
                )}
                aria-current={mounted && theme === value ? "true" : undefined}
              >
                <Icon className="size-4" />
                {t(key)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
