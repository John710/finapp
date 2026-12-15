import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const entry = join(here, "..", "src", "index.mjs");

const ACCOUNTS = [
  { id: 1, name: "Card", type: "card", currency: "RUB", balance: "5000" },
  { id: 2, name: "Cash", type: "cash", currency: "RUB", balance: "1000" },
];
const CATEGORIES = [
  { id: 10, name: "Groceries", type: "expense" },
  { id: 11, name: "Household", type: "expense" },
];

/** Minimal in-memory FinApp API covering the exercised routes. */
async function startStubApi() {
  const created = [];
  const posts = [];
  const cardTermsByAccount = new Map();
  const cardStatements = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://stub");
    const send = (status, body) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(body === undefined ? "" : JSON.stringify(body));
    };
    if (req.headers.authorization !== "Bearer test-token") {
      return send(401, { error: "invalid_token", message: "Invalid token" });
    }
    if (req.method === "GET" && url.pathname === "/api/v1/accounts") return send(200, ACCOUNTS);
    if (req.method === "GET" && url.pathname === "/api/v1/categories") return send(200, CATEGORIES);
    if (req.method === "GET" && url.pathname === "/api/v1/tags") return send(200, []);
    if (req.method === "GET" && url.pathname === "/api/v1/transactions") {
      return send(200, { items: created, total: created.length, limit: 200, offset: 0 });
    }
    if (req.method === "POST" && url.pathname === "/api/v1/transactions") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      posts.push(body);
      const row = { id: 100 + created.length, tags: [], ...body, amount: String(body.amount) };
      created.push(row);
      return send(201, row);
    }
    const putMatch = /^\/api\/v1\/transactions\/(\d+)$/.exec(url.pathname);
    if (req.method === "PUT" && putMatch) {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      posts.push({ __put: Number(putMatch[1]), ...body });
      const index = created.findIndex((row) => row.id === Number(putMatch[1]));
      const updated = { ...created[index], ...body, amount: String(body.amount) };
      created[index] = updated;
      return send(200, updated);
    }
    if (req.method === "DELETE" && putMatch) {
      const index = created.findIndex((row) => row.id === Number(putMatch[1]));
      if (index >= 0) created.splice(index, 1);
      return send(204);
    }
    const termsMatch = /^\/api\/v1\/accounts\/(\d+)\/card-terms$/.exec(url.pathname);
    if (termsMatch && req.method === "GET") {
      return send(200, cardTermsByAccount.get(Number(termsMatch[1])) ?? null);
    }
    if (termsMatch && req.method === "PUT") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const row = { id: 31, account_id: Number(termsMatch[1]), ...JSON.parse(raw) };
      cardTermsByAccount.set(row.account_id, row);
      return send(200, row);
    }
    if (termsMatch && req.method === "DELETE") {
      cardTermsByAccount.delete(Number(termsMatch[1]));
      return send(204);
    }
    const statementsMatch = /^\/api\/v1\/accounts\/(\d+)\/card-statements$/.exec(url.pathname);
    if (statementsMatch && req.method === "GET") {
      return send(
        200,
        cardStatements.filter((row) => row.account_id === Number(statementsMatch[1])),
      );
    }
    if (statementsMatch && req.method === "POST") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const row = { id: 41, account_id: Number(statementsMatch[1]), ...JSON.parse(raw) };
      cardStatements.push(row);
      return send(201, row);
    }
    const statementMatch = /^\/api\/v1\/accounts\/(\d+)\/card-statements\/(\d+)$/.exec(
      url.pathname,
    );
    if (statementMatch && req.method === "PUT") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const index = cardStatements.findIndex((row) => row.id === Number(statementMatch[2]));
      const updated = { ...cardStatements[index], ...JSON.parse(raw) };
      cardStatements[index] = updated;
      return send(200, updated);
    }
    if (statementMatch && req.method === "DELETE") {
      const index = cardStatements.findIndex((row) => row.id === Number(statementMatch[2]));
      if (index >= 0) cardStatements.splice(index, 1);
      return send(204);
    }
    return send(404, { error: "not_found", message: "No stub route" });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, created, posts, baseUrl: `http://127.0.0.1:${server.address().port}` };
}

