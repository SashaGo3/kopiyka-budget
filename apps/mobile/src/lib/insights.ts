import type { SFSymbol } from "expo-symbols";
import { INSIGHT_KINDS, categoryImportance, listRows, retiredKind, type Category, type Frequency, type Insight, type InsightKind, type SqlDriver } from "@kopiyka/core";
import { t } from "@/i18n";
import { catNameById } from "@/lib/names";

export const INSIGHT_LOOK: Record<InsightKind, { icon: SFSymbol; color: string }> = {
  free_money: { icon: "banknote", color: "#34C759" },
  days_to_salary: { icon: "calendar.badge.clock", color: "#007AFF" },
  savings_goal: { icon: "flag.checkered", color: "#30B0C7" },
  account_balance: { icon: "creditcard", color: "#5856D6" },
  checklist: { icon: "checklist", color: "#FF9F0A" },
  subscriptions: { icon: "repeat.circle", color: "#AF52DE" },
  recurring_spend: { icon: "arrow.triangle.2.circlepath", color: "#FF2D55" },
  upcoming: { icon: "clock.arrow.circlepath", color: "#5AC8FA" },
  regular: { icon: "chart.bar", color: "#A2845E" },
  values: { icon: "heart.text.square", color: "#FF3B30" },
  safety_buffer: { icon: "lifepreserver", color: "#32ADE6" },
  safe_to_spend: { icon: "checkmark.shield", color: "#34C759" },
  month_vs_usual: { icon: "arrow.up.arrow.down", color: "#FF9500" },
  one_offs: { icon: "bag", color: "#FF2D55" },
  top_shops: { icon: "storefront", color: "#5856D6" },
  spending_map: { icon: "map", color: "#34C759" },
  forecast: { icon: "sparkles", color: "#AF52DE" },
  custom: { icon: "square.stack.3d.up.fill", color: "#FF9500" },
};

export const INSIGHT_GROUPS: { id: "future" | "spending" | "accounts" | "payments"; kinds: InsightKind[] }[] = [
  { id: "future", kinds: ["forecast", "savings_goal"] },
  { id: "spending", kinds: ["free_money", "days_to_salary", "month_vs_usual", "regular", "values", "one_offs", "top_shops", "spending_map"] },
  { id: "accounts", kinds: ["account_balance", "safety_buffer"] },
  { id: "payments", kinds: ["checklist", "subscriptions"] },
];

export function kindsIn<K extends { kind: InsightKind }>(id: (typeof INSIGHT_GROUPS)[number]["id"], list: K[]): K[] {
  const g = INSIGHT_GROUPS.find((x) => x.id === id);
  if (!g) return [];
  const mine = g.kinds.flatMap((k) => list.filter((x) => x.kind === k));
  const last = INSIGHT_GROUPS[INSIGHT_GROUPS.length - 1]!.id === id;
  return last ? [...mine, ...list.filter((x) => !INSIGHT_GROUPS.some((gr) => gr.kinds.includes(x.kind)))] : mine;
}

export function addableKinds(existing: Pick<Insight, "kind">[]): typeof INSIGHT_KINDS {
  const have = new Set(existing.map((i) => i.kind));
  return INSIGHT_KINDS.filter((k) => !(k.instant && have.has(k.kind)));
}

export function kindTitle(kind: InsightKind): string {
  const k = INSIGHT_KINDS.find((x) => x.kind === kind)?.kind;
  if (k) return t(`insights.kind.${k}.title`);
  if (kind === "custom") return t("insights.block.title");
  if (kind === "upcoming") return t("insights.retired.upcoming");
  if (kind === "recurring_spend") return t("insights.retired.recurringSpend");
  const now = retiredKind(kind);
  return now && now !== kind ? kindTitle(now) : kind;
}
export function kindHint(kind: InsightKind): string {
  const k = INSIGHT_KINDS.find((x) => x.kind === kind)?.kind;
  if (k) return t(`insights.kind.${k}.hint`);
  return retiredKind(kind) === null ? t("insights.retired.hint") : "";
}

export function ruleTitle(rule: { payee: string | null; category_id: string | null }): string {
  return rule.payee || catNameById(rule.category_id) || t("insights.recurring");
}

export function perPeriod(f: Frequency, interval: number): string {
  const count = Math.max(1, interval);
  switch (f) {
    case "daily": return t("insights.per.daily", { count });
    case "weekly": return t("insights.per.weekly", { count });
    case "monthly": return t("insights.per.monthly", { count });
    default: return t("insights.per.yearly", { count });
  }
}

export function shownInsights(list: Insight[]): Insight[] {
  const hasBudgets = list.some((i) => i.kind === "free_money");
  return list.filter((i) => retiredKind(i.kind) !== null && !(i.kind === "safe_to_spend" && hasBudgets));
}

const COMFORT_PRESETS = ["home.rent", "home.utilities", "home.internet", "food.groceries", "health.pharmacy", "health.doctor", "bills.insurance"];

export function comfortDefaults(db: SqlDriver): string[] {
  const cats = (listRows(db, "categories", "deleted=0 AND archived=0") as Category[]);
  const level = categoryImportance(cats);
  const kids = new Set(cats.map((c) => c.parent_id).filter(Boolean));
  const important = cats.filter((c) => level.get(c.id) === 3 && !kids.has(c.id)).map((c) => c.id);
  if (important.length) return important;
  return cats.filter((c) => c.preset && COMFORT_PRESETS.includes(c.preset)).map((c) => c.id);
}
