/**
 * Everything the Apple Watch needs to log and browse offline, written to `watch-state.json`
 * next to the widget snapshot. Native code reads this file instead of opening SQLite while JS
 * owns the database (two SQLite copies in one process corrupt the WAL — see native/KPWrites.swift
 * and native/KPShared.swift `KPStore`/`KPWatchState`, which this mirrors field-for-field).
 * Rebuilt after every write, so this stays a handful of grouped queries — no per-row round-trips.
 */
import { accountName, accountNumbers, categoryMatchText, categoryName, categoryTypes, fromMinor, payeeOptions, getHome, iconFor, jsonIds, themeColors, themeOf, uncarriedTagIds } from "@kopiyka/core";
import { db } from "@/db";
import { getLanguage, t, type LanguageCode } from "@/i18n";
import { isPrivate } from "./privacy";
import { getTheme } from "./theme";
import { getCurrentAccount, getLocationEnabled, getPendingReminder, getShortcutNotify } from "./settings";
import type { WidgetSnapshot } from "./widget";

export interface WatchCategory {
  id: string; name: string; parent_id: string | null; parent_name: string | null; kind: string;
  icon: string | null; color: string | null; uses: number; description: string | null;
  /** Retired in the app: still named on the history rows that carry it, never offered for a new one. */
  archived: boolean;
  /** What kinds of thing it is (core `categoryTypes`), for matching a well-known shop to it. */
  types: string[];
}
export interface WatchTag { id: string; name: string; color: string | null; category_ids: string[]; uses: number; archived: boolean }
export interface WatchTx {
  id: string; date: string; title: string; sub: string; amount: number; currency: string;
  account_id: string; category_id: string | null; tag_ids: string[]; pending: boolean; transfer: boolean;
  /** For the entry's page; each left out when empty. `note` is the person's, `bank_note` the bank's (DATA.md rule 20). */
  note?: string; bank_note?: string; place?: string; lat?: number; lon?: number;
  /** What the bank charged in another currency (DATA.md rule 6), in major units. */
  entered_amount?: number; entered_currency?: string;
  /** Pending only: how this shop was filed before, most used first (core `payeeOptions`). */
  options?: { category_id: string; tag_ids: string[] }[];
}

export interface WatchState {
  generated_at: string;
  /** The app's language ("uk"): what the names below are in. Swift keeps it beside the state (KPWatchState.language). */
  language: LanguageCode;
  current_account: string;
  /** `numbers`: the last four digits a bank prints for each (DATA.md rule 18), so a notification can name its account. */
  accounts: (WidgetSnapshot["accounts"][number] & { numbers: string[] })[];
  categories: WatchCategory[];
  tags: WatchTag[];
  /** category_id -> tag_id -> count, over all non-deleted transactions with tags (no date limit). */
  together: Record<string, Record<string, number>>;
  history: WatchTx[];
  snapshot: WidgetSnapshot;
  location_enabled: boolean;
  /** Whether the Shortcut automation may post a notification: the intent reads it from here while JS owns the database. */
  shortcut_notify: boolean;
  /** The evening reminder's time ("22:00"), or "off" (never null: Swift reads an absent field as the default). The automation schedules it while JS owns the database. */
  pending_reminder: string;
  home: { lat: number; lon: number } | null;
  /** "BASE>QUOTE" -> rate, newest cached row per pair, both directions as stored. */
  rates: Record<string, number>;
  /** The app's colour theme, dark side (the watch is always dark): the watch draws in it too. */
  palette: WatchPalette;
  /** Private mode (`hide_income`, lib/privacy.ts): totals, budgets and balances are drawn as dots. */
  private_mode: boolean;
}

/** Hex colours, the roles of the same names in core `themeColors`. */
export interface WatchPalette { tint: string; onTint: string; card: string; deep: string; edge: string; line: string; red: string; green: string; orange: string }

/** The theme's dark side, as hex: what the watch fills its keys and buttons with. */
export function watchPalette(): WatchPalette {
  const c = themeColors(themeOf(getTheme()));
  const dark = (role: keyof WatchPalette) => { const v = c[role][1]; return v.startsWith("#") ? v : "#1F1F1E"; };
  return { tint: dark("tint"), onTint: dark("onTint"), card: dark("card"), deep: dark("deep"), edge: dark("edge"), line: dark("line"), red: dark("red"), green: dark("green"), orange: dark("orange") };
}

/** How many pending entries get their "filed here before" answers in one build. */
const OPTIONS_FOR = 12;

