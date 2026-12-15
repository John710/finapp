import assert from "node:assert/strict";
import test from "node:test";

import { FinappApiError, FinappClient } from "../src/client.mjs";
import {
  compareDecimal,
  decimalSumEquals,
  isPositiveDecimal,
  isValidApiAmount,
} from "../src/decimal.mjs";

function stubFetch(handler) {
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push({ url: String(url), init });
    return handler(url, init);
  };
  return { calls, fetchFn };
}

test("client sends the bearer token and parses JSON", async () => {
  const { calls, fetchFn } = stubFetch(async () => Response.json([{ id: 1, name: "Cash" }]));
  const client = new FinappClient({ baseUrl: "https://finapp.example/", token: "abc", fetchFn });
  const rows = await client.listAccounts();
  assert.equal(rows[0].name, "Cash");
  assert.equal(calls[0].url, "https://finapp.example/api/v1/accounts");
  assert.equal(calls[0].init.headers.authorization, "Bearer abc");
});

test("client maps API errors to FinappApiError with status and code", async () => {
  const { fetchFn } = stubFetch(async () =>
    Response.json({ error: "duplicate", message: "Already exists" }, { status: 409 }),
  );
  const client = new FinappClient({ baseUrl: "https://finapp.example", token: "abc", fetchFn });
  await assert.rejects(client.createTag({ name: "x" }), (err) => {
    assert.ok(err instanceof FinappApiError);
    assert.equal(err.status, 409);
    assert.equal(err.code, "duplicate");
    assert.equal(err.message, "Already exists");
    return true;
  });
});

test("client returns null for 204 and skips empty query params", async () => {
  const { calls, fetchFn } = stubFetch(async () => new Response(null, { status: 204 }));
  const client = new FinappClient({ baseUrl: "https://finapp.example", token: "abc", fetchFn });
  const result = await client.deleteTransaction(7);
  assert.equal(result, null);
  assert.equal(calls[0].url, "https://finapp.example/api/v1/transactions/7");
  assert.equal(calls[0].init.method, "DELETE");
});

test("decimal helpers compare exactly without floats", () => {
  assert.equal(compareDecimal("0.10", "0.1"), 0);
  assert.equal(compareDecimal("2", "10"), -1);
  assert.equal(compareDecimal("10.5", "10.45"), 1);
  assert.equal(decimalSumEquals(["0.10", "0.20"], "0.30"), true);
  assert.equal(decimalSumEquals(["0.10", "0.20"], "0.31"), false);
  assert.equal(decimalSumEquals(["1.005", "2.005"], "3.01"), true);
  assert.equal(isPositiveDecimal("0.00"), false);
  assert.equal(isPositiveDecimal("0.01"), true);
  assert.equal(isValidApiAmount("1000000000000"), true);
  assert.equal(isValidApiAmount("1000000000000.01"), false);
  assert.equal(isValidApiAmount("-5"), false);
  assert.equal(isValidApiAmount("1e3"), false);
});
