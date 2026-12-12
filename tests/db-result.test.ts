/** Driver result contracts used by invitation claims and conditional deletes. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { affectedRows } from "@/lib/db-result";

describe("conditional write results", () => {
  it("reads mysql2 and mysql-proxy headers, including lost races", () => {
    assert.equal(affectedRows([{ affectedRows: 1 }, []]), 1);
    assert.equal(affectedRows([{ affectedRows: 0 }, []]), 0);
    assert.equal(affectedRows([{ affectedRows: 2 }]), 2);
  });
  it("reads SQLite, node-postgres and postgres.js counts", () => {
    assert.equal(affectedRows({ changes: 1, lastInsertRowid: 42 }), 1);
    assert.equal(affectedRows({ rowCount: 1, rows: [] }), 1);
    assert.equal(affectedRows(Object.assign([], { count: 1 })), 1);
    assert.equal(affectedRows(Object.assign([], { count: 0 })), 0);
  });
  it("never infers success from inserted IDs, selected rows or malformed counts", () => {
    for (const value of [
      null,
      undefined,
      true,
      [],
      [{ id: 1 }],
      { insertId: 2 },
      { changes: -1 },
      { count: Infinity },
      { affectedRows: "1" },
    ])
      assert.equal(affectedRows(value), 0);
  });
});
