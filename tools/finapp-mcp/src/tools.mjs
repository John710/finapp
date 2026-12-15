/**
 * FinApp MCP — tool registration.
 *
 * The reusable template: every tool is a thin, annotated wrapper over the
 * FinappClient. Shared conventions for the whole suite (familee will copy
 * these): money as validated decimal strings, dates as YYYY-MM-DD, names
 * resolved to ids inside the tool (with the available names listed when a name
 * is unknown), text + structuredContent results, and API errors returned as
 * isError results instead of crashes. Create tools report the balance after
 * the operation so the owner sees the effect immediately.
 */
import { z } from "zod";

import { FinappApiError } from "./client.mjs";
import {
  compareDecimal,
  decimalSumEquals,
  isDecimalString,
  isValidApiAmount,
  toApiNumber,
} from "./decimal.mjs";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

class ToolInputError extends Error {}

const amountString = z
  .string()
  .regex(/^\d+(\.\d+)?$/, "Amount must be a plain decimal string, e.g. \"1250.50\"")
  .refine((value) => isValidApiAmount(value), "Amount must be greater than 0 and at most 1e12")
  .describe("Positive amount as a decimal string, e.g. \"1250.50\".");

const signedAmountString = z
  .string()
  .regex(/^-?\d+(\.\d+)?$/, "Balance must be a plain decimal string, e.g. \"250000\" or \"-100.25\"")
  .describe("Balance as a decimal string; negative values are allowed.");

const nonNegativeAmountString = z
  .string()
  .regex(/^\d+(\.\d+)?$/, "Amount must be a plain decimal string, e.g. \"1250.50\"")
  .refine(
    (value) => compareDecimal(value, "1000000000000") <= 0,
    "Amount must be at least 0 and at most 1e12",
  )
  .describe("Non-negative amount as a decimal string; zero is allowed.");

const percentString = z
  .string()
  .regex(/^\d+(\.\d+)?$/, "Percent must be a plain decimal string, e.g. \"3.5\"")
  .refine((value) => compareDecimal(value, "100") <= 0, "Percent must be between 0 and 100")
  .describe("Percent as a decimal string, e.g. \"3.5\" for 3.5%.");

const dateString = z
  .string()
  .regex(DATE_RE, "Date must be YYYY-MM-DD")
  .refine((value) => {
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    );
  }, "Date must be a real calendar date")
  .describe("Calendar date YYYY-MM-DD. Omit for today (the user's local date).");

const idSchema = z.number().int().positive().describe("Numeric FinApp id.");

const accountType = z
  .enum(["card", "cash", "crypto", "other", "goal"])
  .describe("Account type: card, cash, crypto, other or goal.");

const currencySchema = z
  .string()
  .regex(/^[A-Z]{3,10}$/, "Currency is an uppercase code such as RUB, USD or EUR")
  .describe("Currency code, e.g. RUB.");

const operationKind = z
  .enum([
    "regular",
    "purchase",
    "cash_withdrawal",
    "fee",
    "interest_charge",
    "refund",
    "repayment",
    "principal_payment",
    "interest_payment",
  ])
  .describe("Movement kind for card-debt tracking; regular is the default.");

const postingStatus = z
  .enum(["posted", "pending"])
  .describe("Pending is a hold: it does not change the balance or the debt yet.");

