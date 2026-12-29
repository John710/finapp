"use client";

import type { LucideIcon } from "lucide-react";
import Link from "next/link";

type TabBase = {
  id: string;
  label: string;
  icon: LucideIcon;
  active?: boolean;
  primary?: boolean;
};

export type MobileTab = TabBase &
  ({ href: string } | { onClick: () => void; expanded?: boolean; popup?: "dialog" });

export function MobileTabBar({ label, tabs }: { label: string; tabs: readonly MobileTab[] }) {
  return (
    <>
      <div
        aria-hidden
        className="h-[calc(3.5rem+env(safe-area-inset-bottom))] md:hidden print:hidden"
      />
      <nav
        aria-label={label}
        className="border-base-300 bg-base-100/95 fixed inset-x-0 bottom-0 z-20 border-t pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden print:hidden"
      >
        <div className="mx-auto grid max-w-md auto-cols-fr grid-flow-col">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const classes = `flex h-14 min-w-0 flex-col items-center justify-center gap-0.5 px-1 text-[11px] leading-tight ${tab.active || tab.primary ? "font-medium text-primary" : "text-base-content/70"}`;
            const body = (
              <>
                <span
                  className={
                    tab.primary
                      ? "bg-primary text-primary-content grid size-7 place-items-center rounded-full"
                      : undefined
                  }
                >
                  <Icon className={tab.primary ? "size-4" : "size-5"} aria-hidden />
                </span>
                <span className="max-w-full truncate">{tab.label}</span>
              </>
            );
            return "href" in tab ? (
              <Link
                key={tab.id}
                href={tab.href}
                className={classes}
                aria-current={tab.active ? "page" : undefined}
              >
                {body}
              </Link>
            ) : (
              <button
                key={tab.id}
                type="button"
                className={classes}
                onClick={tab.onClick}
                aria-expanded={tab.expanded}
                aria-haspopup={tab.popup}
              >
                {body}
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
