"use client";

import { type FormEvent, useState } from "react";
import { CurrencyPicker } from "@/components/currency-picker";
import { FormField } from "@/components/form-field";
import { ProfileFeedback, ProfileSection, useProfileTask } from "@/components/profile/profile-ui";
import { useAuth } from "@/components/providers/auth-provider";
import { useI18n } from "@/i18n/client";
import { api } from "@/lib/api";

export function BaseCurrencySettings() {
  const { user, reload } = useAuth();
  if (!user) return null;
  return <CurrencyForm key={user.id} initial={user.base_currency ?? "USD"} reload={reload} />;
}

function CurrencyForm({ initial, reload }: { initial: string; reload: () => Promise<void> }) {
  const { t } = useI18n();
  const task = useProfileTask();
  const [currency, setCurrency] = useState(initial);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void task.run(async () => {
      await api("/users/settings", {
        method: "PATCH",
        body: { base_currency: currency.toUpperCase() },
      });
      await reload();
    }, t("common.saved"));
  }

  return (
    <ProfileSection title={t("settings.base_currency")} hint={t("settings.base_currency_desc")}>
      <form className="flex flex-col gap-4" onSubmit={save}>
        <fieldset disabled={task.pending}>
          <FormField label={t("settings.base_currency")}>
            <CurrencyPicker value={currency} onChange={setCurrency} />
          </FormField>
        </fieldset>
        <button type="submit" className="btn btn-primary self-start" disabled={task.pending}>
          {t("common.save")}
        </button>
      </form>
      <ProfileFeedback {...task} />
    </ProfileSection>
  );
}
