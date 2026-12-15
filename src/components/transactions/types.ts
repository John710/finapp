/**
 * FinApp web — the shapes the transactions screen works with.
 *
 * They mirror what `GET /transactions` answers (the row plus the joined account, category and
 * owner names) and what the filter bar keeps. `numeric` and `date` columns arrive over JSON as
 * strings, so the amounts are parsed where a number is needed and a day is taken from the first ten
 * characters.
 */

/** A transaction as the list endpoint returns it. */
export interface Transaction {
  id: number;
  user_id: number;
  account_id: number;
  category_id: number | null;
  amount: string | number;
  type: "income" | "expense" | "transfer";
  date: string;
  note: string | null;
  transfer_to_account_id: number | null;
  transfer_pair_id: number | null;
  /** Card movements: what the operation is, and when it actually posts. */
  operation_kind?: string | null;
  posting_date?: string | null;
  posting_status?: string | null;
  /** Set on a split part: the row that carries the categories. */
  parent_id: number | null;
  /** Set on the parent of a split: its parts are rows of their own. */
  is_split?: boolean;
  account_name?: string | null;
  account_currency?: string | null;
  account_type?: string | null;
  category_name?: string | null;
  category_icon?: string | null;
  category_color?: string | null;
  /** The login of the account's owner, filled in only when the row belongs to somebody else. */
  owner_login?: string | null;
  tags?: Tag[];
}

/** One page of the list, with the count the pagination runs over. */
export interface TransactionPage {
  items: Transaction[];
  total: number;
  limit: number;
  offset: number;
}

export interface Account {
  id: number;
  name: string;
  type: string;
  currency: string;
  balance: string | number;
  owner_login?: string | null;
}

export interface Category {
  id: number;
  name: string;
  type: string;
  color?: string | null;
  icon?: string | null;
  parent_id?: number | null;
}

export interface Tag {
  id: number;
  name: string;
  color?: string | null;
}

/** What the filter bar holds; an empty string means "not filtered". */
export interface TransactionFilters {
  search: string;
  account_id: string;
  category_id: string;
  type: string;
  from: string;
  to: string;
  tag_id: string;
}
