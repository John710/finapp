import { notFound } from "next/navigation";
import { FinanceSettings } from "../finance-settings";

export default async function Page({ params }: { params: Promise<{ area: string }> }) {
  const { area } = await params;
  if (area !== "access" && area !== "integrations" && area !== "data") notFound();
  return <FinanceSettings area={area} />;
}
