/** Shared public account shell: identical positions, card, spacing and controls in every app. */
import type { ReactNode } from "react";
export function AuthShell({
  name,
  icon,
  homeHref,
  controls,
  children,
}: {
  name: string;
  icon: ReactNode;
  homeHref: string;
  controls: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="relative flex flex-1 items-center justify-center px-4 py-20 sm:px-6">
      <div className="absolute top-4 right-4 flex items-center gap-1">{controls}</div>
      <div className="card card-border w-full max-w-sm bg-base-100 shadow-sm">
        <div className="card-body gap-4">
          <a
            href={homeHref}
            className="flex items-center justify-center gap-2 font-semibold font-serif text-lg"
          >
            <span className="text-primary">{icon}</span>
            {name}
          </a>
          {children}
        </div>
      </div>
    </div>
  );
}
