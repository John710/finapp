/** A legacy credential row with no password is not a sign-in method. */
import { and, eq, isNotNull, ne } from "drizzle-orm";
import { db, schema } from "@/db";

export async function hasPasswordCredential(id: string | number): Promise<boolean> {
  const account = schema.account;
  const [row] = await db
    .select({ id: account.id })
    .from(account)
    .where(
      and(
        eq(account.userId, Number(id)),
        eq(account.providerId, "credential"),
        isNotNull(account.password),
        ne(account.password, ""),
      ),
    )
    .limit(1);
  return Boolean(row);
}