function todayLocal() {
  const now = new Date();
  const pad = (part) => String(part).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function structuredOf(data) {
  if (Array.isArray(data)) return { items: data };
  if (data !== null && typeof data === "object") return data;
  return { result: data };
}

function okResult(data, summary) {
  const structuredContent = structuredOf(data);
  const json = JSON.stringify(structuredContent, null, 2);
  return {
    content: [{ type: "text", text: summary ? `${summary}\n\n${json}` : json }],
    structuredContent,
  };
}

function failResult(err) {
  if (err instanceof FinappApiError) {
    const structuredContent = { error: err.code, status: err.status, message: err.message };
    return {
      isError: true,
      content: [{ type: "text", text: `FinApp API error ${err.status} (${err.code}): ${err.message}` }],
      structuredContent,
    };
  }
  const message = err instanceof ToolInputError ? err.message : (err?.message ?? "Unexpected error");
  return {
    isError: true,
    content: [{ type: "text", text: message }],
    structuredContent: { error: "invalid_input", message },
  };
}

async function guard(fn) {
  try {
    return await fn();
  } catch (err) {
    return failResult(err);
  }
}

function exactMatch(rows, name) {
  const wanted = name.trim().toLowerCase();
  return rows.filter((row) => String(row.name ?? "").trim().toLowerCase() === wanted);
}

async function resolveAccount(client, input) {
  const accountId = input.accountId ?? input.account_id;
  const accountName = input.accountName ?? input.account_name;
  if (accountId !== undefined && accountId !== null) {
    const rows = await client.listAccounts();
    return rows.find((row) => row.id === accountId) ?? { id: accountId };
  }
  if (!accountName) {
    throw new ToolInputError("Pass account_id or account_name.");
  }
  const rows = await client.listAccounts();
  const matches = exactMatch(rows, accountName);
  if (matches.length === 0) {
    const available = rows.map((row) => `"${row.name}"`).join(", ") || "(none)";
    throw new ToolInputError(`Account "${accountName}" not found. Available accounts: ${available}`);
  }
  if (matches.length > 1) {
    const ids = matches.map((row) => `${row.id}:"${row.name}"`).join(", ");
    throw new ToolInputError(`Account name "${accountName}" is ambiguous: ${ids}. Pass account_id.`);
  }
  return matches[0];
}

async function resolveCategory(client, input, type) {
  const categoryId = input.categoryId ?? input.category_id;
  const categoryName = input.categoryName ?? input.category_name;
  if (categoryId !== undefined && categoryId !== null) return categoryId;
  if (!categoryName) return null;
  const rows = await client.listCategories(type);
  const matches = exactMatch(rows, categoryName);
  if (matches.length === 0) {
    const available = rows.map((row) => `"${row.name}"`).join(", ") || "(none)";
    throw new ToolInputError(
      `Category "${categoryName}" not found${type ? ` among ${type} categories` : ""}. Available: ${available}`,
    );
  }
  if (matches.length > 1) {
    const ids = matches.map((row) => `${row.id}:"${row.name}"`).join(", ");
    throw new ToolInputError(`Category name "${categoryName}" is ambiguous: ${ids}. Pass category_id.`);
  }
  return matches[0].id;
}

async function resolveTagIds(client, input) {
  const tagIds = input.tagIds ?? input.tag_ids;
  const tagNames = input.tagNames ?? input.tag_names;
  if (tagIds !== undefined) return tagIds;
  if (!tagNames || tagNames.length === 0) return undefined;
  const rows = await client.listTags();
  const ids = [];
  for (const name of tagNames) {
    const matches = exactMatch(rows, name);
    if (matches.length === 0) {
      const available = rows.map((row) => `"${row.name}"`).join(", ") || "(none)";
      throw new ToolInputError(`Tag "${name}" not found. Create it with create_tag first. Available: ${available}`);
    }
    ids.push(matches[0].id);
  }
  return ids;
}

function pickDefined(source, keys) {
  const out = {};
  for (const key of keys) {
    if (source[key] !== undefined) out[key] = source[key];
  }
  return out;
}

async function balanceAfter(client, accountId) {
  try {
    const rows = await client.listAccounts();
    const row = rows.find((account) => account.id === accountId);
    return row
      ? { account_id: row.id, account_name: row.name, balance: row.balance, currency: row.currency }
      : undefined;
  } catch {
    return undefined;
  }
}

async function findTransaction(client, id) {
  // The API has no GET-by-id for transactions; page through the list instead.
  const pageSize = 200;
  const maxPages = 25;
  for (let page = 0; page < maxPages; page += 1) {
    const result = await client.listTransactions({ limit: pageSize, offset: page * pageSize });
    const items = result?.items ?? [];
    const found = items.find((item) => item.id === id);
    if (found) return found;
    if (items.length === 0 || page * pageSize + items.length >= (result?.total ?? 0)) break;
  }
  throw new ToolInputError(
    `Transaction ${id} not found in the listed transactions. Call list_transactions to check the id.`,
  );
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true };
const CREATE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };
const UPDATE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true };
const DELETE_TOOL = { readOnlyHint: false, destructiveHint: true, idempotentHint: true };

