/**
 * How each kind of insight looks in the app. Core says what a kind is (`INSIGHT_KINDS`); the symbol
 * it wears on its card, in the picker and on the reorder list is a matter for this side.
 */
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

/**
 * How the "Add insight" list is sectioned: by what a card is about. A kind core gains and nobody files
 * here is not lost: `kindsIn` puts it in the last group rather than leaving a card nobody can add.
 */
export const INSIGHT_GROUPS: { id: "future" | "spending" | "accounts" | "payments"; kinds: InsightKind[] }[] = [
  { id: "future", kinds: ["forecast", "savings_goal"] },
  { id: "spending", kinds: ["free_money", "days_to_salary", "month_vs_usual", "regular", "values", "one_offs", "top_shops", "spending_map"] },
  { id: "accounts", kinds: ["account_balance", "safety_buffer"] },
  { id: "payments", kinds: ["checklist", "subscriptions"] },
];

/** The kinds of `list` that belong in group `id`, in the group's order; the last group also takes any kind no group names. */
export function kindsIn<K extends { kind: InsightKind }>(id: (typeof INSIGHT_GROUPS)[number]["id"], list: K[]): K[] {
  const g = INSIGHT_GROUPS.find((x) => x.id === id);
  if (!g) return [];
  const mine = g.kinds.flatMap((k) => list.filter((x) => x.kind === k));
  const last = INSIGHT_GROUPS[INSIGHT_GROUPS.length - 1]!.id === id;
  return last ? [...mine, ...list.filter((x) => !INSIGHT_GROUPS.some((gr) => gr.kinds.includes(x.kind)))] : mine;
}

/**
 * The kinds the "Add insight" list still offers. A kind with nothing to set (`instant`) makes the
 * same card every time, so once there is one a second is only a duplicate and it is not offered;
 * a kind with settings — a savings goal, a checklist — can sensibly be added again for another
 * account or another set of categories.
 */
export function addableKinds(existing: Pick<Insight, "kind">[]): typeof INSIGHT_KINDS {
  const have = new Set(existing.map((i) => i.kind));
  return INSIGHT_KINDS.filter((k) => !(k.instant && have.has(k.kind)));
}

/**
 * Core's `INSIGHT_KINDS` carries English `title`/`hint`; the app shows these instead. A kind core no
 * longer knows (a card from a newer build) falls back to its raw id.
 */
export function kindTitle(kind: InsightKind): string {
  const k = INSIGHT_KINDS.find((x) => x.kind === kind)?.kind;
  if (k) return t(`insights.kind.${k}.title`);
  if (kind === "custom") return t("insights.block.title");
  // A card of a kind no longer offered (core `retiredKind`) still has a name, never its id.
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

/** A recurring rule's name in a list: its payee, else its category, else "Recurring" (core's `title`, translated). */
export function ruleTitle(rule: { payee: string | null; category_id: string | null }): string {
  return rule.payee || catNameById(rule.category_id) || t("insights.recurring");
}

/** "per month", "every 2 weeks" — core's `periodLabel`, in the app's language. */
export function perPeriod(f: Frequency, interval: number): string {
  const count = Math.max(1, interval);
  switch (f) {
    case "daily": return t("insights.per.daily", { count });
    case "weekly": return t("insights.per.weekly", { count });
    case "monthly": return t("insights.per.monthly", { count });
    default: return t("insights.per.yearly", { count });
  }
}

/**
 * The cards the Insights tab draws, in order: a card of a kind no longer offered is drawn as the kind
 * it was folded into (core `retiredKind`) or not at all, and a "Safe to spend" card is left out when
 * there is a budgets card already — it would be the same card twice.
 */
export function shownInsights(list: Insight[]): Insight[] {
  const hasBudgets = list.some((i) => i.kind === "free_money");
  return list.filter((i) => retiredKind(i.kind) !== null && !(i.kind === "safe_to_spend" && hasBudgets));
}

/**
 * Ready-made categories a comfort level starts from when nothing is marked most important: a roof,
 * the bills that keep it running, food bought to cook and the doctor. Preset keys (DATA.md rule 16),
 * so a category renamed or moved still counts, and one deleted is simply not there.
 */
const COMFORT_PRESETS = ["home.rent", "home.utilities", "home.internet", "food.groceries", "health.pharmacy", "health.doctor", "bills.insurance"];

/**
 * What a new safety buffer's comfort level is filled in with, so the card means something before
 * anyone has thought about it: the categories marked most important (rule 15), else the essentials
 * among the ready-made ones. Empty when neither is there — the card then goes by importance.
 */
export function comfortDefaults(db: SqlDriver): string[] {
  const cats = (listRows(db, "categories", "deleted=0 AND archived=0") as Category[]);
  const level = categoryImportance(cats);
  const kids = new Set(cats.map((c) => c.parent_id).filter(Boolean));
  const important = cats.filter((c) => level.get(c.id) === 3 && !kids.has(c.id)).map((c) => c.id);
  if (important.length) return important;
  return cats.filter((c) => c.preset && COMFORT_PRESETS.includes(c.preset)).map((c) => c.id);
}
