import type { SqlDriver } from "./db";
import type { Account, Category, Debt, RecurringRule } from "./models";
import { jsonIds, listRows } from "./repo";
import { occurrencesBetween } from "./recurring";
import { listDebts } from "./debts";

export interface Commitment {
  kind: "rule" | "debt";
  id: string;
  title: string;
  day: string;
  currency: string;
  minor: number;
  category_id: string | null;
  tag_ids: string[];
}

export interface CommitmentQuery {
  start: string;
  end: string;
  accountIds?: string[];
  categoryIds?: string[];
}

export function commitments(db: SqlDriver, o: CommitmentQuery): Commitment[] {
  const accounts = new Map((listRows(db, "accounts", "1=1") as Account[]).map((a) => [a.id, a]));
  const scope = o.accountIds?.length ? new Set(o.accountIds) : null;
  const cats = new Map((listRows(db, "categories", "1=1") as Category[]).map((c) => [c.id, c]));
  const wanted = o.categoryIds?.length ? new Set(o.categoryIds) : null;
  const inCategories = (id: string | null) => !wanted || (!!id && (wanted.has(id) || wanted.has(cats.get(id)?.parent_id ?? "")));

  const out: Commitment[] = [];
  for (const rule of listRows(db, "recurring_rules", "deleted=0 AND active=1") as RecurringRule[]) {
    if (rule.amount_minor >= 0) continue;
    if (scope && !scope.has(rule.account_id)) continue;
    if (!inCategories(rule.category_id)) continue;
    const currency = accounts.get(rule.account_id)?.currency;
    if (!currency) continue;
    const title = rule.payee || (rule.category_id ? cats.get(rule.category_id)?.name : null) || "Recurring";
    for (const day of occurrencesBetween(rule, o.start, o.end)) {
      out.push({ kind: "rule", id: rule.id, title, day, currency, minor: -rule.amount_minor, category_id: rule.category_id, tag_ids: jsonIds(rule.tag_ids) });
    }
  }

  if (!wanted) {
    for (const d of listDebts(db, { settled: false }) as Debt[]) {
      if (d.direction !== "i_owe" || !d.due_date) continue;
      if (d.due_date < o.start || d.due_date >= o.end) continue;
      if (scope && d.account_id && !scope.has(d.account_id)) continue;
      out.push({ kind: "debt", id: d.id, title: d.person, day: d.due_date, currency: d.currency, minor: d.amount_minor, category_id: null, tag_ids: [] });
    }
  }

  return out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
}

export function committedMinor(db: SqlDriver, o: CommitmentQuery): { currency: string; minor: number }[] {
  const out = new Map<string, number>();
  for (const c of commitments(db, o)) out.set(c.currency, (out.get(c.currency) ?? 0) + c.minor);
  return [...out].map(([currency, minor]) => ({ currency, minor }));
}
