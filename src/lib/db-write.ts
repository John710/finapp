/** Shared write orchestration; MySQL readback keeps the original ownership predicate. */
import { randomUUID } from "node:crypto";
import {
  and,
  type Column,
  eq,
  getTableColumns,
  type InferInsertModel,
  type InferSelectModel,
  type SQL,
  type Table,
} from "drizzle-orm";
import { affectedRows } from "@/lib/db-result";

type InsertStrategy = "provided" | "uuid" | "auto";
function insertId(result: unknown): unknown {
  const header = (Array.isArray(result) ? result[0] : result) as { insertId?: unknown };
  return header?.insertId;
}
function prepareMysqlInsert(
  table: Table,
  values: Record<string, unknown>,
  column: Column,
  strategy: InsertStrategy,
) {
  const key = Object.entries(getTableColumns(table)).find(
    ([, candidate]) => candidate === column,
  )?.[0];
  if (!key) throw new Error("Insert ID column does not belong to table");
  const record = { ...values };
  if (record[key] === undefined && strategy === "uuid" && column.dataType === "string")
    record[key] = randomUUID();
  return { values: record, id: record[key] };
}
export function createWriteHelpers(
  db: unknown,
  dialect: "sqlite" | "pg" | "mysql",
  strategy: InsertStrategy,
) {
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

  function returningRows(query: AnyRunnable): Promise<unknown[]> {
    if (!query.returning) throw new Error("This database driver does not support RETURNING");
    return query.returning();
  }

  async function insertReturning<T extends Table>(
    table: T,
    values: InferInsertModel<T>,
    idColumn: Column,
  ): Promise<InferSelectModel<T>> {
    const d = runnableDb();
    if (dialect === "mysql") {
      const identity = prepareMysqlInsert(
        table,
        values as Record<string, unknown>,
        idColumn,
        strategy,
      );
      const result = await d.insert(table as never).values(identity.values as never);
      if (identity.id === undefined) identity.id = insertId(result);
      const id = identity.id;
      const rows = await d
        .select()
        .from(table as never)
        .where(eq(idColumn, id) as never);
      return rows[0] as InferSelectModel<T>;
    }
    const rows = await returningRows(d.insert(table as never).values(values as never));
    return rows[0] as InferSelectModel<T>;
  }

  /** Deletes by id (plus an optional extra condition), returning the deleted row. */
  async function deleteReturning<T extends Table>(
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
    const rows = await returningRows(d.delete(table as never).where(cond as never));
    return rows[0] as InferSelectModel<T> | undefined;
  }

  async function updateReturning<T extends Table>(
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
      const rows = await d
        .select()
        .from(table as never)
        .where(cond as never);
      return rows[0] as InferSelectModel<T> | undefined;
    }
    const rows = await returningRows(
      d
        .update(table as never)
        .set(patch as never)
        .where(cond as never),
    );
    return rows[0] as InferSelectModel<T> | undefined;
  }

  return { insertReturning, updateReturning, deleteReturning };
}
