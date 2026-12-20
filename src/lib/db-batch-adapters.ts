/** Native driver boundaries for fixed write plans; the lifecycle lives in db-write-batch. */
import { createWriteBatch } from "@/lib/db-write-batch";

type Query = (text: string, values?: unknown[]) => PromiseLike<unknown>;
export function createNativeWriteBatch(
  kind: "sqlite" | "pg" | "postgres-js" | "mysql",
  native: unknown,
) {
  if (kind === "sqlite") {
    const sqlite = native as {
      inTransaction: boolean;
      transaction(body: () => void): () => void;
      prepare(text: string): { run(...params: unknown[]): unknown };
    };
    return createWriteBatch({
      kind: "sync",
      inTransaction: () => sqlite.inTransaction,
      transaction: (body) => sqlite.transaction(body),
      execute: (statement) => {
        sqlite.prepare(statement.sql).run(...statement.params);
      },
    });
  }
  return createWriteBatch({
    kind: "async",
    async acquire() {
      if (kind === "pg") {
        const pool = native as {
          connect(): Promise<{ query: Query; release(error?: Error): void }>;
        };
        const connection = await pool.connect();
        return {
          begin: async () => connection.query("BEGIN"),
          execute: async (s) => connection.query(s.sql, s.params),
          commit: async () => connection.query("COMMIT"),
          rollback: async () => connection.query("ROLLBACK"),
          release: (destroy) =>
            connection.release(destroy ? new Error("Uncertain transaction state") : undefined),
        };
      }
      if (kind === "mysql") {
        const pool = native as {
          getConnection(): Promise<{
            beginTransaction(): Promise<unknown>;
            execute: Query;
            commit(): Promise<unknown>;
            rollback(): Promise<unknown>;
            destroy(): void;
            release(): void;
          }>;
        };
        const connection = await pool.getConnection();
        return {
          begin: () => connection.beginTransaction(),
          execute: async (s) => connection.execute(s.sql, s.params),
          commit: () => connection.commit(),
          rollback: () => connection.rollback(),
          release: (destroy) => {
            if (destroy) connection.destroy();
            else connection.release();
          },
        };
      }
      const sql = native as { reserve(): Promise<{ unsafe: Query; release(): void }> };
      const connection = await sql.reserve();
      return {
        begin: async () => connection.unsafe("BEGIN"),
        execute: async (s) => connection.unsafe(s.sql, s.params),
        commit: async () => connection.unsafe("COMMIT"),
        rollback: async () => connection.unsafe("ROLLBACK"),
        release() {
          // Pinned postgres 4.3.0: src/pool.js lease.release checks ReadyForQuery status.
          // Idle leases return to the bounded pool; non-idle rollback-failed leases CLOSE.
          // Closed connections stay closed. Thus release is also the native quarantine path.
          connection.release();
        },
      };
    },
  });
}
