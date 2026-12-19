import { defaultTimeZone, formats } from "./formats";
export const requestSettings = { formats, timeZone: defaultTimeZone() };

export async function preferredLocale(headers: Headers): Promise<string | undefined> {
  const { auth } = await import("@/lib/auth-server");
  const session = await auth.api.getSession({ headers });
  if (!session?.user) return undefined;
  const [{ db, schema }, { eq }] = await Promise.all([import("@/db"), import("drizzle-orm")]);
  const [row] = await db
    .select({ locale: schema.users.language })
    .from(schema.users)
    .where(eq(schema.users.id, Number(session.user.id)))
    .limit(1);
  return row?.locale ?? undefined;
}
