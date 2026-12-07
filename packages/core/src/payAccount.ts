import type { SqlDriver } from "./db";

export function payAccountFor(db: SqlDriver, currency: string, fallback: string | null): string | null {
  const live = "a.deleted=0 AND a.archived=0";
  const last = db.get<{ id: string }>(
    `SELECT a.id FROM transactions t JOIN accounts a ON a.id = t.account_id
     WHERE t.deleted=0 AND t.amount_minor < 0 AND t.transfer_id IS NULL AND t.person_id IS NULL AND ${live}
       AND (a.currency = ? OR t.entered_currency = ?)
     ORDER BY t.date DESC, t.rowid DESC LIMIT 1`, [currency, currency]);
  if (last) return last.id;
  const held = db.get<{ id: string }>(`SELECT a.id FROM accounts a WHERE ${live} AND a.currency = ? ORDER BY a.sort, a.rowid LIMIT 1`, [currency]);
  return held?.id ?? fallback;
}
