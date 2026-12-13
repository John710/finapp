import {
  and,
  type Column,
  eq,
  type InferInsertModel,
  type InferSelectModel,
  type SQL,
  type Table,
} from "drizzle-orm";
import { affectedRows } from "../lib/db-result.ts";
import { db, dialect } from "./index.ts";

/** Recognize only uniqueness conflicts, including errors wrapped by Drizzle (the HomeHub pattern). */
export function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const value = error as { code?: string; errno?: number; cause?: unknown };
  return (
    value.code === "23505" ||
    value.code === "ER_DUP_ENTRY" ||
    value.code === "SQLITE_CONSTRAINT_UNIQUE" ||
    value.code === "SQLITE_CONSTRAINT_PRIMARYKEY" ||
    value.errno === 1062 ||
    (value.cause !== error && isUniqueViolation(value.cause))
  );
}

/**
 * FinApp — dialect-agnostic write helpers for the sites that used
 * `INSERT/UPDATE ... RETURNING`, which MySQL does not support.
 *
 * On sqlite/pg the row comes back from RETURNING itself; on MySQL the write
 * runs plain and the row is read back by the auto-increment id the driver
 * reports. The internals go through a loosely-typed view of the driver — the
 * public signatures stay precise.
 */

type AnyRunnable = Promise<unknown> & {
  returning?: () => Promise<unknown[]>;
};

function runnableDb() {
  return db as unknown as {
    insert: (table: never) => { values: (values: never) => AnyRunnable };
    update: (table: never) => {
      set: (patch: never) => { where: (cond: never) => AnyRunnable };
    };
    delete: (table: never) => { where: (cond: never) => AnyRunnable };
    select: (fields?: never) => {
      from: (table: never) => { where: (cond: never) => Promise<unknown[]> };
    };
  };
}

async function mysqlInsertId(result: unknown): Promise<number> {
  const header = (Array.isArray(result) ? result[0] : result) as { insertId?: number };
  return header.insertId ?? 0;
}

export async function insertReturning<T extends Table>(
  table: T,
  values: InferInsertModel<T>,
  idColumn: Column,
): Promise<InferSelectModel<T>> {
  const d = runnableDb();
  if (dialect === "mysql") {
    const result = await d.insert(table as never).values(values as never);
    const id = await mysqlInsertId(result);
    const rows = await d
      .select()
      .from(table as never)
      .where(eq(idColumn, id) as never);
    return rows[0] as InferSelectModel<T>;
  }
  const rows = await d.insert(table as never).values(values as never).returning!();
  return rows[0] as InferSelectModel<T>;
}

/** Deletes by id (plus an optional extra condition), returning the deleted row. */
export async function deleteReturning<T extends Table>(
  table: T,
  idColumn: Column,
  id: unknown,
  extraWhere?: SQL,
): Promise<InferSelectModel<T> | undefined> {
  const d = runnableDb();
  const cond = extraWhere ? and(eq(idColumn, id), extraWhere) : eq(idColumn, id);
  if (dialect === "mysql") {
    const rows = await d
      .select()
      .from(table as never)
      .where(cond as never);
    if (rows.length === 0) return undefined;
    const result = await d.delete(table as never).where(cond as never);
    if (affectedRows(result) === 0) return undefined;
    return rows[0] as InferSelectModel<T>;
  }
  const rows = await d.delete(table as never).where(cond as never).returning!();
  return rows[0] as InferSelectModel<T> | undefined;
}

export async function updateReturning<T extends Table>(
  table: T,
  idColumn: Column,
  id: unknown,
  patch: Partial<InferInsertModel<T>>,
  extraWhere?: SQL,
): Promise<InferSelectModel<T> | undefined> {
  const d = runnableDb();
  const cond = extraWhere ? and(eq(idColumn, id), extraWhere) : eq(idColumn, id);
  if (dialect === "mysql") {
    const result = await d
      .update(table as never)
      .set(patch as never)
      .where(cond as never);
    if (affectedRows(result) === 0) return undefined;
    // Read back with the full condition, not just the id (the HomeHub pattern):
    // a conditional claim that matched no row must come back undefined, or the
    // caller cannot tell a won race from a lost one.
    const rows = await d
      .select()
      .from(table as never)
      .where(cond as never);
    return rows[0] as InferSelectModel<T> | undefined;
  }
  const rows = await d
    .update(table as never)
    .set(patch as never)
    .where(cond as never).returning!();
  return rows[0] as InferSelectModel<T> | undefined;
}
