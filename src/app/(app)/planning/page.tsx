import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";

const links = [
  ["budgets", "nav.budgets"],
  ["goals", "nav.goals"],
  ["recurring", "nav.recurring"],
  ["debts", "nav.debts"],
  ["reports", "nav.reports"],
  ["categories", "nav.categories"],
  ["tags", "nav.tags"],
  ["rules", "nav.rules"],
] as const;

export default async function PlanningPage() {
  const t = await getTranslations();
  return (
    <div className="flex flex-col gap-4">
      <h1 className="font-semibold font-serif text-2xl">{t("mobileNav.planning")}</h1>
      <ul className="grid gap-2 sm:grid-cols-2">
        {links.map(([href, label]) => (
          <li key={href}>
            <Link
              href={`/${href}`}
              className="flex min-h-12 items-center justify-between gap-2 rounded-box border border-base-300 bg-base-100 px-4 py-2 hover:bg-base-200"
            >
              {t(label)}{" "}
              <ChevronRight className="size-4 shrink-0 text-base-content/50" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
