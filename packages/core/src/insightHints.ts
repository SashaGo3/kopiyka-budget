import type { SqlDriver } from "./db";
import type { Category, Insight, RecurringRule } from "./models";
import { parseInsightParams, type InsightParams, type OfferedInsightKind } from "./insights";
import { periodWindows } from "./insightHistory";
import { accountBalanceMinor, listRows } from "./repo";
import { addPeriod } from "./recurring";

export type InsightHintWhy = "history" | "savings" | "budgets" | "manual" | "recurring" | "habit" | "salary" | "usual" | "shops" | "places" | "importance";

export interface InsightHint {
  key: string;
  kind: OfferedInsightKind;
  params: InsightParams;
  why: InsightHintWhy;
  count: number;
  ref_id?: string;
  setup?: boolean;
}

const SAVINGS_WORDS = /saving|ощад|заощад|oszcz|депозит|deposit|lokata|накопич|скарбн|копилк|reserve|резерв/i;

const ACTIVE_PERIOD_ROWS = 5;

export function suggestInsights(db: SqlDriver, o: { today: string; startDay: number; existing: Pick<Insight, "kind" | "params">[]; dismissed?: string[] }): InsightHint[] {
  const have = new Set(o.existing.map((i) => i.kind));
  const params = o.existing.map((i) => ({ kind: i.kind, p: parseInsightParams(i.params) }));
  const dismissed = new Set(o.dismissed ?? []);
  const out: InsightHint[] = [];
  const add = (h: InsightHint) => { if (!dismissed.has(h.key)) out.push(h); };
  const since90 = addPeriod(o.today, "daily", -90);

  const windows = periodWindows(o.today, o.startDay, 7).filter((w) => !w.current);
  const perWindow = windows.map((w) => db.get<{ n: number; income: number }>(
    `SELECT COUNT(*) AS n, SUM(CASE WHEN amount_minor>0 AND transfer_id IS NULL AND person_id IS NULL THEN 1 ELSE 0 END) AS income
     FROM transactions WHERE deleted=0 AND date>=? AND date<?`, [w.start, w.end]) ?? { n: 0, income: 0 });
  const months = perWindow.filter((w) => w.n >= ACTIVE_PERIOD_ROWS).length;

  if (!have.has("forecast") && months >= 2) add({ key: "forecast", kind: "forecast", params: {}, why: "history", count: months });

  const goals = new Set(params.filter((x) => x.kind === "savings_goal").map((x) => x.p.account_id));
  const savingsLike = (a: { type: string; name: string }) => a.type === "savings" || a.type === "deposit" || a.type === "investment" || SAVINGS_WORDS.test(a.name);
  const unwatched = listRows(db, "accounts", "deleted=0 AND archived=0", [], "sort, name")
    .filter((a) => savingsLike(a) && !goals.has(a.id) && accountBalanceMinor(db, a.id) > 0);
  for (const a of unwatched.slice(0, 2)) {
    add({ key: `savings_goal:${a.id}`, kind: "savings_goal", params: { account_id: a.id }, why: "savings", count: 0, ref_id: a.id, setup: true });
  }

  const budgets = db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM budgets WHERE deleted=0 AND period<>'once'`)?.n ?? 0;
  if (!have.has("free_money") && !have.has("safe_to_spend") && budgets > 0) add({ key: "free_money", kind: "free_money", params: {}, why: "budgets", count: budgets });

  const rules = listRows(db, "recurring_rules", "deleted=0 AND active=1 AND amount_minor<0") as RecurringRule[];
  const manual = rules.filter((r) => !r.auto_post).length;
  if (!have.has("checklist") && manual >= 2) add({ key: "checklist", kind: "checklist", params: { include_recurring: true }, why: "manual", count: manual });
  if (!have.has("subscriptions") && rules.length >= 3) add({ key: "subscriptions", kind: "subscriptions", params: {}, why: "recurring", count: rules.length });

  const covered = new Set(params.filter((x) => x.kind === "regular").flatMap((x) => x.p.category_ids ?? []));
  const cats = listRows(db, "categories", "deleted=0 AND archived=0") as Category[];
  const folders = new Set(cats.map((c) => c.parent_id).filter(Boolean));
  const top = db.all<{ category_id: string; n: number }>(
    `SELECT category_id, COUNT(*) AS n FROM transactions
     WHERE deleted=0 AND amount_minor<0 AND transfer_id IS NULL AND person_id IS NULL AND recurring_id IS NULL AND category_id IS NOT NULL AND date>=?
     GROUP BY category_id ORDER BY n DESC LIMIT 5`, [since90]);
  const habit = top.find((x) => !folders.has(x.category_id) && !covered.has(x.category_id) && cats.some((c) => c.id === x.category_id));
  const perWeek = habit ? Math.round((habit.n / 90) * 7) : 0;
  if (habit && perWeek >= 3) add({ key: `regular:${habit.category_id}`, kind: "regular", params: { category_ids: [habit.category_id], frequency: "weekly" }, why: "habit", count: perWeek, ref_id: habit.category_id });

  const incomeMonths = perWindow.filter((w) => (w.income ?? 0) > 0).length;
  if (!have.has("days_to_salary") && incomeMonths >= 3) add({ key: "days_to_salary", kind: "days_to_salary", params: {}, why: "salary", count: incomeMonths });

  if (!have.has("month_vs_usual") && months >= 3) add({ key: "month_vs_usual", kind: "month_vs_usual", params: {}, why: "usual", count: months });

  const shops = db.get<{ n: number }>(`SELECT COUNT(DISTINCT lower(trim(payee))) AS n FROM transactions WHERE deleted=0 AND amount_minor<0 AND payee IS NOT NULL AND trim(payee)<>'' AND date>=?`, [since90])?.n ?? 0;
  if (!have.has("top_shops") && shops >= 10) add({ key: "top_shops", kind: "top_shops", params: {}, why: "shops", count: shops });

  const placed = db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM transactions WHERE deleted=0 AND amount_minor<0 AND lat IS NOT NULL AND date>=?`, [since90])?.n ?? 0;
  if (!have.has("spending_map") && placed >= 10) add({ key: "spending_map", kind: "spending_map", params: {}, why: "places", count: placed });

  const marked = cats.filter((c) => c.importance > 0).length;
  if (!have.has("values") && marked >= 3) add({ key: "values", kind: "values", params: {}, why: "importance", count: marked });

  return out;
}
