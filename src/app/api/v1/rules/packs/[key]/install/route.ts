import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, resolveUser, storageNow } from "@/lib/auth-session";
import { insertReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { getPack } from "@/lib/server/rule-packs";

/**
 * POST /api/v1/rules/packs/:key/install — copies the pack's rules into the
 * caller's list. Categories are global: only an administrator creates the
 * missing ones; everybody else maps onto what exists and is told what is
 * missing.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const pack = getPack((await params).key);
  if (!pack) return jsonError("errors.rule_pack_not_found", lang, 404);

  const userRows = await db
    .select({ role: schema.users.role })
    .from(schema.users)
    .where(eq(schema.users.id, userId))
    .limit(1);
  const isAdmin = userRows[0]?.role === "admin";

  const byName = new Map<string, number>();
  for (const row of await db.select().from(schema.categories)) {
    byName.set(row.name.toLowerCase(), row.id);
  }

  const missing = new Set<string>();
  const resolve = async (name: unknown): Promise<number | null> => {
    const key = String(name).toLowerCase();
    const existing = byName.get(key);
    if (existing !== undefined) return existing;
    const meta = pack.categories.find((entry) => String(entry.name).toLowerCase() === key);
    if (!isAdmin || !meta) {
      missing.add(String(name));
      return null;
    }
    const created = await insertReturning(
      schema.categories,
      {
        name: meta.name,
        type: meta.type === "income" ? "income" : "expense",
        color: meta.color ?? null,
        icon: meta.icon ?? null,
        createdAt: storageNow(),
      },
      schema.categories.id,
    );
    byName.set(key, created.id);
    return created.id;
  };

  let created = 0;
  for (const rule of pack.rules) {
    const actions: { op: string; value: unknown }[] = [];
    let usable = true;
    for (const action of Array.isArray(rule.actions) ? rule.actions : []) {
      if (action?.op === "set_category") {
        const categoryId = await resolve(action.value);
        if (categoryId === null) {
          usable = false;
          break;
        }
        actions.push({ op: "set_category", value: categoryId });
        continue;
      }
      actions.push(action as { op: string; value: unknown });
    }
    if (!usable || actions.length === 0) continue;

    await db.insert(schema.rules).values({
      userId,
      name: String(rule.name ?? pack.key).slice(0, 120),
      conditionsOp: rule.conditions_op === "or" ? "or" : "and",
      conditions: Array.isArray(rule.conditions) ? rule.conditions : [],
      actions,
      priority: Number.isInteger(rule.priority) ? (rule.priority as number) : 100,
      isActive: true,
      packKey: pack.key,
      createdAt: storageNow(),
      updatedAt: storageNow(),
    });
    created += 1;
  }

  return NextResponse.json({ created, missingCategories: [...missing] });
}
