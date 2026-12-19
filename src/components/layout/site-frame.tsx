/** Shared page frame for authenticated and guest routes. Domain guards remain in application layouts. */
import type { ReactNode } from "react";
export function SiteFrame({
  header,
  footer,
  children,
  auth = false,
  skipLabel,
}: {
  header?: ReactNode;
  footer: ReactNode;
  children: ReactNode;
  auth?: boolean;
  skipLabel: string;
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-field focus:bg-base-100 focus:px-4 focus:py-2 focus:shadow-lg"
      >
        {skipLabel}
      </a>
      {header}
      <main
        id="content"
        tabIndex={-1}
        className={
          auth ? "flex min-h-0 flex-1 flex-col" : "mx-auto w-full max-w-6xl flex-1 px-4 py-8"
        }
      >
        {children}
      </main>
      {footer}
    </div>
  );
}
