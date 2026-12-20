/** Atomic fixed write plans. SQLite has no async callback or event-loop yield inside its transaction. */
export type WriteStatement = { sql: string; params: unknown[] };
type WriteQuery = { toSQL(): WriteStatement };
type Connection = {
  begin(): Promise<unknown>;
  execute(statement: WriteStatement): Promise<unknown>;
  commit(): Promise<unknown>;
  rollback(): Promise<unknown>;
  release(destroy: boolean): void | Promise<void>;
};
type Driver =
  | {
      kind: "sync";
      inTransaction(): boolean;
      transaction(body: () => void): () => void;
      execute(statement: WriteStatement): void;
    }
  | { kind: "async"; acquire(): Promise<Connection> };
export class WriteBatchError extends Error {
  readonly safeToRemoveFiles: boolean;

  constructor(cause: unknown, safeToRemoveFiles: boolean) {
    super("Atomic write batch failed", { cause });
    this.safeToRemoveFiles = safeToRemoveFiles;
    this.name = "WriteBatchError";
  }
}
export function createWriteBatch(driver: Driver) {
  return async function writeBatch(queries: readonly WriteQuery[]): Promise<void> {
    let statements: WriteStatement[];
    try {
      statements = queries.map((query) => query.toSQL());
    } catch (error) {
      throw new WriteBatchError(error, true);
    }
    if (driver.kind === "sync") {
      if (driver.inTransaction()) throw new WriteBatchError(new Error("Nested write batch"), true);
      let committing = false;
      try {
        driver.transaction(() => {
          for (const statement of statements) driver.execute(statement);
          committing = true;
        })();
      } catch (error) {
        throw new WriteBatchError(error, !committing && !driver.inTransaction());
      }
      return;
    }
    let connection: Connection | undefined;
    let phase: "begin" | "write" | "commit" | "done" = "begin";
    let destroy = false;
    try {
      connection = await driver.acquire();
      await connection.begin();
      phase = "write";
      for (const statement of statements) await connection.execute(statement);
      phase = "commit";
      await connection.commit();
      phase = "done";
    } catch (error) {
      let rolledBack = false;
      try {
        await connection?.rollback();
        rolledBack = true;
      } catch {
        destroy = true;
      }
      // A COMMIT failure can mean the server committed before the connection failed.
      throw new WriteBatchError(error, phase === "begin" || (phase === "write" && rolledBack));
    } finally {
      await connection?.release(destroy);
    }
  };
}
