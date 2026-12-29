"use client";

import Link from "next/link";
import { useAuth } from "@/components/providers/auth-provider";
import { SettingsFrame } from "@/components/settings/settings-frame";
import { useI18n } from "@/i18n/client";

export default function SettingsPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  return (
    <SettingsFrame>
      <nav className="flex flex-wrap gap-2" aria-label={t("suiteProfile.settingsTitle")}>
        <Link className="btn btn-outline" href="/settings/integrations">
          {t("settings.integrations_title")}
        </Link>
        {user?.role === "admin" && (
          <Link className="btn btn-outline" href="/settings/access">
            {t("settings.access_title")}
          </Link>
        )}
        <Link className="btn btn-outline" href="/settings/data">
          {t("settings.data_title")}
        </Link>
      </nav>
    </SettingsFrame>
  );
}