export function registerFinappTools(server, client) {
  const tool = (name, config, handler) => {
    server.registerTool(name, config, async (args) => guard(() => handler(args ?? {})));
  };

  tool(
    "finapp_me",
    {
      title: "Current FinApp user",
      description: "Returns the profile of the API-token owner, including the base currency.",
      annotations: READ_ONLY,
    },
    async () => okResult(await client.me()),
  );

  tool(
    "list_accounts",
    {
      title: "List accounts",
      description:
        "Lists the user's accounts (own and shared) with ids, types, currencies and current balances. Call this first to resolve account names to ids.",
      annotations: READ_ONLY,
    },
    async () => okResult(await client.listAccounts()),
  );

  tool(
    "list_categories",
    {
      title: "List categories",
      description: "Lists global income/expense categories. Optionally filter by type.",
      inputSchema: z.object({
        type: z.enum(["income", "expense"]).optional().describe("Only return categories of this type."),
      }),
      annotations: READ_ONLY,
    },
    async ({ type }) => okResult(await client.listCategories(type)),
  );

  tool(
    "list_tags",
    {
      title: "List tags",
      description: "Lists all tags with usage counts.",
      annotations: READ_ONLY,
    },
    async () => okResult(await client.listTags()),
  );

  tool(
    "list_transactions",
    {
      title: "List transactions",
      description:
        "Lists transactions newest first, with account/category names and tags. Filters mirror the API; account_name/category_name are resolved to ids by the tool.",
      inputSchema: z.object({
        account_id: idSchema.optional(),
        account_name: z.string().min(1).optional(),
        category_id: idSchema.optional(),
        category_name: z.string().min(1).optional(),
        type: z.enum(["income", "expense", "transfer"]).optional(),
        from: dateString.optional(),
        to: dateString.optional(),
        search: z.string().min(1).optional().describe("Substring match on the note."),
        tag_id: idSchema.optional(),
        limit: z.number().int().min(1).max(200).default(50),
        offset: z.number().int().min(0).default(0),
      }),
      annotations: READ_ONLY,
    },
    async (args) => {
      const accountId = args.account_name
        ? (await resolveAccount(client, { accountName: args.account_name })).id
        : args.account_id;
      const categoryId = args.category_name
        ? await resolveCategory(client, { categoryName: args.category_name }, args.type)
        : args.category_id;
      return okResult(
        await client.listTransactions({
          account_id: accountId,
          category_id: categoryId,
          type: args.type,
          from: args.from,
          to: args.to,
          search: args.search,
          tag_id: args.tag_id,
          limit: args.limit,
          offset: args.offset,
        }),
      );
    },
  );

  tool(
    "get_transaction",
    {
      title: "Get transaction by id",
      description:
        "Returns one transaction (with tags) by id. The API has no GET-by-id, so the tool pages through the list; call list_transactions directly when filtering anyway.",
      inputSchema: z.object({ id: idSchema }),
      annotations: READ_ONLY,
    },
    async ({ id }) => okResult(await findTransaction(client, id)),
  );

  tool(
    "spending_summary",
    {
      title: "Income/expense summary",
      description:
        "Returns total income, expense and transfer sums plus the net for a period, converted to base_currency (the API defaults to USD when omitted, so pass the user's currency explicitly).",
      inputSchema: z.object({
        from: dateString.optional(),
        to: dateString.optional(),
        base_currency: currencySchema.optional(),
        account_id: idSchema.optional(),
        account_name: z.string().min(1).optional(),
      }),
      annotations: READ_ONLY,
    },
    async (args) => {
      const accountId = args.account_name
        ? (await resolveAccount(client, { accountName: args.account_name })).id
        : args.account_id;
      return okResult(
        await client.summary({
          from: args.from,
          to: args.to,
          base_currency: args.base_currency,
          account_id: accountId,
        }),
      );
    },
  );

  tool(
    "create_account",
    {
      title: "Create account",
      description:
        "Creates an account. balance is the real current balance (opening balance), not a transaction; omit it for 0.",
      inputSchema: z.object({
        name: z.string().min(1),
        type: accountType,
        currency: currencySchema,
        balance: signedAmountString.optional(),
        target_amount: amountString.optional().describe("Savings target; meaningful for goal accounts."),
        color: z.string().nullable().optional(),
        icon: z.string().nullable().optional(),
      }),
      annotations: CREATE,
    },
    async (args) => {
      const body = {
        name: args.name,
        type: args.type,
        currency: args.currency,
        balance: args.balance !== undefined ? toApiNumber(args.balance) : undefined,
        target_amount: args.target_amount !== undefined ? toApiNumber(args.target_amount) : undefined,
        color: args.color ?? null,
        icon: args.icon ?? null,
      };
      const created = await client.createAccount(body);
      return okResult(created, `Created account "${created.name}" (${created.currency}), balance ${created.balance}.`);
    },
  );

  tool(
    "update_account",
    {
      title: "Update account",
      description:
        "Partially updates an account; only the sent fields change. Setting balance directly rewrites the stored balance without a transaction — prefer fixing transactions when the balance should stay explainable.",
      inputSchema: z.object({
        id: idSchema,
        name: z.string().min(1).optional(),
        type: accountType.optional(),
        currency: currencySchema.optional(),
        balance: signedAmountString.optional(),
        target_amount: signedAmountString.optional(),
        color: z.string().nullable().optional(),
        icon: z.string().nullable().optional(),
        is_archived: z.boolean().optional(),
      }),
      annotations: UPDATE,
    },
    async ({ id, balance, target_amount, ...rest }) => {
      const body = { ...rest };
      if (balance !== undefined) body.balance = toApiNumber(balance);
      if (target_amount !== undefined) body.target_amount = toApiNumber(target_amount);
      const updated = await client.updateAccount(id, body);
      return okResult(updated, `Updated account "${updated.name}", balance ${updated.balance} ${updated.currency}.`);
    },
  );

  tool(
    "delete_account",
    {
      title: "Delete account",
      description:
        "Deletes the account together with all its transactions and reverses its transfer legs on counterpart accounts. Destructive and hard to undo.",
      inputSchema: z.object({ id: idSchema }),
      annotations: DELETE_TOOL,
    },
    async ({ id }) => {
      await client.deleteAccount(id);
      return okResult({ deleted_account_id: id }, `Deleted account ${id} with its transactions.`);
    },
  );

  tool(
    "create_category",
    {
      title: "Create category",
      description: "Creates a global income or expense category (visible to every user of the instance).",
      inputSchema: z.object({
        name: z.string().min(1),
        type: z.enum(["income", "expense"]),
        parent_id: idSchema.nullable().optional(),
        color: z.string().nullable().optional(),
        icon: z.string().nullable().optional(),
      }),
      annotations: CREATE,
    },
    async (args) => {
      const created = await client.createCategory({
        name: args.name,
        type: args.type,
        parent_id: args.parent_id ?? null,
        color: args.color ?? null,
        icon: args.icon ?? null,
      });
      return okResult(created, `Created ${created.type} category "${created.name}".`);
    },
  );

  tool(
    "update_category",
    {
      title: "Update category",
      description:
        "Updates a category (admin only in the API). The API replaces the whole row, so the tool merges the patch over the current category fetched from list_categories.",
      inputSchema: z.object({
        id: idSchema,
        name: z.string().min(1).optional(),
        type: z.enum(["income", "expense"]).optional(),
        parent_id: idSchema.nullable().optional(),
        color: z.string().nullable().optional(),
        icon: z.string().nullable().optional(),
      }),
      annotations: UPDATE,
    },
    async ({ id, ...patch }) => {
      const rows = await client.listCategories();
      const current = rows.find((row) => row.id === id);
      if (!current) throw new ToolInputError(`Category ${id} not found. Call list_categories to check the id.`);
      const body = {
        name: patch.name ?? current.name,
        type: patch.type ?? current.type,
        color: patch.color !== undefined ? patch.color : current.color,
        icon: patch.icon !== undefined ? patch.icon : current.icon,
        parent_id: patch.parent_id !== undefined ? patch.parent_id : current.parent_id,
      };
      const updated = await client.updateCategory(id, body);
      return okResult(updated, `Updated category "${updated.name}".`);
    },
  );

  tool(
    "delete_category",
    {
      title: "Delete category",
      description:
        "Deletes a category (admin only in the API). Transactions keep their amounts; their category link is cleared, and budgets on the category are removed.",
      inputSchema: z.object({ id: idSchema }),
      annotations: DELETE_TOOL,
    },
    async ({ id }) => {
      await client.deleteCategory(id);
      return okResult({ deleted_category_id: id }, `Deleted category ${id}.`);
    },
  );

  tool(
    "create_tag",
    {
      title: "Create tag",
      description: "Creates a global tag that can be attached to transactions.",
      inputSchema: z.object({
        name: z.string().min(1),
        color: z.string().nullable().optional(),
      }),
      annotations: CREATE,
    },
    async (args) => {
      const created = await client.createTag({ name: args.name, color: args.color ?? null });
      return okResult(created, `Created tag "${created.name}".`);
    },
  );

  tool(
    "update_tag",
    {
      title: "Update tag",
      description:
        "Updates a tag (admin only in the API). The API replaces the whole row, so the tool merges over the current tag.",
      inputSchema: z.object({
        id: idSchema,
        name: z.string().min(1).optional(),
        color: z.string().nullable().optional(),
      }),
      annotations: UPDATE,
    },
    async ({ id, ...patch }) => {
      const rows = await client.listTags();
      const current = rows.find((row) => row.id === id);
      if (!current) throw new ToolInputError(`Tag ${id} not found. Call list_tags to check the id.`);
      const updated = await client.updateTag(id, {
        name: patch.name ?? current.name,
        color: patch.color !== undefined ? patch.color : current.color,
      });
      return okResult(updated, `Updated tag "${updated.name}".`);
    },
  );

  tool(
    "delete_tag",
    {
      title: "Delete tag",
      description: "Deletes a tag (admin only in the API) from every transaction.",
      inputSchema: z.object({ id: idSchema }),
      annotations: DELETE_TOOL,
    },
    async ({ id }) => {
      await client.deleteTag(id);
      return okResult({ deleted_tag_id: id }, `Deleted tag ${id}.`);
    },
  );

  tool(
    "create_transaction",
    {
      title: "Record income or expense",
      description:
        "Records one income or expense on an account and updates its balance. Not idempotent: before retrying after a doubtful failure, check list_transactions for the same amount/date/note instead of creating a duplicate.",
      inputSchema: z.object({
        account_id: idSchema.optional(),
        account_name: z.string().min(1).optional(),
        type: z.enum(["income", "expense"]),
        amount: amountString,
        category_id: idSchema.nullable().optional(),
        category_name: z.string().min(1).optional(),
        date: dateString.optional(),
        note: z.string().nullable().optional(),
        tag_ids: z.array(idSchema).optional(),
        tag_names: z.array(z.string().min(1)).optional(),
        operation_kind: operationKind.optional(),
        posting_date: dateString.nullable().optional(),
        posting_status: postingStatus.optional(),
      }),
      annotations: CREATE,
    },
    async (args) => {
      const account = await resolveAccount(client, args);
      const categoryId =
        args.category_id !== undefined && args.category_id !== null
          ? args.category_id
          : await resolveCategory(client, args, args.type);
      const tagIds = await resolveTagIds(client, args);
      const created = await client.createTransaction({
        account_id: account.id,
        category_id: categoryId ?? null,
        amount: toApiNumber(args.amount),
        type: args.type,
        date: args.date ?? todayLocal(),
        note: args.note ?? null,
        tags: tagIds,
        operation_kind: args.operation_kind,
        posting_date: args.posting_date ?? null,
        posting_status: args.posting_status,
      });
      const balance = await balanceAfter(client, account.id);
      return okResult(
        balance ? { ...created, balance_after: balance } : created,
        `Recorded ${args.type} ${args.amount} on "${account.name ?? account.id}"` +
          (balance ? `; balance now ${balance.balance} ${balance.currency}` : "") +
          ".",
      );
    },
  );

  tool(
    "transfer_between_accounts",
    {
      title: "Transfer between accounts",
      description:
        "Moves money between two accounts (the API creates the paired leg and converts the amount when currencies differ, if an exchange rate exists).",
      inputSchema: z.object({
        from_account_id: idSchema.optional(),
        from_account_name: z.string().min(1).optional(),
        to_account_id: idSchema.optional(),
        to_account_name: z.string().min(1).optional(),
        amount: amountString,
        date: dateString.optional(),
        note: z.string().nullable().optional(),
        operation_kind: operationKind.optional(),
        posting_date: dateString.nullable().optional(),
      }),
      annotations: CREATE,
    },
    async (args) => {
      const from = await resolveAccount(client, {
        accountId: args.from_account_id,
        accountName: args.from_account_name,
      });
      const to = await resolveAccount(client, {
        accountId: args.to_account_id,
        accountName: args.to_account_name,
      });
      if (from.id === to.id) throw new ToolInputError("Source and target accounts must differ.");
      const created = await client.createTransaction({
        account_id: from.id,
        amount: toApiNumber(args.amount),
        type: "transfer",
        date: args.date ?? todayLocal(),
        note: args.note ?? null,
        transfer_to_account_id: to.id,
        operation_kind: args.operation_kind,
        posting_date: args.posting_date ?? null,
      });
      const rows = await client.listAccounts().catch(() => []);
      const pick = (account) => {
        const row = rows.find((item) => item.id === account.id);
        return row
          ? { account_id: row.id, account_name: row.name, balance: row.balance, currency: row.currency }
          : undefined;
      };
      return okResult(
        { ...created, balance_after: { from: pick(from), to: pick(to) } },
        `Transferred ${args.amount} from "${from.name ?? from.id}" to "${to.name ?? to.id}".`,
      );
    },
  );

  tool(
    "create_split_transaction",
    {
      title: "Record a split expense/income",
      description:
        "Records one transaction split across categories (e.g. a receipt: groceries 2000, household 1000). The split amounts must sum exactly to the total amount. Split rows cannot be edited or deleted individually in the API.",
      inputSchema: z.object({
        account_id: idSchema.optional(),
        account_name: z.string().min(1).optional(),
        type: z.enum(["income", "expense"]),
        amount: amountString,
        date: dateString.optional(),
        note: z.string().nullable().optional(),
        splits: z
          .array(
            z.object({
              category_id: idSchema.optional(),
              category_name: z.string().min(1).optional(),
              amount: amountString,
              note: z.string().nullable().optional(),
            }),
          )
          .min(1),
        operation_kind: operationKind.optional(),
        posting_date: dateString.nullable().optional(),
        posting_status: postingStatus.optional(),
      }),
      annotations: CREATE,
    },
    async (args) => {
      if (!decimalSumEquals(args.splits.map((split) => split.amount), args.amount)) {
        throw new ToolInputError(
          `Split amounts (${args.splits.map((split) => split.amount).join(" + ")}) do not sum to ${args.amount}.`,
        );
      }
      const account = await resolveAccount(client, args);
      const splits = [];
      for (const split of args.splits) {
        splits.push({
          category_id: await resolveCategory(client, split, args.type),
          amount: toApiNumber(split.amount),
          note: split.note ?? undefined,
        });
      }
      const created = await client.createTransaction({
        account_id: account.id,
        amount: toApiNumber(args.amount),
        type: args.type,
        date: args.date ?? todayLocal(),
        note: args.note ?? null,
        splits,
        operation_kind: args.operation_kind,
        posting_date: args.posting_date ?? null,
        posting_status: args.posting_status,
      });
      const balance = await balanceAfter(client, account.id);
      return okResult(
        balance ? { ...created, balance_after: balance } : created,
        `Recorded split ${args.type} ${args.amount} on "${account.name ?? account.id}"` +
          (balance ? `; balance now ${balance.balance} ${balance.currency}` : "") +
          ".",
      );
    },
  );

  tool(
    "update_transaction",
    {
      title: "Update transaction",
      description:
        "Edits a transaction. The API replaces the whole row and rewrites balance effects (including transfer legs), so the tool fetches the current row, merges the patch over it and sends the full object. Split parents/children and paired transfer legs are rejected by the API.",
      inputSchema: z.object({
        id: idSchema,
        account_id: idSchema.optional(),
        account_name: z.string().min(1).optional(),
        type: z.enum(["income", "expense", "transfer"]).optional(),
        amount: amountString.optional(),
        category_id: idSchema.nullable().optional(),
        category_name: z.string().min(1).optional(),
        date: dateString.optional(),
        note: z.string().nullable().optional(),
        transfer_to_account_id: idSchema.nullable().optional(),
        transfer_to_account_name: z.string().min(1).optional(),
        tag_ids: z.array(idSchema).optional(),
        tag_names: z.array(z.string().min(1)).optional(),
        operation_kind: operationKind.optional(),
        posting_date: dateString.nullable().optional(),
        posting_status: postingStatus.optional(),
      }),
      annotations: UPDATE,
    },
    async (args) => {
      const current = await findTransaction(client, args.id);
      const newType = args.type ?? current.type;
      const account =
        args.account_id !== undefined || args.account_name
          ? await resolveAccount(client, args)
          : await resolveAccount(client, { accountId: current.account_id });

      let transferToAccountId = null;
      if (newType === "transfer") {
        if (args.transfer_to_account_id !== undefined || args.transfer_to_account_name) {
          transferToAccountId = (
            await resolveAccount(client, {
              accountId: args.transfer_to_account_id ?? undefined,
              accountName: args.transfer_to_account_name,
            })
          ).id;
        } else {
          transferToAccountId = current.transfer_to_account_id ?? null;
        }
        if (!transferToAccountId) {
          throw new ToolInputError("A transfer needs transfer_to_account_id or transfer_to_account_name.");
        }
        if (transferToAccountId === account.id) {
          throw new ToolInputError("Transfer target must differ from the source account.");
        }
      }

      let categoryId = current.category_id ?? null;
      if (args.category_id !== undefined) categoryId = args.category_id;
      else if (args.category_name) {
        categoryId = await resolveCategory(client, args, newType === "transfer" ? undefined : newType);
      }

      let tagIds;
      if (args.tag_ids !== undefined || args.tag_names !== undefined) {
        tagIds = await resolveTagIds(client, args);
      } else {
        tagIds = (current.tags ?? []).map((tag) => tag.id);
      }

      const amount = args.amount ?? String(current.amount);
      if (!isDecimalString(amount) || !isValidApiAmount(amount)) {
        throw new ToolInputError(`Current amount "${amount}" cannot be reused as a valid API amount.`);
      }

      const updated = await client.updateTransaction(args.id, {
        account_id: account.id,
        category_id: categoryId,
        amount: toApiNumber(amount),
        type: newType,
        date: args.date ?? current.date,
        note: args.note !== undefined ? args.note : current.note,
        transfer_to_account_id: transferToAccountId,
        tags: tagIds,
        operation_kind: args.operation_kind ?? current.operation_kind ?? "regular",
        posting_date:
          args.posting_date !== undefined ? args.posting_date : (current.posting_date ?? null),
        posting_status: args.posting_status ?? current.posting_status ?? "posted",
      });
      const balance = await balanceAfter(client, account.id);
      return okResult(
        balance ? { ...updated, balance_after: balance } : updated,
        `Updated transaction ${args.id}` +
          (balance ? `; balance of "${balance.account_name}" now ${balance.balance} ${balance.currency}` : "") +
          ".",
      );
    },
  );

  tool(
    "delete_transaction",
    {
      title: "Delete transaction",
      description:
        "Deletes a transaction and reverts its balance effect (and the paired leg for transfers). Split children and paired transfer legs are rejected by the API — delete the parent/transfer instead.",
      inputSchema: z.object({ id: idSchema }),
      annotations: DELETE_TOOL,
    },
    async ({ id }) => {
      const current = await findTransaction(client, id);
      await client.deleteTransaction(id);
      const balance = await balanceAfter(client, current.account_id);
      return okResult(
        balance
          ? { deleted_transaction_id: id, account_balance_after: balance }
          : { deleted_transaction_id: id },
        `Deleted transaction ${id}` +
          (balance ? `; balance of "${balance.account_name}" now ${balance.balance} ${balance.currency}` : "") +
          ".",
      );
    },
  );

  const cardAccountRef = {
    account_id: idSchema.optional(),
    account_name: z.string().min(1).optional(),
  };

  tool(
    "get_card_terms",
    {
      title: "Get credit card terms",
      description:
        "Returns the contract terms stored for a card account (credit limit, grace days, statement/payment days, minimum-payment rule, rates), or an empty result when no terms are set yet.",
      inputSchema: z.object({ ...cardAccountRef }),
      annotations: READ_ONLY,
    },
    async (args) => {
      const account = await resolveAccount(client, args);
      const terms = await client.getCardTerms(account.id);
      return terms
        ? okResult(terms)
        : okResult(
            { account_id: account.id, terms: null },
            `No card terms are set for "${account.name ?? account.id}".`,
          );
    },
  );

  tool(
    "set_card_terms",
    {
      title: "Set credit card terms",
      description:
        "Replaces the whole terms row for a card account (upsert). Omitted optional fields are cleared back to defaults: pass every field that should stay. Rates are in basis points (1% = 100 bps).",
      inputSchema: z.object({
        ...cardAccountRef,
        credit_limit: nonNegativeAmountString.describe("Credit limit as a decimal string."),
        grace_days: z.number().int().min(0).max(365).optional(),
        statement_day: z.number().int().min(1).max(28).nullable().optional(),
        payment_day: z.number().int().min(1).max(28).nullable().optional(),
        min_payment_percent: percentString.nullable().optional(),
        min_payment_floor: nonNegativeAmountString.nullable().optional(),
        purchase_rate_bps: z.number().int().min(0).max(100000).nullable().optional(),
        cash_rate_bps: z.number().int().min(0).max(100000).nullable().optional(),
        day_count: z.enum(["actual365", "actualActual"]).optional(),
        rounding: z.enum(["half_up", "down", "up"]).optional(),
        payment_priority: z
          .enum(["fees_interest_principal", "interest_principal_fees", "principal_interest_fees"])
          .optional(),
        note: z.string().nullable().optional(),
      }),
      annotations: UPDATE,
    },
    async (args) => {
      const account = await resolveAccount(client, args);
      const body = pickDefined(args, [
        "grace_days",
        "statement_day",
        "payment_day",
        "purchase_rate_bps",
        "cash_rate_bps",
        "day_count",
        "rounding",
        "payment_priority",
        "note",
      ]);
      body.credit_limit = toApiNumber(args.credit_limit);
      if (args.min_payment_percent !== undefined && args.min_payment_percent !== null) {
        body.min_payment_percent = toApiNumber(args.min_payment_percent);
      } else if (args.min_payment_percent === null) body.min_payment_percent = null;
      if (args.min_payment_floor !== undefined && args.min_payment_floor !== null) {
        body.min_payment_floor = toApiNumber(args.min_payment_floor);
      } else if (args.min_payment_floor === null) body.min_payment_floor = null;
      const saved = await client.setCardTerms(account.id, body);
      return okResult(
        saved,
        `Set card terms for "${account.name ?? account.id}": limit ${saved.credit_limit}, grace ${saved.grace_days} days.`,
      );
    },
  );

  tool(
    "delete_card_terms",
    {
      title: "Delete credit card terms",
      description: "Removes the stored contract terms for a card account.",
      inputSchema: z.object({ ...cardAccountRef }),
      annotations: DELETE_TOOL,
    },
    async (args) => {
      const account = await resolveAccount(client, args);
      await client.deleteCardTerms(account.id);
      return okResult(
        { deleted_card_terms_account_id: account.id },
        `Deleted card terms for "${account.name ?? account.id}".`,
      );
    },
  );

  tool(
    "list_card_statements",
    {
      title: "List card statements",
      description:
        "Lists bank statement snapshots for a card account, newest period first: opening/closing debt, interest and fees charged, minimum payment, grace amount and due date.",
      inputSchema: z.object({ ...cardAccountRef }),
      annotations: READ_ONLY,
    },
    async (args) => {
      const account = await resolveAccount(client, args);
      return okResult(await client.listCardStatements(account.id));
    },
  );

  const statementFields = [
    "period_start",
    "period_end",
    "opening_debt",
    "closing_debt",
    "interest_charged",
    "fees_charged",
    "min_payment",
    "grace_due_amount",
    "due_date",
    "source",
    "note",
  ];
  const statementMoneyFields = [
    "opening_debt",
    "closing_debt",
    "interest_charged",
    "fees_charged",
    "min_payment",
    "grace_due_amount",
  ];
  const toStatementBody = (args) => {
    const body = pickDefined(args, statementFields);
    for (const field of statementMoneyFields) {
      if (body[field] !== undefined && body[field] !== null) body[field] = toApiNumber(body[field]);
    }
    return body;
  };

  tool(
    "create_card_statement",
    {
      title: "Record card statement",
      description:
        "Records one bank statement snapshot for a card account. Debts are signed amounts owed (negative only on overpayment); periods must not overlap an existing statement, which the API rejects with a conflict error.",
      inputSchema: z.object({
        ...cardAccountRef,
        period_start: dateString,
        period_end: dateString,
        opening_debt: signedAmountString.optional(),
        closing_debt: signedAmountString.optional(),
        interest_charged: nonNegativeAmountString.optional(),
        fees_charged: nonNegativeAmountString.optional(),
        min_payment: nonNegativeAmountString.nullable().optional(),
        grace_due_amount: nonNegativeAmountString.nullable().optional(),
        due_date: dateString.nullable().optional(),
        source: z.enum(["manual", "import"]).optional(),
        note: z.string().nullable().optional(),
      }),
      annotations: CREATE,
    },
    async (args) => {
      const account = await resolveAccount(client, args);
      const created = await client.createCardStatement(account.id, toStatementBody(args));
      return okResult(
        created,
        `Recorded statement ${created.period_start}..${created.period_end} for "${account.name ?? account.id}": closing debt ${created.closing_debt}` +
          (created.due_date ? `, due ${created.due_date}` : "") +
          ".",
      );
    },
  );

  tool(
    "update_card_statement",
    {
      title: "Update card statement",
      description:
        "Patches one statement snapshot; only the sent fields change (the API merges over the stored row and re-checks period overlap).",
      inputSchema: z.object({
        ...cardAccountRef,
        statement_id: idSchema,
        period_start: dateString.optional(),
        period_end: dateString.optional(),
        opening_debt: signedAmountString.optional(),
        closing_debt: signedAmountString.optional(),
        interest_charged: nonNegativeAmountString.optional(),
        fees_charged: nonNegativeAmountString.optional(),
        min_payment: nonNegativeAmountString.nullable().optional(),
        grace_due_amount: nonNegativeAmountString.nullable().optional(),
        due_date: dateString.nullable().optional(),
        source: z.enum(["manual", "import"]).optional(),
        note: z.string().nullable().optional(),
      }),
      annotations: UPDATE,
    },
    async (args) => {
      const account = await resolveAccount(client, args);
      const updated = await client.updateCardStatement(
        account.id,
        args.statement_id,
        toStatementBody(args),
      );
      return okResult(
        updated,
        `Updated statement ${updated.period_start}..${updated.period_end} for "${account.name ?? account.id}".`,
      );
    },
  );

  tool(
    "delete_card_statement",
    {
      title: "Delete card statement",
      description: "Removes one bank statement snapshot from a card account.",
      inputSchema: z.object({ ...cardAccountRef, statement_id: idSchema }),
      annotations: DELETE_TOOL,
    },
    async (args) => {
      const account = await resolveAccount(client, args);
      await client.deleteCardStatement(account.id, args.statement_id);
      return okResult(
        {
          deleted_card_statement_id: args.statement_id,
          account_id: account.id,
        },
        `Deleted statement ${args.statement_id} from "${account.name ?? account.id}".`,
      );
    },
  );

  tool(
    "get_card_debt",
    {
      title: "Get credit card debt snapshot",
      description:
        "Calculates the current card debt from the last statement anchor plus posted movements after it, the pending holds, the available limit, the next due payment and an interest estimate from the stored terms. as_of defaults to today.",
      inputSchema: z.object({
        ...cardAccountRef,
        as_of: dateString.optional(),
      }),
      annotations: READ_ONLY,
    },
    async (args) => {
      const account = await resolveAccount(client, args);
      const snapshot = await client.getCardDebt(account.id, args.as_of);
      return okResult(
        snapshot,
        `Card debt for "${account.name ?? account.id}" at ${snapshot.as_of}: ${snapshot.total_debt}` +
          (snapshot.available_limit ? ` available ${snapshot.available_limit}` : "") +
          (snapshot.next_payment ? `; next due ${snapshot.next_payment.due_date}` : "") +
          ".",
      );
    },
  );

  tool(
    "reconcile_card_statement",
    {
      title: "Reconcile card statement",
      description:
        "Compares one statement's closing debt, interest and fees with what the ledger movements explain. Status is matched, rounding (within one kopeck), or discrepancy.",
      inputSchema: z.object({ ...cardAccountRef, statement_id: idSchema }),
      annotations: READ_ONLY,
    },
    async (args) => {
      const account = await resolveAccount(client, args);
      const result = await client.reconcileCardStatement(account.id, args.statement_id);
      return okResult(
        result,
        `Statement ${args.statement_id} reconciliation: ${result.status}, variance ${result.variance}.`,
      );
    },
  );

  tool(
    "list_debts",
    {
      title: "List debts",
      description:
        "Lists debts (loans and IOUs) visible to the user, with amounts and statuses. Use it to resolve debt ids for loan tools.",
      annotations: READ_ONLY,
    },
    async () => okResult(await client.listDebts()),
  );

  const loanTermsFields = [
    "annual_rate_bps",
    "term_months",
    "payment_type",
    "start_date",
    "first_payment_date",
    "day_count",
    "rounding",
    "note",
  ];

  tool(
    "get_loan_terms",
    {
      title: "Get loan terms",
      description:
        "Returns the stored loan terms for a debt (rate in basis points, term, payment type, start and first payment dates, contract payment), or an empty result when unset.",
      inputSchema: z.object({ debt_id: idSchema }),
      annotations: READ_ONLY,
    },
    async ({ debt_id }) => {
      const terms = await client.getLoanTerms(debt_id);
      return terms
        ? okResult(terms)
        : okResult(
            { debt_id, terms: null },
            `No loan terms are set for debt ${debt_id}.`,
          );
    },
  );

  tool(
    "set_loan_terms",
    {
      title: "Set loan terms",
      description:
        "Replaces the whole loan terms row for a debt (upsert). annual_rate_bps is in basis points (1% = 100 bps). Generate the schedule afterwards with generate_loan_schedule.",
      inputSchema: z.object({
        debt_id: idSchema,
        annual_rate_bps: z.number().int().min(0).max(100000),
        term_months: z.number().int().min(1).max(600),
        payment_type: z.enum(["annuity", "differentiated"]).optional(),
        start_date: dateString,
        first_payment_date: dateString,
        contract_payment: nonNegativeAmountString.nullable().optional(),
        day_count: z.enum(["actual365", "actualActual"]).optional(),
        rounding: z.enum(["half_up", "down", "up"]).optional(),
        note: z.string().nullable().optional(),
      }),
      annotations: UPDATE,
    },
    async (args) => {
      const body = pickDefined(args, loanTermsFields);
      if (args.contract_payment !== undefined && args.contract_payment !== null) {
        body.contract_payment = toApiNumber(args.contract_payment);
      } else if (args.contract_payment === null) body.contract_payment = null;
      const saved = await client.setLoanTerms(args.debt_id, body);
      return okResult(
        saved,
        `Set loan terms for debt ${args.debt_id}: ${saved.annual_rate_bps} bps over ${saved.term_months} months (${saved.payment_type}).`,
      );
    },
  );

  tool(
    "delete_loan_terms",
    {
      title: "Delete loan terms",
      description: "Removes the stored loan terms and their generated schedule for a debt.",
      inputSchema: z.object({ debt_id: idSchema }),
      annotations: DELETE_TOOL,
    },
    async ({ debt_id }) => {
      await client.deleteLoanTerms(debt_id);
      return okResult(
        { deleted_loan_terms_debt_id: debt_id },
        `Deleted loan terms for debt ${debt_id}.`,
      );
    },
  );

  tool(
    "list_loan_schedule",
    {
      title: "Get loan schedule",
      description:
        "Returns the stored repayment schedule for a debt (amount, principal and interest parts, balance after each row), or a generated projection from the terms when nothing is stored yet.",
      inputSchema: z.object({ debt_id: idSchema }),
      annotations: READ_ONLY,
    },
    async ({ debt_id }) => okResult(await client.getLoanSchedule(debt_id)),
  );

  tool(
    "generate_loan_schedule",
    {
      title: "Generate loan schedule",
      description:
        "Generates the repayment schedule from the stored terms and the debt principal. Preview only unless apply=true stores the rows (replacing any previous schedule).",
      inputSchema: z.object({
        debt_id: idSchema,
        apply: z.boolean().optional().describe("Store the generated rows. Default false (preview)."),
      }),
      annotations: UPDATE,
    },
    async ({ debt_id, apply }) => {
      const result = await client.generateLoanSchedule(debt_id, apply ?? false);
      return okResult(
        result,
        `Loan schedule for debt ${debt_id} (${result.source}): total interest ${result.total_interest}, ${result.rows.length} payments.`,
      );
    },
  );

  tool(
    "early_repay_loan",
    {
      title: "Early loan repayment",
      description:
        "Recalculates the remaining schedule after an extra repayment: settled interest first, then principal. mode reduce_term keeps the payment amount, reduce_payment keeps the remaining term. Preview only unless apply=true stores the recalculated rows.",
      inputSchema: z.object({
        debt_id: idSchema,
        date: dateString,
        amount: nonNegativeAmountString.refine(
          (value) => compareDecimal(value, "0") > 0,
          "Amount must be greater than 0",
        ),
        mode: z.enum(["reduce_term", "reduce_payment"]),
        paid_through_position: z.number().int().min(1).optional(),
        apply: z.boolean().optional().describe("Store the recalculated schedule. Default false (preview)."),
      }),
      annotations: UPDATE,
    },
    async (args) => {
      const result = await client.earlyRepayLoan(args.debt_id, {
        date: args.date,
        amount: toApiNumber(args.amount),
        mode: args.mode,
        apply: args.apply ?? false,
        paid_through_position: args.paid_through_position,
      });
      return okResult(
        result,
        `Early repayment for debt ${args.debt_id}: interest ${result.interest_paid}, principal ${result.principal_paid}, ${result.rows.length} payments remain` +
          (result.applied ? " (stored)" : " (preview)") +
          ".",
      );
    },
  );
}
