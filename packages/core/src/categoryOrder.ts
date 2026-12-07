import type { SqlDriver } from "./db";
import { getMeta } from "./schema";
import { archivedCategoryIds, folderIds, getRow, save } from "./repo";

export type CategoryOrder = "custom" | "usage";
export const CATEGORY_ORDERS: readonly CategoryOrder[] = ["custom", "usage"];
export const CATEGORY_ORDER_KEY = "category_order";
export const USAGE_DAYS = 180;

export function getCategoryOrder(db: SqlDriver): CategoryOrder {
  const v = getMeta(db, CATEGORY_ORDER_KEY);
  return (CATEGORY_ORDERS as readonly string[]).includes(v ?? "") ? (v as CategoryOrder) : "custom";
}

export function categoryUsage(db: SqlDriver, days = USAGE_DAYS, now = new Date()): Map<string, number> {
  const since = new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
  const rows = db.all<{ id: string; parent_id: string | null; n: number }>(
    `SELECT c.id, c.parent_id, COUNT(t.id) AS n FROM categories c
     JOIN transactions t ON t.category_id = c.id AND t.deleted = 0 AND t.date >= ?
     WHERE c.deleted = 0 GROUP BY c.id`, [since]);
  const out = new Map<string, number>();
  for (const r of rows) {
    out.set(r.id, (out.get(r.id) ?? 0) + r.n);
    if (r.parent_id) out.set(r.parent_id, (out.get(r.parent_id) ?? 0) + r.n);
  }
  return out;
}

type Orderable = { id: string; sort: number; name: string };

export function orderCategories<T extends Orderable>(cats: T[], mode: CategoryOrder, opts: { usage?: Map<string, number> } = {}): T[] {
  const custom = (a: T, b: T) => a.sort - b.sort || a.name.localeCompare(b.name);
  if (mode === "usage") {
    const uses = opts.usage ?? new Map<string, number>();
    return [...cats].sort((a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0) || custom(a, b));
  }
  return [...cats].sort(custom);
}

export function inCategoryOrder<T extends Orderable>(db: SqlDriver, cats: T[]): T[] {
  const mode = getCategoryOrder(db);
  return orderCategories(cats, mode, { usage: mode === "usage" ? categoryUsage(db) : undefined });
}

export function keepOrder(db: SqlDriver, ordered: { id: string }[]): number {
  let n = 0;
  db.transaction(() => {
    ordered.forEach((c, i) => {
      const row = getRow(db, "categories", c.id);
      if (row && !row.deleted && row.sort !== i) { save(db, "categories", { ...row, sort: i }); n++; }
    });
  });
  return n;
}

export function quickCategories(db: SqlDriver, income: boolean, n = 6, days = USAGE_DAYS, now = new Date()): string[] {
  const since = new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
  const cats = db.all<{ id: string; parent_id: string | null; archived: 0 | 1 }>("SELECT id, parent_id, archived FROM categories WHERE deleted = 0");
  const out = new Set([...folderIds(cats), ...archivedCategoryIds(cats)]);
  const rows = db.all<{ id: string; n: number }>(
    `SELECT category_id AS id, COUNT(*) AS n FROM transactions
     WHERE deleted = 0 AND category_id IS NOT NULL AND transfer_id IS NULL AND person_id IS NULL AND pending = 0
       AND date >= ? AND amount_minor ${income ? ">" : "<"} 0
     GROUP BY category_id ORDER BY n DESC`, [since]);
  const live = new Set(cats.map((c) => c.id));
  return rows.filter((r) => live.has(r.id) && !out.has(r.id)).slice(0, n).map((r) => r.id);
}
