"use client";
/** Shared suite header, navigation geometry and action order. Brand and domain links are data. */
import { Menu } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useRef } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { Tooltip } from "@/components/tooltip";
import type { ShellLabels } from "@/lib/shell-types";
import { useDismissable } from "@/lib/use-dismissable";
export interface HeaderLink {
  href: string;
  label: string;
}
export function SiteHeader({
  name,
  homeHref,
  icon,
  links,
  labels,
  search,
  bell,
  account,
  children,
}: {
  name: string;
  homeHref: string;
  icon: ReactNode;
  links: readonly HeaderLink[];
  labels: ShellLabels;
  search?: ReactNode;
  bell?: ReactNode;
  account: ReactNode;
  children?: ReactNode;
}) {
  const pathname = usePathname();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useDismissable(() => trigger.current?.focus());
  const active = (href: string) =>
    pathname === href || (href !== homeHref && pathname.startsWith(`${href}/`));
  const linkClass = (href: string) =>
    `shrink-0 rounded-field px-2 py-1 text-sm transition-colors ${active(href) ? "bg-base-200 font-medium" : "text-base-content/70 hover:bg-base-200/60 hover:text-base-content"}`;
  return (
    <header className="border-base-300 bg-base-100/85 sticky top-0 z-20 border-b backdrop-blur">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-2 px-4 sm:gap-3">
        <Link
          href={homeHref}
          className="group rounded-field flex min-w-0 items-center gap-2.5 px-1 py-1 font-serif text-lg leading-normal font-semibold md:shrink-0"
        >
          <span className="shrink-0 text-primary transition-transform group-hover:-rotate-6">
            {icon}
          </span>
          <span className="truncate">{name}</span>
        </Link>
        {links.length > 0 && (
          <>
            <nav
              aria-label={labels.navigation}
              className="hidden min-w-0 items-center gap-0.5 overflow-x-auto md:flex"
            >
              {links.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active(item.href) ? "page" : undefined}
                  className={linkClass(item.href)}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
            <div ref={menu.ref} className="relative md:hidden">
              <Tooltip label={labels.navigation}>
                <button
                  ref={trigger}
                  type="button"
                  className="btn btn-ghost btn-sm btn-circle"
                  aria-label={labels.navigation}
                  aria-expanded={menu.open}
                  onClick={menu.toggle}
                >
                  <Menu className="size-4" aria-hidden />
                </button>
              </Tooltip>
              {menu.open && (
                <nav
                  aria-label={labels.navigation}
                  className="card card-border bg-base-100 absolute left-0 z-30 mt-2 flex max-h-80 w-64 max-w-[calc(100vw-2rem)] flex-col gap-1 overflow-y-auto p-2 shadow-lg"
                >
                  {links.map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active(item.href) ? "page" : undefined}
                      className={linkClass(item.href)}
                      onClick={menu.close}
                    >
                      {item.label}
                    </Link>
                  ))}
                </nav>
              )}
            </div>
          </>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {search}
          {bell}
          {account}
          <ThemeToggle labels={labels} />
        </div>
      </div>
      {children}
    </header>
  );
}
