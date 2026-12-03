import { offerUndo } from "@/lib/undo";
import { usePerfJank, usePerfScreen } from "@/lib/perf";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Raised } from "@/kit/Raised";
import { Alert } from "@/kit/Dialog";
import * as Haptics from "expo-haptics";
import { Stack, router, useLocalSearchParams, useNavigation } from "expo-router";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { convertMinor, daysToSalary, dueManualRules, emptyListAction, latestDayBefore, formatMinor, getRow, waitingRules, jsonIds, listRows, listTrips, numberFormat, oneCurrency, remove, save, toSplitQueue, trimNumber, withTransferLegs, type BulkChange } from "@kopiyka/core";
import type { SearchBarCommands } from "react-native-screens";
import { db } from "@/db";
import { mutate, useQuery } from "@/store";
import { newPickKey, usePickResult } from "@/store/pick";
import { TX_SORTS, TransactionList, sortIsFlat, sortRows, useTransactions, type TxSort } from "@/components/TransactionList";
import { BarButton, BottomBar, FloatingLog, LogButton, useScrollHide } from "@/components/BottomBar";
import { isPad } from "@/constants/layout";
import { PeriodPill } from "@/components/PeriodPill";
import { TripCard } from "@/components/TripCard";
import { ScopePill } from "@/components/ScopePill";
import { ButtonText, Chip, Empty, Money, StatPair, Tap } from "@/components/ui";
import { IconButton, ownHeaderItems } from "@/kit/IconButton";
import { C, R, S, Type, themed, Fonts } from "@/constants/theme";
import { ALL_TIME, EMPTY_FILTER, activeCount, buildWhere, filterChips, rangeLabel, type TxFilter, type TxType, sameFilter } from "@/lib/filters";
import { todayLocal } from "@/lib/dates";
import { anchorDay, currentPeriod, getPeriodStartDay, getSelectedPeriod, periodContaining, shiftPeriod, usePeriod, type Period } from "@/lib/period";
import { ENTER_WINDOW_MS, listKey, slideDirection } from "@/lib/listMotion";
import { getBaseCurrency, useRates } from "@/lib/rates";
import { getBudgetScope, setBudgetScope, waitDefaultDays } from "@/lib/settings";
import { scopeAccount, scopeAccountIds, scopeLabel, scopeOptions } from "@/lib/scope";
import { markBooted } from "@/lib/boot";
import { DISMISS_MS } from "@/lib/nav";
import { t } from "@/i18n";
import { usePrivate } from "@/lib/privacy";
import { acctName, catNameById } from "@/lib/names";
import { useSearchIds } from "@/lib/search";

/** Two presses of the tab within this are one gesture, not two taps. */
const DOUBLE_PRESS_MS = 400;

const NO_ACCOUNTS: string[] = [];

/** A currency → total map as the list `oneCurrency` takes. */
const perList = (m: Map<string, number>) => [...m].map(([currency, minor]) => ({ currency, minor }));

type Params = { category?: string; tag?: string; name?: string; from?: string; to?: string; accounts?: string; type?: TxType; nonce?: string };

/**
 * Sorting and filtering live in the bottom bar (thumb zone); active filters are pinned
 * above it. Arriving from Budgets (params carry a nonce) applies that category filter;
 * pressing the tab in the tab bar returns to the defaults: the account scope and nothing else
 * (a Budgets category would otherwise stick forever). Neither the period nor the scope is one of
 * them — both are the shared selections Budgets shows too, and both have a pill here.
 * The same screen backs Search, pushed from the magnifying glass in this header, where the search
 * field is focused on arrival. Search looks through every month and every account: it has neither
 * pill, only the filter sheet narrows it. Its filter and sort are in the header, where the keyboard
 * cannot cover them.
 * Touching and holding a row switches to multi-edit: pick some or all rows, then set their category,
 * add / remove tags, move them to another day, write a note over them all, confirm pending ones or
 * delete them from the bottom bar. Everything but delete goes through `/transaction/bulk` first,
 * which shows what each row would become and is the only thing that writes. The header keeps its
 * large title while selecting: toggling it forces a native relayout of the whole screen and made
 * leaving selection mode stutter.
 */
const SORT_ICON: Record<TxSort, SFSymbol> = { date: "calendar", oldest: "calendar.badge.clock", amount: "arrow.down.to.line", smallest: "arrow.up.to.line", name: "textformat" };

export default function TransactionsTab() {
  usePerfScreen("transactions"); usePerfJank("transactions");
  return <TransactionsScreen isSearch={false} />;
}

/**
 * `isSearch` is which copy this is (app/search.tsx mounts the other one, on the root stack), fixed for its life.
 * It used to be read off the current path, which both copies see: while Search was open the
 * Transactions copy behind it took the search title and header field too.
 */