/** yyyy-mm-dd, 180 days ago: the usage window the app's own pickers use. */
function sinceDay(): string {
  return new Date(Date.now() - 180 * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Archived categories and tags travel with a flag rather than being left out: a history row still
 * has to be able to print the name it was filed under. What must not happen is being *offered* one,
 * and that is decided in one place on the other side — `KPRank.categories` / `KPRank.tags`, which
 * every intent, the watch and the receipt reader go through.
 */
export function buildWatchState(snapshot: WidgetSnapshot): WatchState {
  const t0 = __DEV__ ? Date.now() : 0;
  const since = sinceDay();
  const lang = getLanguage();
  // Names in the app's language (DATA.md rule 16): a ready-made category the user never renamed is
  // shown translated here exactly as it is in the app.
  const name = (n: string, preset: string | null, names: string | null = null) => categoryName({ name: n, preset, names }, lang);

  const categories: WatchCategory[] = db.all<{
    id: string; name: string; preset: string | null; names: string | null; parent_id: string | null; parent_name: string | null; parent_preset: string | null; parent_names: string | null; kind: string;
    icon: string | null; color: string | null; description: string | null; uses: number; archived: number; type: string | null;
  }>(
    `SELECT c.id, c.name, c.preset, c.names, c.parent_id, p.name AS parent_name, p.preset AS parent_preset, p.names AS parent_names, c.kind, c.icon, c.color, c.description, c.archived, c.type,
       (SELECT COUNT(*) FROM transactions t WHERE t.deleted=0 AND t.category_id=c.id AND t.date>=?) AS uses
     FROM categories c LEFT JOIN categories p ON p.id=c.parent_id
     WHERE c.deleted=0 ORDER BY c.sort, c.name`,
    [since],
  ).map((c) => {
    const m = iconFor(c.name, { icon: c.icon, color: c.color });
    // `description` is what the receipt reader matches against, not something shown: an untouched
    // preset's is every language's keywords at once, since a receipt is in the shop's language.
    return {
      id: c.id, name: name(c.name, c.preset, c.names), parent_id: c.parent_id, parent_name: c.parent_name === null ? null : name(c.parent_name, c.parent_preset, c.parent_names),
      kind: c.kind, icon: m.icon, color: m.color, uses: c.uses, description: categoryMatchText(c), archived: !!c.archived,
      // What a well-known shop is filed into (core shops.ts); the automation matches it while the app owns the file.
      types: categoryTypes(c),
    };
  });

  // One pass over every tagged transaction: last-180-day usage per tag, all-time category<->tag co-occurrence.
  const tagUses = new Map<string, number>();
  const together: WatchState["together"] = {};
  // A trip's tag went with everything bought on it, so it is not a tag that goes with a category
  // (`uncarriedTagIds`): counted here, last spring's trip would head the watch's tag list for coffee.
  const notTogether = uncarriedTagIds(db);
  for (const r of db.all<{ category_id: string | null; tag_ids: string; date: string }>(
    `SELECT category_id, tag_ids, date FROM transactions WHERE deleted=0 AND tag_ids<>'[]'`,
  )) {
    const recent = r.date >= since;
    for (const id of jsonIds(r.tag_ids)) {
      if (recent) tagUses.set(id, (tagUses.get(id) ?? 0) + 1);
      if (r.category_id && !notTogether.has(id)) { const byTag = (together[r.category_id] ??= {}); byTag[id] = (byTag[id] ?? 0) + 1; }
    }
  }
  const tags: WatchTag[] = db.all<{ id: string; name: string; color: string | null; category_ids: string; archived: number }>(
    `SELECT id, name, color, category_ids, archived FROM tags WHERE deleted=0 ORDER BY name`,
  ).map((g) => ({ id: g.id, name: g.name, color: g.color, category_ids: jsonIds(g.category_ids), uses: tagUses.get(g.id) ?? 0, archived: !!g.archived }));

  let answered = 0;
  const history: WatchTx[] = db.all<{
    id: string; date: string; amount_minor: number; currency: string; account_name: string; account_id: string;
    category_id: string | null; cat_name: string | null; cat_preset: string | null; cat_names: string | null; parent_name: string | null; parent_preset: string | null; parent_names: string | null; notes: string | null; bank_note: string | null; payee: string | null;
    tag_ids: string; pending: number; transfer_id: string | null; debt_id: string | null; debt_person: string | null;
    place: string | null; lat: number | null; lon: number | null; entered_amount_minor: number | null; entered_currency: string | null;
  }>(
    `SELECT t.id, t.date, t.amount_minor, a.currency, a.name AS account_name, t.account_id, t.category_id,
       c.name AS cat_name, c.preset AS cat_preset, c.names AS cat_names, p.name AS parent_name, p.preset AS parent_preset, p.names AS parent_names, t.notes, t.bank_note, t.payee, t.tag_ids, t.pending, t.transfer_id, t.debt_id, d.person AS debt_person,
       t.place, t.lat, t.lon, t.entered_amount_minor, t.entered_currency
     FROM transactions t JOIN accounts a ON a.id=t.account_id
     LEFT JOIN categories c ON c.id=t.category_id LEFT JOIN categories p ON p.id=c.parent_id LEFT JOIN debts d ON d.id=t.debt_id
     WHERE t.deleted=0 AND (t.id IN (SELECT id FROM transactions WHERE deleted=0 ORDER BY date DESC, updated_at DESC LIMIT 50)
       OR t.id IN (SELECT id FROM transactions WHERE deleted=0 AND pending=1 ORDER BY date DESC LIMIT 40))
     ORDER BY t.date DESC, t.updated_at DESC`,
  ).map((r) => {
    const transfer = r.transfer_id != null;
    // A debt payment has no category: it is named after whose debt it pays, as in the app's list.
    const debtLabel = r.debt_id ? t("transactions.list.debt", { person: r.debt_person ?? "?" }) : null;
    const note = r.notes?.split("\n")[0] || r.bank_note?.split("\n")[0] || "";
    const catName = r.cat_name === null ? null : name(r.cat_name, r.cat_preset, r.cat_names);
    const parentName = r.parent_name === null ? null : name(r.parent_name, r.parent_preset, r.parent_names);
    const title = transfer ? t("misc.watch.transfer") : r.payee || note || catName || parentName || debtLabel || t("misc.watch.uncategorized");
    const catLabel = transfer ? null : catName ? (parentName ? `${parentName} › ${catName}` : catName) : parentName;
    const sub = [accountName({ name: r.account_name }, lang), catLabel].filter((x): x is string => !!x).join(" · ");
    return {
      id: r.id, date: r.date, title, sub, amount: fromMinor(r.amount_minor, r.currency), currency: r.currency,
      account_id: r.account_id, category_id: r.category_id, tag_ids: jsonIds(r.tag_ids), pending: r.pending === 1, transfer,
      // Capped: the whole state travels in one WatchConnectivity message.
      note: r.notes?.trim().slice(0, 300) || undefined, bank_note: r.bank_note?.trim().slice(0, 300) || undefined,
      place: r.place || undefined, lat: r.lat ?? undefined, lon: r.lon ?? undefined,
      ...(r.entered_amount_minor != null && r.entered_currency && r.entered_currency !== r.currency
        ? { entered_amount: fromMinor(r.entered_amount_minor, r.entered_currency), entered_currency: r.entered_currency } : {}),
      // A pending payment is filed on the watch: the ways this shop was filed before, most used first
      // (the entry sheet's "Filed here before"), each a category and the tags that went with it.
      // Only for the newest few: each is a query over every row with that name, and this runs after
      // every write (40 took ~65 ms at 19k rows on a Mac, 2026-12-03). The rest get theirs once these are filed.
      ...(r.pending === 1 && !transfer && (r.payee || r.notes || r.bank_note) && answered++ < OPTIONS_FOR ? {
        options: payeeOptions(db, r.payee, r.notes?.trim() || r.bank_note, 4, r.id, { amount_minor: r.amount_minor, account_id: r.account_id })
          .filter((o) => o.category_id).map((o) => ({ category_id: o.category_id!, tag_ids: o.tag_ids })),
      } : {}),
    };
  });

  // SQLite's documented "bare column" rule: with a single MAX() aggregate, the other selected
  // columns come from the row that produced it — the newest rate per (base, quote) in one pass.
  const rates: WatchState["rates"] = {};
  for (const r of db.all<{ base: string; quote: string; rate: number }>(`SELECT base, quote, rate, MAX(day) FROM exchange_rates GROUP BY base, quote`)) {
    rates[`${r.base}>${r.quote}`] = r.rate;
  }

  const home = getHome(db);
  const state: WatchState = {
    generated_at: new Date().toISOString(),
    language: lang,
    current_account: getCurrentAccount(),
    accounts: withNumbers(snapshot.accounts),
    categories, tags, together, history, snapshot,
    location_enabled: getLocationEnabled(),
    shortcut_notify: getShortcutNotify(),
    pending_reminder: getPendingReminder() ?? "off",
    home: home ? { lat: home.lat, lon: home.lon } : null,
    rates,
    palette: watchPalette(),
    private_mode: isPrivate(),
  };
  if (__DEV__) console.log(`[watchState] built in ${Date.now() - t0}ms (${categories.length} categories, ${tags.length} tags, ${history.length} history rows)`);
  return state;
}

/** The widget's account list plus the digits each is known by (KPWatchState.Account.numbers). */
function withNumbers(accounts: WidgetSnapshot["accounts"]): WatchState["accounts"] {
  const known = new Map(db.all<{ id: string; numbers: string }>(`SELECT id, numbers FROM accounts`).map((a) => [a.id, accountNumbers(a)]));
  return accounts.map((a) => ({ ...a, numbers: known.get(a.id) ?? [] }));
}
