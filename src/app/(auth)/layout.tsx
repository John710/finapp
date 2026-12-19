import type { ReactNode } from "react";
import { Wallet } from "lucide-react";
import { getTranslations, getLocale } from "next-intl/server";
import { AuthShell } from "@/components/auth/auth-shell";
import { HeaderLocale } from "@/components/layout/account-controls";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteFrame } from "@/components/layout/site-frame";
import { ThemeToggle } from "@/components/theme-toggle";
import { localeNames } from "@/i18n/locale-names";

import { shellLabels } from "@/lib/shell-types";
export default async function AuthLayout({ children }: { children: ReactNode }) {
  const t = await getTranslations();
  const locale = await getLocale();
  const labels = shellLabels(await getTranslations("shell"));
  const names = await localeNames();
  return (
    <SiteFrame
      auth
      footer={<SiteFooter name={"FinApp"} labels={labels} versionEndpoint="/api/v1/version" />}
      skipLabel={t("suiteAuth.skipToContent")}
    >
      <AuthShell
        name={"FinApp"}
        icon={<Wallet className="size-5" aria-hidden />}
        homeHref={"/"}
        controls={
          <>
            <HeaderLocale names={names} />
            <ThemeToggle labels={labels} />
          </>
        }
      >
        {children}
      </AuthShell>
    </SiteFrame>
  );
}
