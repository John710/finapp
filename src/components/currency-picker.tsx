"use client";

/**
 * FinApp web — the base-currency picker.
 *
 * The setting is a three-letter code, but nobody remembers which one stands for the złoty, so the
 * field is a searchable list: the fiat currencies the backend ships and the coins CoinGecko knows.
 * A code that is in neither list can still be typed in, so the picker never blocks the form.
 */

import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { useT } from "@/i18n/client";
import { useDismissable } from "@/lib/use-dismissable";

interface FiatCurrency {
  code: string;
  name: string;
  symbol?: string;
}

interface CryptoCurrency {
  symbol: string;
  name: string;
}

export function CurrencyPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (code: string) => void;
}) {
  const t = useT();
  const menu = useDismissable<HTMLDivElement>();
  const [fiat, setFiat] = useState<FiatCurrency[]>([]);
  const [crypto, setCrypto] = useState<CryptoCurrency[]>([]);
  const [search, setSearch] = useState("");

  // The two lists are independent; a failure of one still leaves the other usable.
  useEffect(() => {
    void (async () => {
      try {
        const rows = await api<FiatCurrency[]>("/currencies/fiat");
        setFiat(Array.isArray(rows) ? rows : []);
      } catch {
        setFiat([]);
      }
    })();
    void (async () => {
      try {
        const rows = await api<CryptoCurrency[]>("/currencies/crypto");
        setCrypto(Array.isArray(rows) ? rows : []);
      } catch {
        setCrypto([]);
      }
    })();
  }, []);

  const matches = useMemo(() => {
    const term = search.trim().toLowerCase();
    const items = [
      ...fiat.map((item) => ({ code: item.code, name: item.name })),
      ...crypto.map((item) => ({ code: item.symbol, name: item.name })),
    ];
    const unique = items.filter(
      (item, index) => items.findIndex((one) => one.code === item.code) === index,
    );
    if (!term) return unique.slice(0, 40);
    return unique
      .filter(
        (item) => item.code.toLowerCase().includes(term) || item.name.toLowerCase().includes(term),
      )
      .slice(0, 40);
  }, [fiat, crypto, search]);

  function pick(code: string) {
    onChange(code);
    menu.close();
  }

  return (
    <div ref={menu.ref} className="relative w-full max-w-xs">
      <input
        className="input w-full uppercase"
        value={value}
        maxLength={3}
        aria-label={t("settings.base_currency")}
        onFocus={() => {
          setSearch("");
          menu.setOpen(true);
        }}
        onChange={(event) => {
          onChange(event.target.value.toUpperCase());
          setSearch(event.target.value);
          menu.setOpen(true);
        }}
      />

      {menu.open && (
        <div className="absolute left-0 z-30 mt-1 flex max-h-72 w-full flex-col overflow-hidden rounded-box border border-base-300 bg-base-100 shadow-lg">
          <input
            className="input input-sm w-full border-0 border-base-300 border-b bg-transparent focus:outline-none"
            placeholder={t("common.search")}
            aria-label={t("common.search")}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && matches[0]) {
                event.preventDefault();
                pick(matches[0].code);
              }
            }}
          />
          {matches.length === 0 ? (
            <p className="px-3 py-3 text-base-content/60 text-sm">{t("common.empty")}</p>
          ) : (
            <ul className="flex flex-col overflow-y-auto p-1">
              {matches.map((item) => (
                <li key={`${item.code}-${item.name}`}>
                  <button
                    type="button"
                    className="flex w-full items-baseline gap-2 rounded-field px-2 py-1.5 text-left text-sm transition-colors hover:bg-base-200"
                    onClick={() => pick(item.code)}
                  >
                    <span className="w-10 shrink-0 font-medium uppercase tabular-nums">
                      {item.code}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-base-content/60">
                      {item.name}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
