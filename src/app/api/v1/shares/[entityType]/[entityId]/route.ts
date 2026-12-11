import { and, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, parseIdParam, resolveUser } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";

// Generic share management for shareable entities. Replace-all semantics:
// a PUT stores exactly the submitted configuration.
const ENTITIES = {
  account: schema.accounts,
  budget: schema.budgets,
  debt: schema.debts,
  recurring: schema.recurringRules,
} as const;

type EntityType = keyof typeof ENTITIES;

async function ownEntity(entityType: string, entityId: number, userId: number) {
  const table = ENTITIES[entityType as EntityType];
  if (!table) return null;
  const rows = await db
    .select({ id: table.id })
    .from(table)
    .where(and(eq(table.id, entityId), eq(table.userId, userId)))
    .limit(1);
  return rows[0] ?? null;
}

/** GET /api/v1/shares/:entityType/:entityId — current grants for an owned entity. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ entityType: string; entityId: string }> },
) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const { entityType } = await params;
  const entityId = parseIdParam((await params).entityId);
  if (entityId === null) {
    return jsonError("errors.invalid_request", await getUserLang(userId), 400);
  }

  const own = await ownEntity(entityType, entityId, userId);
  if (!own) {
    return jsonError("errors.not_found", await getUserLang(userId), 404);
  }

  const rows = await db
    .select({
      sharedWith: schema.entityShares.sharedWith,
      permission: schema.entityShares.permission,
      login: schema.users.login,
      username: schema.users.username,
      displayUsername: schema.users.displayUsername,
    })
    .from(schema.entityShares)
    .leftJoin(schema.users, eq(schema.users.id, schema.entityShares.sharedWith))
    .where(
      and(
        eq(schema.entityShares.entityType, entityType),
        eq(schema.entityShares.entityId, entityId),
        eq(schema.entityShares.ownerId, userId),
      ),
    );

  return NextResponse.json({
    family: rows.find((r) => r.sharedWith === null)?.permission ?? null,
    users: rows
      .filter((r) => r.sharedWith !== null)
      .map((r) => ({
        id: r.sharedWith as number,
        login: r.displayUsername ?? r.username ?? r.login,
        permission: r.permission,
      })),
  });
}

interface ShareUserInput {
  id?: number;
  permission?: string;
}

interface SharesBody {
  family?: string | null;
  users?: ShareUserInput[];
}

/** PUT /api/v1/shares/:entityType/:entityId — replace-all configuration. */
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ entityType: string; entityId: string }> },
) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const { entityType } = await params;
  const entityId = parseIdParam((await params).entityId);
  if (entityId === null) return jsonError("errors.invalid_request", lang, 400);

  const own = await ownEntity(entityType, entityId, userId);
  if (!own) return jsonError("errors.not_found", lang, 404);

  const body = (await request.json().catch(() => ({}))) as SharesBody;
  const family = body.family ?? null;
  const users = body.users ?? [];

  await db
    .delete(schema.entityShares)
    .where(
      and(
        eq(schema.entityShares.entityType, entityType),
        eq(schema.entityShares.entityId, entityId),
        eq(schema.entityShares.ownerId, userId),
      ),
    );

  // The MySQL/PG/SQLite unique index on (entity_type, entity_id,
  // COALESCE(shared_with,0)) guards the family row; on MySQL the plain
  // unique cannot see duplicate public shares (NULL is distinct there), so
  // the replace-all delete above is what keeps exactly one family row.
  const inserts: (typeof schema.entityShares.$inferInsert)[] = [];
  if (family) {
    inserts.push({
      entityType,
      entityId,
      ownerId: userId,
      sharedWith: null,
      permission: family,
    });
  }
  const seen = new Set<number>();
  for (const u of users) {
    if (!u.id || u.id === userId || seen.has(u.id)) continue;
    seen.add(u.id);
    inserts.push({
      entityType,
      entityId,
      ownerId: userId,
      sharedWith: u.id,
      permission: u.permission as string,
    });
  }
  if (inserts.length > 0) {
    await db.insert(schema.entityShares).values(inserts);
  }
  return NextResponse.json({ success: true });
}