export function TransactionsScreen({ isSearch }: { isSearch: boolean }) {
  const p = useLocalSearchParams<Params>();
  const [period, setSharedPeriod] = usePeriod();   // the same month Budgets is showing
  /**
   * Every month switch on this screen goes through here, so the rows can slide in from the side the
   * month lies on — a later one from the right, an earlier one from the left — for a moment after the
   * switch (lib/listMotion.ts), and only then: rows mounted later by scrolling just appear.
   */
  const [enterFrom, setEnterFrom] = useState<"left" | "right" | null>(null);
  const enterTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (enterTimer.current) clearTimeout(enterTimer.current); }, []);
  const setPeriod = useCallback((next: Period) => {
    const dir = slideDirection(getSelectedPeriod().start, next.start);
    if (dir) {
      setEnterFrom(dir > 0 ? "right" : "left");
      if (enterTimer.current) clearTimeout(enterTimer.current);
      enterTimer.current = setTimeout(() => setEnterFrom(null), ENTER_WINDOW_MS);
    }
    setSharedPeriod(next);
  }, [setSharedPeriod]);
  useEffect(() => { markBooted(); }, []); // the landing tab's first content frame: the native launch screen fades off it (lib/boot.ts)
  // The account scope is the same one Budgets shows, switched from the pill here as well.
  const scope = useQuery(() => getBudgetScope());
  const scopeAccounts = useQuery((db) => scopeAccountIds(scope, listRows(db, "accounts", "deleted=0")), [scope]);
  const accounts = useQuery((db) => listRows(db, "accounts", "deleted=0 AND archived=0", [], "sort, name"));
  // Search has no scope pill: it looks through every account, and the filter sheet is what narrows it.
  const inScope = isSearch ? NO_ACCOUNTS : scopeAccounts;
  const fromParams = useCallback((): TxFilter => ({ ...EMPTY_FILTER, categories: p.category ? [p.category] : [], tags: p.tag ? [p.tag] : [], accounts: p.accounts ? p.accounts.split(",").filter(Boolean) : p.tag ? [] : inScope, type: p.type ?? null, from: p.from ?? null, to: p.to ?? null }), [p.category, p.tag, p.accounts, p.type, p.from, p.to, inScope]);
  const [filter, setFilter] = useState<TxFilter>(fromParams);
  const [sort, setSort] = useState<TxSort>("date");
  const [sortGen, setSortGen] = useState(0);
  /** The list holds still while the Log button is dragged over it. */
  const [draggingLog, setDraggingLog] = useState(false);
  // Adjusted during render when the scope or the link changes (React's pattern for state that follows
  // a value): an effect showed the old filter for a frame first. A link (`nonce`) wins over the scope.
  const scopeKey = inScope.join(",");
  const [seen, setSeen] = useState({ scope: scopeKey, nonce: p.nonce });
  if (seen.nonce !== p.nonce || seen.scope !== scopeKey) {
    setSeen({ scope: scopeKey, nonce: p.nonce });
    if (seen.nonce !== p.nonce && p.nonce) { setFilter(fromParams()); setSort("date"); setSortGen((g) => g + 1); }
    else setFilter((f) => ({ ...f, accounts: inScope }));
  }
  const navigation = useNavigation();
  const lastTabPress = useRef(0);
  /** What is on screen now, for the tab-press reset (read inside a listener that is not re-made per render). */
  const onScreen = useRef({ filter, sort });
  useEffect(() => { onScreen.current = { filter, sort }; }, [filter, sort]);
  // What the tab-press handler needs to read without being re-subscribed on every keystroke — and
  // written in an effect, not during render, because the React Compiler is on.
  const shown = useRef({ filter, period, sort: "date" as TxSort });
  useEffect(() => { shown.current = { filter, period, sort }; }, [filter, period, sort]);
  /** Everything back to the defaults: no filters, no account scope, this month, by date. */
  const showEverything = useCallback(() => {
    setBudgetScope("");
    setFilter({ ...EMPTY_FILTER });
    setPeriod(currentPeriod());
    setSort("date"); setSortGen((g) => g + 1);
  }, [setPeriod]);
  /** The filter sheet's answers only: the search text, the month and the account scope stay. */
  const clearFilters = useCallback((inScope: string[]) => {
    setFilter((f) => ({ ...EMPTY_FILTER, q: f.q, accounts: inScope }));
    setSort("date"); setSortGen((g) => g + 1);
  }, []);
  /**
   * Clearing the screen happens at once, and the toast it leaves is the way back.
   *
   * Three things narrow this list and only one of them is the filter sheet — the account scope and
   * the month are shared with Budgets and have pills of their own. With filters on, it is the
   * filters that go (the month and the scope stay); with none, the screen goes back to this month
   * across every account. Either way Undo puts back exactly what was there, sort included: an alert
   * asked first here once, and a question before every reset is a tap trained through, where a way
   * back costs nothing when the reset was meant (lib/undo.ts). Returns false when there is nothing
   * on, so a caller can stay quiet rather than buzzing about nothing.
   *
   * Read through `shown` rather than the render's own values: the tab listener below is subscribed
   * once and would otherwise be asking about the screen as it was when the tab was first opened.
   */
  const resetNow = useCallback(() => {
    const inScope = isSearch ? NO_ACCOUNTS : scopeAccountIds(getBudgetScope(), listRows(db, "accounts", "deleted=0"));
    const { filter: f, period: per, sort: sortWas } = shown.current;
    const count = activeCount(f, { accounts: inScope, period: isSearch ? null : per });
    // Search has no month or scope to reset: it looks through all of them.
    const scopeWas = getBudgetScope();
    const scoped = !isSearch && !!scopeWas, month = !isSearch && per.start !== currentPeriod().start;
    if (!count && !scoped && !month) return false;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (count) clearFilters(inScope); else showEverything();
    offerUndo({
      label: count ? t("transactions.reset.cleared", { count }) : t("transactions.reset.defaults"),
      undo: () => {
        if (!count) { setBudgetScope(scopeWas); setPeriod(per); }
        setFilter(f); setSort(sortWas); setSortGen((g) => g + 1);
      },
    });
    return true;
  }, [clearFilters, showEverything, isSearch, setPeriod]);
  useEffect(() => {
    const tabs = navigation.getParent();
    if (!tabs || isSearch) return;   // the root copy answers for the tab; a press while Search is open pops back to it
    /** The accounts the screen shows when nothing is filtered: whatever the scope pill says. */
    const scoped = () => scopeAccountIds(getBudgetScope(), listRows(db, "accounts", "deleted=0"));
    const tabNav = tabs as unknown as { addListener: (type: string, cb: () => void) => () => void; getState: () => { index: number; routes: { name: string }[] } };
    return tabNav.addListener("tabPress", () => {
      // Pressed while Search is pushed over the list: iOS pops back to it, and that is all it means.
      const st = tabNav.getState();
      if (st.routes[st.index]?.name === "transactions" && !navigation.isFocused()) return;
      if (navigation.isFocused()) {
        // Re-tap of the tab already on screen: iOS scrolls to the top, and a single press means
        // nothing else. A second one straight after it offers the way back to the whole month from
        // wherever Budgets or a category editor sent you — the same reset the Filter button
        // does when it is held, because a native tab bar reports nothing but a press and a hidden
        // gesture cannot be the only way to reach something.
        const now = Date.now();
        const twice = now - lastTabPress.current < DOUBLE_PRESS_MS;
        lastTabPress.current = twice ? 0 : now;
        if (!twice) return;
        resetNow();   // nothing on: no jolt, no toast
        return;
      }
      // Only when something is actually filtered or sorted: a reset that changes nothing still
      // re-read the month and rebuilt the list, 30 ms on every return to the tab (measured 2026-12-03).
      const fresh = { ...EMPTY_FILTER, accounts: scoped() };
      if (sameFilter(onScreen.current.filter, fresh) && onScreen.current.sort === "date") return;
      setFilter(fresh);
      setSort("date"); setSortGen((g) => g + 1);   // the period is shared with Budgets: whatever month is open stays open
    });
  }, [navigation, resetNow, isSearch]);
  const keys = useMemo(() => ({ filter: newPickKey("filter"), month: newPickKey("month"), scope: newPickKey("scope"), cat: newPickKey("mcat"), tags: newPickKey("mtags"), date: newPickKey("mdate"), note: newPickKey("mnote"), bulk: newPickKey("mbulk") }), []);
  usePickResult<TxFilter>(keys.filter, useCallback((f: TxFilter) => setFilter(f), []));
  usePickResult<string>(keys.scope, useCallback((v: string) => setBudgetScope(v === "all" ? "" : v), []));
  usePickResult<string>(keys.month, useCallback((d: string) => setPeriod(periodContaining(`${d.slice(0, 8)}${String(Math.min(getPeriodStartDay(), 28)).padStart(2, "0")}`)), [setPeriod]));
  const { visible, onScroll } = useScrollHide();

  const trips = useQuery((d) => listTrips(d));
  const tagNames = useQuery((d) => new Map(listRows(d, "tags", "1=1").map((x) => [x.id, x.name])));
  // A travel is out of the month's boundaries — the flights were bought weeks before, the trip may
  // straddle two months — so a list filtered to one has no period at all, and its card, not the
  // month's Income/Expenses, is what sums it up.
  const tripTag = filter.tags.length === 1 && trips.some((t) => t.tag_id === filter.tags[0]) ? filter.tags[0]! : null;
  const custom = !!(filter.from || filter.to) || !!filter.upcoming || !!tripTag;
  /** The month that narrows the list: none on Search, which looks through all of them, or once a range or a trip is picked. */
  const listPeriod = isSearch || filter.from || filter.to || tripTag ? null : period;
  // Search finds by everything a row has — tags, trip, debt, folder, shown names — typos forgiven (lib/search.ts).
  const searchIds = useSearchIds(filter.q);
  const { where, params } = buildWhere(filter, listPeriod, undefined, searchIds);
  // "Hide income" is a display preference, not a filter — but asking for income explicitly still wins,
  // so picking Income in the filter sheet never lands on a list that is empty by design.
  // Private mode (lib/privacy.ts) leaves income out of the list, unless income is what was asked for.
  const hideIncome = usePrivate() && filter.type !== "income";
  const rows = useTransactions(hideIncome ? `(${where}) AND NOT (t.transfer_id IS NULL AND t.amount_minor>0)` : where, params, 2000);
  const sorted = sortRows(rows, sort);
  const n = activeCount(filter, { accounts: inScope, period: isSearch ? null : period });
  // The travel budget at the top: the trip whose tag the list is filtered on (from its card, from
  // Budgets, or the filter sheet's Travel row), else the one running now while the list is unfiltered
  // by tag — it is what the entries being logged count against, which is the reason to be here.
  const shownTrip = filter.tags.length === 1 ? trips.find((t) => t.tag_id === filter.tags[0]) ?? null
    : !filter.tags.length && !isSearch ? trips.find((t) => !t.ended) ?? null : null;
  const base = useQuery(() => getBaseCurrency());
  // Deliberately outside the filter and the period: a Shortcut automation can write a pending entry
  // into any month, and an entry nobody ever approves is exactly the one that must stay visible.
  // Manual recurring payments whose day has passed. Like Pending, deliberately outside the filter
  // and the period: a payment you still owe is not something a month view should hide.
  // Every figure on this screen is summed per currency and only then reduced to one (`oneCurrency`):
  // a count and an amount that disagree are worse than either on its own, and money held in another
  // currency used to be dropped from all three of them without a word.
  const dueRecurring = useQuery((d) => {
    const today = todayLocal(), waitDefault = waitDefaultDays();
    const due = dueManualRules(d, today, waitDefault);
    const accounts = new Map(listRows(d, "accounts", "1=1").map((a) => [a.id, a]));
    const per = new Map<string, number>();
    for (const { rule, days } of due) {
      const currency = accounts.get(rule.account_id)?.currency;
      if (currency) per.set(currency, (per.get(currency) ?? 0) + rule.amount_minor * days.length);
    }
    // Rules whose day has come while they wait for the bank owe nothing yet, so they are counted
    // apart from the dues and never added to the sum: nothing has left the account, and a number
    // that says otherwise is the whole problem this feature exists to stop.
    return { n: due.length, per: perList(per), waiting: waitingRules(d, today, waitDefault).length };
  }, []);
  const pending = useQuery((d) => {
    const groups = d.all<{ currency: string; minor: number; n: number }>(
      `SELECT a.currency AS currency, SUM(t.amount_minor) AS minor, COUNT(*) AS n
       FROM transactions t JOIN accounts a ON a.id=t.account_id WHERE t.deleted=0 AND t.pending=1 GROUP BY a.currency`);
    return { n: groups.reduce((a, g) => a + g.n, 0), per: groups.map((g) => ({ currency: g.currency, minor: g.minor })) };
  }, []);
  // Payments marked "Split later" (core/people.ts). Like Pending, outside the filter and the period:
  // the dinner from last month still has to be split, and this is where entries are dealt with.
  const toSplit = useQuery((d) => toSplitQueue(d).length, []);
  // The one number a day needs: what the budgets leave per day until the period ends (the same
  // figure as Insights' "Until salary" card). Only for the period running now, and only with budgets.
  const nowPeriod = period.start === currentPeriod().start;
  const perDay = useQuery((d) => (nowPeriod ? daysToSalary(d, { today: anchorDay(period), startDay: getPeriodStartDay(), accountIds: scopeAccounts, budgetAccount: scopeAccount(scope) }) : null),
    [nowPeriod, period.start, scope, scopeAccounts.join(",")]);
  const perCurrency = useMemo(() => {
    const inc = new Map<string, number>(), exp = new Map<string, number>();
    for (const t of rows) {
      if (t.transfer_id) continue;   // a transfer moves your own money: neither earned nor spent
      const side = t.amount_minor > 0 ? inc : exp;
      side.set(t.currency, (side.get(t.currency) ?? 0) + t.amount_minor);
    }
    return { inc: perList(inc), exp: perList(exp) };
  }, [rows]);
  // Pending and the recurring dues are deliberately outside the filter and the period, so their
  // currencies are asked for here too rather than taken from the rows on screen.
  const currencies = useMemo(() => [...new Set([...perCurrency.inc, ...perCurrency.exp, ...pending.per, ...dueRecurring.per, ...(perDay?.per_day ?? [])].map((x) => x.currency))],
    [perCurrency, pending, dueRecurring, perDay]);
  const { rateFor, loading: fetchingRates } = useRates(currencies, base);
  // Converted at today's rate, like Net worth and Budgets: there is no rate row for most past days,
  // and what these numbers answer is what the month comes to now, not on each day it happened.
  const totals = oneCurrency([perCurrency.inc, perCurrency.exp], base, rateFor);
  const pendingSum = oneCurrency([pending.per], base, rateFor);
  const dueSum = oneCurrency([dueRecurring.per], base, rateFor);
  const perDaySum = perDay?.per_day.length ? oneCurrency([perDay.per_day], base, rateFor) : null;
  const missingRates = [...new Set([...totals.missing, ...pendingSum.missing, ...dueSum.missing])];
  /**
   * A stat, and what tapping it does (2026-12-03). Income filters the list to the month's income —
   * every currency, the same rows the number adds up — and a second tap takes the filter off. Spending
   * is most of the list already, so it only explains itself, and only when part of it had to be
   * converted: which currencies went into it and at what rate. Offering "Show them" there listed the
   * one foreign payment and read as if that were the month's spending.
   */
  const statOf = (s: { minor: number; approx: boolean; converted: { currency: string; minor: number }[] }, kind: "income" | "expense") => ({
    minor: s.minor, currency: totals.currency, approx: s.approx,
    ...(kind === "income" ? { a11y: t("transactions.incomeFilterA11y"), active: filter.type === "income" } : {}),
    onPress: kind === "income" ? () => setFilter((f) => ({ ...f, type: f.type === "income" ? null : "income" }))
      : s.approx ? () => {
      // Every currency the total is made of, its own first: listing only what was converted read as
      // if the whole total were those few dollars (2026-12-02).
      const own = perCurrency.exp.filter((c) => c.currency === totals.currency).map((c) => `${formatMinor(Math.abs(c.minor), c.currency)} ${c.currency}`);
      const lines = [...own, ...s.converted.map((c) => {
        const rate = rateFor(c.currency, totals.currency);
        const amount = formatMinor(Math.abs(c.minor), c.currency);
        return rate ? t("transactions.approx.at", { amount, currency: c.currency, rate: trimNumber(rate).replace(".", numberFormat().decimal), converted: `${formatMinor(Math.round(convertMinor(Math.abs(c.minor), c.currency, totals.currency, rate)), totals.currency)} ${totals.currency}` }) : t("transactions.approx.noRate", { amount, currency: c.currency });
      })];
      Alert.alert(t("transactions.approx.expensesTitle"), t("transactions.approx.expensesBody", { lines: lines.join("\n"), currency: totals.currency }), [{ text: t("common.ok"), style: "cancel" }]);
    } : undefined,
  });
  const dueTitle = dueRecurring.n === 0 ? t("transactions.due.expected", { count: dueRecurring.waiting }) : t("transactions.due.due", { count: dueRecurring.n });
  const dueSub = dueRecurring.n === 0 ? t("transactions.due.waiting")
    : dueRecurring.waiting ? t("transactions.due.tapMore", { count: dueRecurring.waiting }) : t("transactions.due.tap");
  const openFilter = () => router.push({ pathname: "/filter", params: { key: keys.filter, value: JSON.stringify(filter) } });
  // One chip says how the list is ordered and opens every way it can be (2026-12-03: five, not two).
  const sortKey = useMemo(() => newPickKey("txsort"), []);
  usePickResult<string>(sortKey, useCallback((v: string) => { setSort(v as TxSort); setSortGen((g) => g + 1); }, []));
  const openSort = () => router.push({ pathname: "/pick/option", params: { key: sortKey, title: t("transactions.filter.sortA11y"), selected: sort,
    options: JSON.stringify(TX_SORTS.map((v) => ({ value: v, label: t(`transactions.sort.${v}`), icon: SORT_ICON[v], color: null }))) } });
  /**
   * An empty list that says why it is empty. Every reason is something the screen is doing —
   * the account scope, the month, the filter sheet — and each of them is a pill or a badge the
   * eye slides straight past. A device that has just merged another one's data is the case that
   * made this necessary: it is scoped to the one account it was set up with, every transaction
   * that arrived belongs to the others, and "No transactions" was the only thing it said.
   */
  const narrowing = [
    scope && !isSearch ? t("transactions.empty.scope", { scope: scopeLabel(scope, accounts) }) : null,
    custom ? rangeLabel(filter.from, filter.to).toLowerCase() : isSearch ? null : t("transactions.empty.period", { period: period.subtitle ?? period.title }),
    isSearch && filter.q.trim() ? t("transactions.empty.search", { q: filter.q.trim() }) : null,
    n ? t("transactions.empty.filters", { count: n }) : null,
  ].filter(Boolean);
  // What the empty list can do about it (core emptyList.ts): clear what narrows it, go back to this
  // month, or — this month having nothing yet — open the latest month that has something. Never a
  // button that changes nothing, which is what "Show everything" was on an unfiltered current month.
  const onlyMonth = !isSearch && !custom && !n && !scope;
  const isCurrent = period.start === currentPeriod().start;
  const earlierDay = useQuery((d) => (rows.length || !onlyMonth || !isCurrent ? null : latestDayBefore(d, period.start)), [rows.length, onlyMonth, isCurrent, period.start]);
  const emptyAction = emptyListAction({ filters: isSearch ? n + (filter.q.trim() ? 1 : 0) : n, scoped: !isSearch && !!scope, isCurrent: isSearch || custom || isCurrent, earlierDay });
  const earlier = emptyAction.kind === "earlier" ? periodContaining(emptyAction.day) : null;
  const emptyList = (
    <Empty title={t("transactions.empty.title")}
      // The month alone is said plainly; anything else that narrows the list is named, so it can be undone.
      hint={onlyMonth ? (isCurrent ? t("transactions.empty.monthNow") : t("transactions.empty.month", { period: period.subtitle ?? period.title }))
        : narrowing.length ? t("transactions.empty.hint", { parts: narrowing.join(", ").replace(/\.$/, "") }) : t("transactions.list.emptyHint")}
      action={emptyAction.kind === "reset" ? { label: t("transactions.empty.action"), onPress: showEverything }
        : emptyAction.kind === "current" ? { label: t("transactions.empty.toCurrent"), onPress: () => setPeriod(currentPeriod()) }
        : earlier ? { label: t("transactions.empty.toEarlier", { period: earlier.title }), onPress: () => setPeriod(earlier) }
        : undefined} />
  );
  const pickScope = () => router.push({ pathname: "/pick/option", params: { key: keys.scope, title: t("transactions.scopeTitle"), options: JSON.stringify(scopeOptions(accounts)), selected: scope || "all" } });

  // Multi-edit. `selected` is null outside selection mode.
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const selecting = selected !== null;
  const chosen = useMemo(() => (selected ? rows.filter((t) => selected.has(t.id)) : []), [rows, selected]);
  const allChosen = rows.length > 0 && chosen.length === rows.length;
  const toggleRow = useCallback((id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; }), []);
  const toggleAll = () => setSelected(allChosen ? new Set() : new Set(rows.map((t) => t.id)));
  /** A row touched and held: selection mode, starting with that row. */
  const startSelect = useCallback((id: string) => setSelected(new Set([id])), []);
  /** Touch, hold and slide: the list hands back the whole selection (TransactionList's useDragSelect). */
  const selectMany = useCallback((ids: Set<string>) => setSelected(ids), []);
  // Switching to another tab ends selection mode. Search is on the root stack, over the tab bar, so
  // it never sees a tab switch; going back from it needs nothing: the screen is gone, and the next
  // one starts empty. The tab bar's own state, not `blur`: a sheet opened over the list — a picker,
  // the bulk preview — blurs this screen as well, and must not throw the selection away half way
  // through an edit.
  const searchRef = useRef<SearchBarCommands>(null);
  useEffect(() => {
    const tabs = navigation.getParent();
    if (!tabs || isSearch) return;
    return (tabs as unknown as { addListener: (type: "state", cb: (e: { data: { state: { index: number; routes: { name: string }[] } } }) => void) => () => void })
      .addListener("state", (e) => {
        const st = e.data.state;
        if (st.routes[st.index]?.name === "transactions") return;
        setSelected((s) => (s ? null : s));
      });
  }, [navigation, isSearch]);
  // Search opened on a category or a tag (from its editor) is there to show that list, so the
  // keyboard stays down over it; opened from the magnifying glass it is there to be typed into.
  const typing = isSearch && !p.category && !p.tag;
  // `autoFocus` alone does not always take while the push is still animating; focus again once it lands.
  useEffect(() => {
    if (!typing) return;
    return (navigation as unknown as { addListener: (type: "transitionEnd", cb: (e: { data: { closing: boolean } }) => void) => () => void })
      .addListener("transitionEnd", (e) => { if (!e.data.closing) searchRef.current?.focus(); });
  }, [navigation, typing]);
  /** The chosen rows plus the other leg of every chosen transfer: half a transfer is not a thing to edit. */
  const chosenIds = () => withTransferLegs(db, chosen.map((t) => t.id));
  /**
   * Nothing is written from this screen any more. Twelve rows changing at once has no undo and
   * leaves no trace to read afterwards, so every multi-edit goes through the preview first, which
   * lists what each row says now and would say after, and writes only when it is confirmed
   * (`/transaction/bulk`). Selection mode ends when it reports back, and stays put on Cancel.
   *
   * Only for a change that needs no picker — Confirm. Everything else answers through one, and a
   * picker hands its answer back a line before its own `router.back()`: both act on the same stack
   * in the same tick, so the preview pushed from the handler is exactly what that `back()` pops.
   * The sheet stays open on the category it opened with, the tick never moves, and changing the
   * category of a selection looks like it does nothing at all. `reviewAfterPick` is the way in
   * from there.
   */
  const review = (change: BulkChange) => {
    if (!chosen.length) return;
    router.push({ pathname: "/transaction/bulk", params: { key: keys.bulk, ids: chosenIds().join(","), change: JSON.stringify(change) } });
  };
  /**
   * The same preview, from a picker's answer: the rows are read now — the selection is what it was
   * when the question was asked — and the push waits for the sheet to be gone, because pushing into
   * an iOS dismissal is dropped outright (`DISMISS_MS`, see lib/nav.ts).
   */
  const reviewAfterPick = (change: BulkChange) => {
    if (!chosen.length) return;
    const ids = chosenIds().join(",");
    setTimeout(() => router.push({ pathname: "/transaction/bulk", params: { key: keys.bulk, ids, change: JSON.stringify(change) } }), DISMISS_MS);
  };
  usePickResult<number>(keys.bulk, useCallback(() => setSelected(null), []));
  // Move every chosen row to another day; each keeps its own time of day.
  const pickDate = () => {
    if (!chosen.length) return;
    const same = chosen.every((t) => t.date.slice(0, 10) === chosen[0]!.date.slice(0, 10)) ? chosen[0]!.date.slice(0, 10) : todayLocal();
    router.push({ pathname: "/pick/date", params: { key: keys.date, selected: same } });
  };
  usePickResult<string>(keys.date, useCallback((day: string) => reviewAfterPick({ kind: "date", day }), [chosen])); // eslint-disable-line react-hooks/exhaustive-deps
  const deleteChosen = () => {
    if (!chosen.length) return;
    const transfers = chosen.filter((x) => x.transfer_id).length;
    // Deleting asks nothing and offers the way back instead (lib/undo.ts): the rows become tombstones,
    // and Undo writes them back exactly as they were.
    void transfers;
    const ids = chosenIds();
    const rows = mutate((d) => { const was = ids.map((id) => getRow(d, "transactions", id)).filter((r) => !!r && !r.deleted); for (const id of ids) remove(d, "transactions", id); return was; });
    setSelected(null);
    offerUndo({ label: t("misc.deleted", { count: rows.length }), undo: () => mutate((d) => { for (const r of rows) save(d, "transactions", { ...r!, deleted: 0 }); }) });
  };
  const pickCategory = () => {
    if (!chosen.length) return;
    const kind = chosen.every((t) => !t.transfer_id && t.amount_minor > 0) ? "income" : "expense";
    // Same category everywhere: preselect it. Mixed: nothing is ticked ("-" matches no row and is not empty).
    const same = chosen.every((t) => t.category_id === chosen[0]!.category_id) ? chosen[0]!.category_id ?? "" : "-";
    router.push({ pathname: "/pick/category", params: { key: keys.cat, kind, selected: same } });
  };
  usePickResult<string | null>(keys.cat, useCallback((v: string | null) => reviewAfterPick({ kind: "category", category_id: v }), [chosen])); // eslint-disable-line react-hooks/exhaustive-deps
  // Tags: the picker starts with the tags every chosen row already has. Ticking adds a tag to
  // all of them, unticking one of the shared tags removes it from all; other tags are untouched.
  const shared = useMemo(() => chosen.length ? chosen.map((t) => jsonIds(t.tag_ids)).reduce((acc, ids) => acc.filter((id) => ids.includes(id))) : [], [chosen]);
  const pickTags = () => {
    if (!chosen.length) return;
    const cat = chosen.every((t) => t.category_id === chosen[0]!.category_id) ? chosen[0]!.category_id ?? "" : "";
    router.push({ pathname: "/pick/tags", params: { key: keys.tags, selected: shared.join(","), category: cat } });
  };
  usePickResult<string[]>(keys.tags, useCallback((picked: string[]) => {
    const add = picked.filter((id) => !shared.includes(id)), drop = shared.filter((id) => !picked.includes(id));
    if (!add.length && !drop.length) { setSelected(null); return; }
    reviewAfterPick({ kind: "tags", add, drop });
  }, [chosen, shared])); // eslint-disable-line react-hooks/exhaustive-deps
  // The note every chosen row gets. Whether it replaces what is there or is added as a line is
  // asked on the preview screen, where the difference can be seen row by row.
  const pickNote = () => {
    if (!chosen.length) return;
    const same = chosen.every((t) => (t.notes ?? "") === (chosen[0]!.notes ?? "")) ? chosen[0]!.notes ?? "" : "";
    router.push({ pathname: "/pick/text", params: { key: keys.note, title: t("transactions.noteTitle"), value: same, multiline: "1" } });
  };
  usePickResult<string>(keys.note, useCallback((text: string) => reviewAfterPick({ kind: "note", text, mode: "replace" }), [chosen])); // eslint-disable-line react-hooks/exhaustive-deps
  const headerButton = (label: string, onPress: () => void, bold = false) => (
    <Tap onPress={onPress} hitSlop={10} style={styles.headerText} accessibilityRole="button" accessibilityLabel={label}><ButtonText style={[styles.headerLink, bold && { fontFamily: Fonts.rounded, fontWeight: "700" }]} maxFontSizeMultiplier={1.3}>{label}</ButtonText></Tap>
  );
  const range = tripTag && filter.from === ALL_TIME && !filter.to ? "" : filter.from || filter.to ? rangeLabel(filter.from, filter.to) : filter.upcoming ? t("transactions.upcoming") : "";
  // What the screen was opened *about* — a category from Budgets, a tag or a category from its
  // editor — kept in the title beside the range. Dropped as soon as that filter is gone, so the
  // header never names something the list is no longer showing.
  const named = p.name && p.category && filter.categories.includes(p.category) ? catNameById(p.category, p.name) ?? p.name
    : p.name && p.tag && filter.tags.includes(p.tag) ? p.name : "";
  const tripName = useQuery((d) => (tripTag ? getRow(d, "tags", tripTag)?.name ?? t("transactions.travel") : ""), [tripTag]);
  const customTitle = [named || tripName, range].filter(Boolean).join(" · ");
  /**
   * The trip card on a list that already is that trip: its head shows the whole trip again and a
   * category line narrows to that category — both here, in place. Pushing them, as the card does from
   * anywhere else, stacked one copy of this list on another for every tap.
   */
  const showInTrip = (category?: string | null) => {
    setFilter((f) => ({ ...f, categories: category === undefined ? [] : [category ?? "none"] }));
    setSort("date"); setSortGen((g) => g + 1);
  };

  const chips = filterChips(filter, {
    account: (id) => acctName(accounts.find((x) => x.id === id)) ?? t("transactions.filter.account"),
    category: (id) => catNameById(id) ?? t("transactions.filter.category"),
    tag: (id) => `#${tagNames.get(id) ?? t("transactions.filter.tag")}`,
  }, inScope);
  return (
    <>
      <Stack.Screen options={{ title: selecting ? t("transactions.selected", { count: chosen.length }) : custom ? customTitle : isSearch ? named || t("transactions.searchTitle") : t("transactions.title"), headerLargeTitle: !custom,
        headerLeft: selecting ? () => headerButton(allChosen ? t("transactions.deselectAll") : t("transactions.selectAll"), toggleAll) : undefined,
        // No Select button: a row touched and held starts selecting (TransactionList). Search carries
        // its filter and sort here; on Transactions they are in the bottom bar, and this is the way to Search.
        // The app's own buttons, not the system's glass bubbles (DESIGN.md rule 11). Filter and sort
        // live in the strip over the list on both screens; this is the way to Search, or Done.
        unstable_headerRightItems: ownHeaderItems(selecting ? headerButton(t("common.done"), () => setSelected(null), true)
          : isSearch ? null
          : <IconButton icon="magnifyingglass" label={t("transactions.searchTitle")} size={36} flat onPress={() => router.push("/search")} />),
        headerSearchBarOptions: isSearch ? { ref: searchRef, placeholder: t("transactions.searchPlaceholder"), hideWhenScrolling: false, autoFocus: typing,
          onChangeText: (e) => { const text = e?.nativeEvent?.text ?? ""; setFilter((f) => (f.q === text ? f : { ...f, q: text })); },
          onCancelButtonPress: () => setFilter((f) => (f.q ? { ...f, q: "" } : f)) } : undefined }} />
      <TransactionList scrollEnabled={!draggingLog} rows={sorted} flat={sortIsFlat(sort)} incoming={!isSearch && !custom} resetKey={listKey(sortGen, listPeriod?.start ?? null)} enterFrom={enterFrom} onScroll={onScroll} selected={selected ?? undefined} onToggle={toggleRow} onSelect={startSelect} onSelectMany={selectMany} keyboardDismissMode={isSearch ? "on-drag" : undefined} empty={emptyList} header={
        <>
          {/* Same place as on Budgets: under the large title, so they scroll away with it instead of crowding the compact bar.
              Kept while selecting, only inert: taking them out moved every row under the finger up by their height. */}
          {!custom && !isSearch ? (
            <View style={[styles.pills, selecting && styles.inert]} pointerEvents={selecting ? "none" : "auto"} importantForAccessibility={selecting ? "no-hide-descendants" : "auto"}>
              <PeriodPill period={period} onPrev={() => setPeriod(shiftPeriod(period, -1))} onNext={() => setPeriod(shiftPeriod(period, 1))} onReset={() => setPeriod(currentPeriod())}
                onPick={() => router.push({ pathname: "/pick/month", params: { key: keys.month, selected: period.start } })} />
              <ScopePill label={scopeLabel(scope, accounts)} active={!!scope} onPress={pickScope} />
            </View>
          ) : null}
          {/* What the list is showing, said where it is read: the filter, the sort, every filter in force
              as a chip that takes itself off, and Clear all. */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip} style={selecting && styles.inert}
            pointerEvents={selecting ? "none" : "auto"} keyboardShouldPersistTaps="handled">
            {rows.length || n ? <Chip raised icon="line.3.horizontal.decrease" label={n ? t("transactions.bar.filters", { count: n }) : t("transactions.bar.filter")} active={n > 0} compact onPress={openFilter}
              onLongPress={resetNow} a11yLabel={n ? t("transactions.bar.filtersActiveA11y", { count: n }) : t("transactions.bar.filtersA11y")} a11yHint={t("transactions.bar.filtersHint")} /> : null}
            {/* Sorting needs two entries to sort; a filter needs entries, or a filter already on to take off. */}
            {rows.length > 1 ? <Chip raised icon={SORT_ICON[sort]} trailing="chevron.down" label={t(`transactions.sort.${sort}`)} active={sort !== "date"} compact onPress={openSort}
              a11yLabel={t("transactions.sort.a11y", { sort: t(`transactions.sort.${sort}`) })} /> : null}
            {chips.map((c) => <Chip raised key={c.key} icon={c.icon as SFSymbol} trailing="xmark" label={c.label} compact onPress={() => setFilter(c.without)}
              a11yLabel={t("transactions.filter.removeA11y", { name: c.label })} />)}
            {chips.length > 1 ? <Chip raised label={t("transactions.filter.clearAll")} compact onPress={() => setFilter({ ...EMPTY_FILTER, accounts: inScope })} /> : null}
          </ScrollView>
          {shownTrip ? <View style={[styles.trip, selecting && styles.inert]} pointerEvents={selecting ? "none" : "auto"}><TripCard budget={shownTrip} onShow={tripTag === shownTrip.tag_id ? showInTrip : undefined} /></View> : null}
          {/* First, the one answer a day needs: how much is left to spend per day. */}
          {perDaySum && perDay && !tripTag && !isSearch ? (
            <Tap onPress={() => router.navigate("/budgets")} style={styles.perDay} accessibilityRole="button"
              accessibilityLabel={t("transactions.perDay.a11y", { amount: `${formatMinor(perDaySum.totals[0]!.minor, perDaySum.currency)} ${perDaySum.currency}`, count: perDay.days })}>
              <Money secret minor={perDaySum.totals[0]!.minor} currency={perDaySum.currency} approx={perDaySum.totals[0]!.approx} maxScale={1.4}
                style={[styles.perDayAmt, perDaySum.totals[0]!.minor < 0 ? { color: C.red } : null]} />
              <Text style={styles.perDayText}>{t("transactions.perDay.line", { count: perDay.days })}</Text>
            </Tap>
          ) : null}
          {/* Totals next — the month at a glance. Then what still needs a decision: recurring you owe, then entries to check. */}
          {/* An empty search with nothing filtered is every entry ever: totals over that answer nothing. */}
          {tripTag || (isSearch && !filter.q.trim() && !n) ? null : <StatPair stats={[
            ...(hideIncome ? [] : [{ label: t("transactions.income"), ...statOf(totals.totals[0]!, "income"), color: C.green }]),
            { label: t("transactions.expenses"), ...statOf(totals.totals[1]!, "expense"), color: C.red },
          ]} />}
          {/* Same words as Net worth uses, for the same reason: a total quietly missing a currency is worse than one that admits it. */}
          {missingRates.length ? (
            <Text style={styles.ratesWarn}>{fetchingRates ? t("transactions.rates.fetching", { currencies: missingRates.join(", ") }) : t("transactions.rates.missing", { currencies: missingRates.join(", ") })}</Text>
          ) : null}
          {dueRecurring.n > 0 || dueRecurring.waiting > 0 ? (
            <Raised onPress={() => router.push("/recurring/due")} accessibilityRole="button"
              accessibilityLabel={`${dueTitle}. ${dueSub}`}
              flat radius={R.card} style={styles.banner}>
              <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.redWash]} />
              <SymbolView name={dueRecurring.n ? "repeat.circle.fill" : "hourglass.circle.fill"} size={20} tintColor={dueRecurring.n ? C.red : C.secondary} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.pendingTitle}>{dueTitle}</Text>
                <Text style={styles.pendingSub}>{dueSub}</Text>
              </View>
              {dueRecurring.n && dueSum.totals[0]!.minor ? <Money secret minor={dueSum.totals[0]!.minor} currency={dueSum.currency} approx={dueSum.totals[0]!.approx} style={styles.dueSum} /> : null}
              <SymbolView name="chevron.right" size={12} tintColor={C.tertiary} />
            </Raised>
          ) : null}
          {pending.n > 0 ? (
            <Raised onPress={() => router.push("/pending")} accessibilityRole="button" accessibilityLabel={`${t("transactions.pending.title", { count: pending.n })}. ${t("transactions.pending.sub")}`}
              flat radius={R.card} style={styles.banner}>
              <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.orangeWash]} />
              <SymbolView name="clock.badge.exclamationmark" size={20} tintColor={C.orange} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.pendingTitle}>{t("transactions.pending.title", { count: pending.n })}</Text>
                <Text style={styles.pendingSub}>{t("transactions.pending.sub")}</Text>
              </View>
              {pendingSum.totals[0]!.minor ? <Money secret minor={pendingSum.totals[0]!.minor} currency={pendingSum.currency} approx={pendingSum.totals[0]!.approx} style={styles.pendingSum} /> : null}
              <SymbolView name="chevron.right" size={12} tintColor={C.tertiary} />
            </Raised>
          ) : null}
          {toSplit > 0 && !isSearch ? (
            <Raised onPress={() => router.push("/tosplit")} accessibilityRole="button" accessibilityLabel={`${t("people.card.toSplit", { count: toSplit })}. ${t("transactions.toSplitSub")}`}
              flat radius={R.card} style={styles.banner}>
              <SymbolView name="square.split.2x1.fill" size={20} tintColor={C.tint} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.pendingTitle}>{t("people.card.toSplit", { count: toSplit })}</Text>
                <Text style={styles.pendingSub}>{t("transactions.toSplitSub")}</Text>
              </View>
              <SymbolView name="chevron.right" size={12} tintColor={C.tertiary} />
            </Raised>
          ) : null}
        </>
      } />
      {/* Nothing chosen yet: no bar at all. A `BarButton` that is merely inactive looks exactly like
          a working one — `active` only bolds its label — so a row of them above an empty selection
          reads as buttons that do nothing when tapped. The bar slides in with the first tick. */}
      <BottomBar visible={selecting ? chosen.length > 0 : visible && !isSearch}>
        {selecting ? (
          <>
            <BarButton icon="folder" label={t("transactions.bar.category")} active onPress={pickCategory} a11y={t("transactions.bar.categoryA11y", { count: chosen.length })} />
            <BarButton icon="number" active onPress={pickTags} a11y={t("transactions.bar.tagsA11y", { count: chosen.length })} />
            <BarButton icon="calendar" active onPress={pickDate} a11y={t("transactions.bar.dateA11y", { count: chosen.length })} />
            <BarButton icon="text.alignleft" active onPress={pickNote} a11y={t("transactions.bar.noteA11y", { count: chosen.length })} />
            {chosen.some((x) => x.pending) ? <BarButton icon="checkmark.circle" label={t("transactions.bar.confirm")} active onPress={() => review({ kind: "confirm" })} a11y={t("transactions.bar.confirmA11y", { count: chosen.filter((x) => x.pending).length })} /> : null}
            <BarButton icon="trash" color={C.red} onPress={deleteChosen} a11y={t("transactions.bar.deleteA11y", { count: chosen.length })} />
          </>
        ) : isPad ? <LogButton /> : null}
      </BottomBar>
      {/* On a phone Log is round and stands where it was put (FloatingLog); the bar keeps the fade. */}
      {!selecting && !isPad ? <FloatingLog visible={visible && !isSearch} onDrag={setDraggingLog} /> : null}
    </>
  );
}

