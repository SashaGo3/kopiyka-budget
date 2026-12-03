import { useEffect, useState } from "react";
import { latestCachedRate, rateOrFallback , getMeta, setMeta, listRows } from "@kopiyka/core";
import { db } from "@/db";

export function getBaseCurrency(): string {
  const m = getMeta(db, "base_currency");
  if (m) return m;
  const top = db.get<{ currency: string }>(`SELECT a.currency FROM transactions t JOIN accounts a ON a.id=t.account_id WHERE t.deleted=0 GROUP BY a.currency ORDER BY COUNT(*) DESC LIMIT 1`);
  return top?.currency ?? listRows(db, "accounts")[0]?.currency ?? "EUR";
}
export function setBaseCurrency(c: string): void { setMeta(db, "base_currency", c); }

export function useRates(currencies: string[], base: string): { rateFor: (from: string, to: string) => number | null; loading: boolean } {
  const [, bump] = useState(0);
  const [loading, setLoading] = useState(false);
  const key = currencies.filter((c) => c !== base).sort().join(",");
  useEffect(() => {
    let alive = true;
    const missing = (key ? key.split(",") : []).filter((c) => !latestCachedRate(db, c, base));
    if (!missing.length) return;
    setLoading(true); // eslint-disable-line react-hooks/set-state-in-effect -- marks the fetch this effect starts
    (async () => {
      for (const c of missing) { try { await rateOrFallback(db, c, base); } catch { } }
      if (alive) { setLoading(false); bump((n) => n + 1); }
    })();
    return () => { alive = false; };
  }, [key, base]);
  return { rateFor: (from, to) => (from === to ? 1 : latestCachedRate(db, from, to)?.rate ?? null), loading };
}
