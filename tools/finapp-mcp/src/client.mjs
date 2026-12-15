/**
 * FinApp MCP — thin client over the existing FinApp HTTP API.
 *
 * The template rule this file carries to other projects (familee next): tools
 * never touch the database and never reimplement domain logic. They call the
 * application's own API with the caller's credentials, so balances, transfer
 * legs, visibility/sharing checks, rules and notifications all behave exactly
 * as in the web UI. When the MCP endpoint later moves inside the Next app, only
 * this class changes (cookie session instead of a Bearer token) — tool
 * signatures stay the same.
 */

/** An HTTP error from the FinApp API, without response bodies or secrets. */
export class FinappApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = "FinappApiError";
    this.status = status;
    this.code = code;
  }
}

function originOf(baseUrl) {
  try {
    return new URL(baseUrl).origin;
  } catch {
    return "the configured FinApp origin";
  }
}

export class FinappClient {
  constructor({ baseUrl, token, fetchFn = globalThis.fetch, timeoutMs = 30000 } = {}) {
    if (!baseUrl) throw new TypeError("FINAPP_URL is required");
    if (!token) throw new TypeError("FINAPP_TOKEN is required");
    this.baseUrl = String(baseUrl).replace(/\/+$/, "");
    this.token = token;
    this.fetchFn = fetchFn;
    this.timeoutMs = timeoutMs;
  }

  async request(method, path, { query, body } = {}) {
    const url = new URL(`${this.baseUrl}${path}`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== null && value !== "") {
          url.searchParams.set(key, String(value));
        }
      }
    }
    const headers = { authorization: `Bearer ${this.token}`, accept: "application/json" };
    const init = { method, headers, signal: AbortSignal.timeout(this.timeoutMs) };
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      init.body = JSON.stringify(body);
    }

    let response;
    try {
      response = await this.fetchFn(url, init);
    } catch (err) {
      throw new FinappApiError(
        0,
        "network_error",
        `Could not reach FinApp at ${originOf(this.baseUrl)}: ${err?.message ?? "network error"}`,
      );
    }

    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    if (!response.ok) {
      throw new FinappApiError(
        response.status,
        data?.error ?? "http_error",
        data?.message ?? `FinApp API returned ${response.status}`,
      );
    }
    return data;
  }

  me() {
    return this.request("GET", "/api/v1/users/me");
  }

  listAccounts() {
    return this.request("GET", "/api/v1/accounts");
  }

  createAccount(body) {
    return this.request("POST", "/api/v1/accounts", { body });
  }

  updateAccount(id, body) {
    return this.request("PUT", `/api/v1/accounts/${id}`, { body });
  }

  deleteAccount(id) {
    return this.request("DELETE", `/api/v1/accounts/${id}`);
  }

  listCategories(type) {
    return this.request("GET", "/api/v1/categories", { query: { type } });
  }

  createCategory(body) {
    return this.request("POST", "/api/v1/categories", { body });
  }

  updateCategory(id, body) {
    return this.request("PUT", `/api/v1/categories/${id}`, { body });
  }

  deleteCategory(id) {
    return this.request("DELETE", `/api/v1/categories/${id}`);
  }

  listTransactions(params = {}) {
    return this.request("GET", "/api/v1/transactions", { query: params });
  }

  createTransaction(body) {
    return this.request("POST", "/api/v1/transactions", { body });
  }

  updateTransaction(id, body) {
    return this.request("PUT", `/api/v1/transactions/${id}`, { body });
  }

  deleteTransaction(id) {
    return this.request("DELETE", `/api/v1/transactions/${id}`);
  }

  listTags() {
    return this.request("GET", "/api/v1/tags");
  }

  createTag(body) {
    return this.request("POST", "/api/v1/tags", { body });
  }

  updateTag(id, body) {
    return this.request("PUT", `/api/v1/tags/${id}`, { body });
  }

  deleteTag(id) {
    return this.request("DELETE", `/api/v1/tags/${id}`);
  }

  summary(params = {}) {
    return this.request("GET", "/api/v1/reports/summary", { query: params });
  }

  getCardTerms(accountId) {
    return this.request("GET", `/api/v1/accounts/${accountId}/card-terms`);
  }

  setCardTerms(accountId, body) {
    return this.request("PUT", `/api/v1/accounts/${accountId}/card-terms`, { body });
  }

  deleteCardTerms(accountId) {
    return this.request("DELETE", `/api/v1/accounts/${accountId}/card-terms`);
  }

  listCardStatements(accountId) {
    return this.request("GET", `/api/v1/accounts/${accountId}/card-statements`);
  }

  createCardStatement(accountId, body) {
    return this.request("POST", `/api/v1/accounts/${accountId}/card-statements`, { body });
  }

  updateCardStatement(accountId, statementId, body) {
    return this.request("PUT", `/api/v1/accounts/${accountId}/card-statements/${statementId}`, {
      body,
    });
  }

  deleteCardStatement(accountId, statementId) {
    return this.request(
      "DELETE",
      `/api/v1/accounts/${accountId}/card-statements/${statementId}`,
    );
  }

  getCardDebt(accountId, asOf) {
    return this.request("GET", `/api/v1/accounts/${accountId}/card-debt`, {
      query: { as_of: asOf },
    });
  }

  reconcileCardStatement(accountId, statementId) {
    return this.request(
      "GET",
      `/api/v1/accounts/${accountId}/card-statements/${statementId}/reconciliation`,
    );
  }

  listDebts() {
    return this.request("GET", "/api/v1/debts");
  }

  getLoanTerms(debtId) {
    return this.request("GET", `/api/v1/debts/${debtId}/loan-terms`);
  }

  setLoanTerms(debtId, body) {
    return this.request("PUT", `/api/v1/debts/${debtId}/loan-terms`, { body });
  }

  deleteLoanTerms(debtId) {
    return this.request("DELETE", `/api/v1/debts/${debtId}/loan-terms`);
  }

  getLoanSchedule(debtId) {
    return this.request("GET", `/api/v1/debts/${debtId}/loan-schedule`);
  }

  generateLoanSchedule(debtId, apply) {
    return this.request("POST", `/api/v1/debts/${debtId}/loan-schedule`, {
      body: { apply: Boolean(apply) },
    });
  }

  earlyRepayLoan(debtId, body) {
    return this.request("POST", `/api/v1/debts/${debtId}/loan-schedule/early-repayment`, {
      body,
    });
  }
}