const styles = themed(() => StyleSheet.create({
  inert: { opacity: 0.4 },
  // Room on the right and below for the chips' extrusion (Extrude.control).
  strip: { flexDirection: "row", alignItems: "center", gap: S.sm, paddingHorizontal: S.lg, paddingTop: S.md, paddingBottom: S.xs },
  pills: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: S.sm, paddingHorizontal: S.lg, paddingTop: S.xs },
  trip: { paddingTop: S.sm },
  // Banners are raised cards you press; the warning's colour is a wash over the solid face, so the
  // extrusion never shows through it.
  banner: { flexDirection: "row", alignItems: "center", gap: S.sm, marginHorizontal: S.lg, marginTop: S.md, paddingHorizontal: S.md, paddingVertical: S.md, minHeight: 56 },
  orangeWash: { backgroundColor: C.orangeSoft, borderRadius: R.card },
  redWash: { backgroundColor: C.redSoft, borderRadius: R.card },
  dueSum: { fontFamily: Fonts.rounded, fontSize: 17, fontWeight: "700", color: C.red },
  pendingTitle: { fontFamily: Fonts.rounded, fontSize: 17, fontWeight: "600", color: C.label },
  pendingSub: { fontSize: 13, color: C.secondary },
  pendingSum: { fontFamily: Fonts.rounded, fontSize: 17, fontWeight: "700", color: C.orange },
  headerLink: { color: C.tint, fontSize: 17 },
  // Room inside the glass capsule iOS draws around a header item: flush, the words touched its edges.
  headerText: { paddingHorizontal: 12, paddingVertical: 6 },
  // As much room above as below, and the line centred in its height: with S.xs on top it sat on the
  // chips above it and floated off the totals under it (2026-12-03).
  perDay: { flexDirection: "row", alignItems: "baseline", alignContent: "center", flexWrap: "wrap", columnGap: S.sm, paddingHorizontal: S.xl, paddingVertical: S.md, minHeight: 44 },
  perDayAmt: { ...Type.title3 },
  perDayText: { ...Type.footnote, color: C.secondary },
  ratesWarn: { color: C.orange, fontSize: 12, paddingHorizontal: S.xl, paddingBottom: S.xs },
}));