async function runSession(baseUrl, requests) {
  // Sequential dialogue, like a real MCP client: each call is sent only after
  // the previous response arrived, so dependent calls cannot race each other.
  const child = spawn(process.execPath, [entry], {
    env: { ...process.env, FINAPP_URL: baseUrl, FINAPP_TOKEN: "test-token" },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const responses = new Map();
  const waiters = new Map();
  let buffer = "";
  child.stderr.on("data", (chunk) => process.stderr.write(`[mcp-stderr] ${chunk}`));
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    const lines = buffer.split("\n");
    buffer = lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      const message = JSON.parse(line);
      if (message.id !== undefined) {
        responses.set(message.id, message);
        for (const resolve of waiters.get(message.id) ?? []) resolve(message);
        waiters.delete(message.id);
      }
    }
  });
  const waitFor = (id) =>
    responses.get(id)
      ? Promise.resolve(responses.get(id))
      : new Promise((resolve, reject) => {
          const timer = setTimeout(
            () => reject(new Error(`timed out waiting for id ${id}; got ${[...responses.keys()]}`)),
            15000,
          );
          const list = waiters.get(id) ?? [];
          list.push((message) => {
            clearTimeout(timer);
            resolve(message);
          });
          waiters.set(id, list);
        });
  try {
    for (const request of requests) {
      child.stdin.write(`${JSON.stringify(request)}\n`);
      if (request.id !== undefined) await waitFor(request.id);
    }
  } finally {
    child.stdin.end();
  }
  return responses;
}

