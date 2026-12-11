"use client";

/**
 * FinApp web — the shell of the signed-in application.
 *
 * The backend owns the session, so the guard runs on the client: until the session check finishes a
 * skeleton of the page is shown (the same shape the screen will take, so nothing jumps), and a
 * visitor without a session is sent to the sign-in page with the address they wanted (so they land
 * there afterwards).
 */

import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect } from "react";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { SkeletonCards, SkeletonHeader, SkeletonRows } from "@/components/skeleton";
import { useAuth } from "@/lib/auth";

export default function AppLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, checked, setupRequired } = useAuth();

  useEffect(() => {
    if (!checked) return;
    if (setupRequired) {
      router.replace("/setup");
      return;
    }
    if (!user) {
      router.replace(`/login?redirect=${encodeURIComponent(pathname)}`);
    }
  }, [checked, setupRequired, user, pathname, router]);

  if (!checked || !user) {
    return (
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8">
        <SkeletonHeader action />
        <SkeletonCards count={6} />
        <SkeletonRows rows={5} />
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>
      <SiteFooter />
    </div>
  );
}
