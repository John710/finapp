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
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect } from "react";
import { FooterAdapter } from "@/components/layout/account-controls";
import { AppHeader } from "@/components/layout/app-header";
import { MobileNav } from "@/components/layout/mobile-nav";
import { SiteFrame } from "@/components/layout/site-frame";
import { useAuth } from "@/components/providers/auth-provider";
import { SkeletonCards, SkeletonHeader, SkeletonRows } from "@/components/skeleton";

export default function AppLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const t = useTranslations("suiteAuth");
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
      <SiteFrame footer={<FooterAdapter />} skipLabel={t("skipToContent")}>
        <div className="flex w-full flex-col gap-6">
          <SkeletonHeader action />
          <SkeletonCards count={6} />
          <SkeletonRows rows={5} />
        </div>
      </SiteFrame>
    );
  }

  return (
    <SiteFrame header={<AppHeader />} footer={<FooterAdapter />} skipLabel={t("skipToContent")}>
      {children}
      <MobileNav />
    </SiteFrame>
  );
}
