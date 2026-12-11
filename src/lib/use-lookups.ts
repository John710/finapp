"use client";

/**
 * FinApp web — the reference data of the transactions screen.
 *
 * The accounts, the categories and the tags are three short lists that the filter bar, the rows and
 * the form all read, so they are fetched once when the screen mounts and handed down from there.
 * A failure here is not reported: the list itself says so if the API is unreachable.
 */

import { useEffect, useState } from "react";
import type { Account, Category, Tag } from "@/components/transactions/types";
import { api } from "@/lib/api";

export interface Lookups {
  accounts: Account[];
  categories: Category[];
  tags: Tag[];
}

export function useLookups(): Lookups {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [accountList, categoryList, tagList] = await Promise.all([
          api<Account[]>("/accounts"),
          api<Category[]>("/categories"),
          api<Tag[]>("/tags"),
        ]);
        if (!active) return;
        setAccounts(accountList);
        setCategories(categoryList);
        setTags(tagList);
      } catch {
        // The screen keeps working without the lists; the form simply has nothing to choose from.
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  return { accounts, categories, tags };
}
