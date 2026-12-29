import { getLocale, getTranslations } from "next-intl/server";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { localizedPath } from "@/i18n/paths";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; error?: string }>;
}) {
  const { token, error } = await searchParams;
  const t = await getTranslations("suiteAuth");
  if (typeof token !== "string" || !token || error)
    return (
      <p role="alert" className="text-sm">
        {t("accountResetInvalid")}
      </p>
    );
  const locale = await getLocale();
  return (
    <ResetPasswordForm
      token={token}
      signInPath={localizedPath(locale === "en" ? "en" : "ru", "/login")}
    />
  );
}