test("stdio server: initialize, tools/list, calls with name resolution", async (t) => {
  const stub = await startStubApi();
  t.after(() => stub.server.close());

  const responses = await runSession(stub.baseUrl, [
    {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "finapp-mcp-test", version: "1.0.0" },
      },
    },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "list_accounts", arguments: {} } },
    {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: {
        name: "create_transaction",
        arguments: {
          account_name: "Card",
          type: "expense",
          amount: "250.50",
          category_name: "Groceries",
          note: "Test purchase",
        },
      },
    },
    {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: {
        name: "create_transaction",
        arguments: { account_name: "Unknown", type: "expense", amount: "10" },
      },
    },
    {
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: {
        name: "transfer_between_accounts",
        arguments: { from_account_name: "Card", to_account_name: "Cash", amount: "500" },
      },
    },
    {
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: {
        name: "create_split_transaction",
        arguments: {
          account_name: "Cash",
          type: "expense",
          amount: "100",
          splits: [
            { category_name: "Groceries", amount: "60.25" },
            { category_name: "Household", amount: "39.75" },
          ],
        },
      },
    },
    {
      jsonrpc: "2.0",
      id: 8,
      method: "tools/call",
      params: {
        name: "create_split_transaction",
        arguments: {
          account_name: "Cash",
          type: "expense",
          amount: "100",
          splits: [{ category_name: "Groceries", amount: "90" }],
        },
      },
    },
    {
      jsonrpc: "2.0",
      id: 9,
      method: "tools/call",
      params: {
        name: "update_transaction",
        arguments: { id: 100, amount: "300", note: "Corrected" },
      },
    },
    {
      jsonrpc: "2.0",
      id: 10,
      method: "tools/call",
      params: { name: "delete_transaction", arguments: { id: 100 } },
    },
    {
      jsonrpc: "2.0",
      id: 11,
      method: "tools/call",
      params: { name: "get_card_terms", arguments: { account_name: "Card" } },
    },
    {
      jsonrpc: "2.0",
      id: 12,
      method: "tools/call",
      params: {
        name: "set_card_terms",
        arguments: {
          account_name: "Card",
          credit_limit: "186000",
          grace_days: 55,
          statement_day: 1,
          min_payment_percent: "3.5",
          min_payment_floor: "500",
          purchase_rate_bps: 2999,
        },
      },
    },
    {
      jsonrpc: "2.0",
      id: 13,
      method: "tools/call",
      params: {
        name: "create_card_statement",
        arguments: {
          account_name: "Card",
          period_start: "2026-11-01",
          period_end: "2026-11-30",
          opening_debt: "150000",
          closing_debt: "190201.01",
          interest_charged: "3846.82",
          min_payment: "11200",
          due_date: "2026-12-22",
        },
      },
    },
    {
      jsonrpc: "2.0",
      id: 14,
      method: "tools/call",
      params: { name: "list_card_statements", arguments: { account_name: "Card" } },
    },
    {
      jsonrpc: "2.0",
      id: 15,
      method: "tools/call",
      params: {
        name: "update_card_statement",
        arguments: { account_name: "Card", statement_id: 41, min_payment: "7158.60" },
      },
    },
    {
      jsonrpc: "2.0",
      id: 16,
      method: "tools/call",
      params: {
        name: "delete_card_statement",
        arguments: { account_name: "Card", statement_id: 41 },
      },
    },
    {
      jsonrpc: "2.0",
      id: 17,
      method: "tools/call",
      params: { name: "delete_card_terms", arguments: { account_name: "Card" } },
    },
  ]);

  assert.equal(responses.get(1).result.serverInfo.name, "finapp");
  const toolNames = responses.get(2).result.tools.map((tool) => tool.name);
  for (const expected of [
    "list_accounts",
    "create_transaction",
    "transfer_between_accounts",
    "create_split_transaction",
    "update_transaction",
    "delete_transaction",
    "create_account",
    "delete_account",
    "get_card_terms",
    "set_card_terms",
    "delete_card_terms",
    "list_card_statements",
    "create_card_statement",
    "update_card_statement",
    "delete_card_statement",
  ]) {
    assert.ok(toolNames.includes(expected), `missing tool ${expected}`);
  }

  const accounts = responses.get(3).result;
  assert.equal(accounts.structuredContent.items[0].name, "Card");

  const created = responses.get(4).result;
  assert.notEqual(created.isError, true, JSON.stringify(created));
  assert.equal(created.structuredContent.amount, "250.5");
  assert.equal(created.structuredContent.account_id, 1);
  assert.equal(created.structuredContent.category_id, 10);
  assert.equal(created.structuredContent.balance_after.balance, "5000");
  const plainPosts = stub.posts.filter(
    (body) => body.type === "expense" && !body.splits && body.__put === undefined,
  );
  assert.equal(plainPosts.length, 1);
  assert.equal(plainPosts[0].note, "Test purchase");

  const unknown = responses.get(5).result;
  assert.equal(unknown.isError, true);
  assert.match(unknown.content[0].text, /Account "Unknown" not found/);

  const transferPost = stub.posts.find((body) => body.type === "transfer");
  assert.equal(transferPost.account_id, 1);
  assert.equal(transferPost.transfer_to_account_id, 2);

  const splitPost = stub.posts.find((body) => Array.isArray(body.splits));
  assert.deepEqual(
    splitPost.splits.map((split) => split.category_id),
    [10, 11],
  );

  const badSplit = responses.get(8).result;
  assert.equal(badSplit.isError, true);
  assert.match(badSplit.content[0].text, /do not sum/);

  const updatedResult = responses.get(9).result;
  assert.notEqual(updatedResult.isError, true, JSON.stringify(updatedResult));
  const putPost = stub.posts.find((body) => body.__put === 100);
  assert.equal(putPost.amount, 300);
  assert.equal(putPost.account_id, 1, "update merges over the current row");
  assert.equal(putPost.category_id, 10);
  assert.equal(putPost.type, "expense");
  assert.equal(putPost.note, "Corrected");

  const deleted = responses.get(10).result;
  assert.notEqual(deleted.isError, true, JSON.stringify(deleted));
  assert.equal(deleted.structuredContent.deleted_transaction_id, 100);
  assert.ok(!stub.created.some((row) => row.id === 100));

  const noTerms = responses.get(11).result;
  assert.notEqual(noTerms.isError, true, JSON.stringify(noTerms));
  assert.equal(noTerms.structuredContent.terms, null);

  const terms = responses.get(12).result;
  assert.notEqual(terms.isError, true, JSON.stringify(terms));
  assert.equal(terms.structuredContent.credit_limit, 186000);
  assert.equal(terms.structuredContent.min_payment_percent, 3.5);
  assert.equal(terms.structuredContent.account_id, 1);

  const statement = responses.get(13).result;
  assert.notEqual(statement.isError, true, JSON.stringify(statement));
  assert.equal(statement.structuredContent.closing_debt, 190201.01);
  assert.equal(statement.structuredContent.due_date, "2026-12-22");

  const statements = responses.get(14).result;
  assert.equal(statements.structuredContent.items.length, 1);
  assert.equal(statements.structuredContent.items[0].id, 41);

  const updatedStatement = responses.get(15).result;
  assert.notEqual(updatedStatement.isError, true, JSON.stringify(updatedStatement));
  assert.equal(updatedStatement.structuredContent.min_payment, 7158.6);
  assert.equal(updatedStatement.structuredContent.closing_debt, 190201.01);

  const deletedStatement = responses.get(16).result;
  assert.notEqual(deletedStatement.isError, true, JSON.stringify(deletedStatement));
  assert.equal(deletedStatement.structuredContent.deleted_card_statement_id, 41);

  const deletedTerms = responses.get(17).result;
  assert.notEqual(deletedTerms.isError, true, JSON.stringify(deletedTerms));
  assert.equal(deletedTerms.structuredContent.deleted_card_terms_account_id, 1);
});

test("stdio server refuses to start without credentials, stdout stays clean", async (t) => {
  const child = spawn(process.execPath, [entry], {
    env: { ...process.env, FINAPP_URL: "", FINAPP_TOKEN: "" },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => {
    stdout += chunk;
  });
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });
  const code = await new Promise((resolve) => child.on("close", resolve));
  assert.equal(code, 1);
  assert.equal(stdout, "");
  assert.match(stderr, /FINAPP_URL and FINAPP_TOKEN/);
});
