import { offerUndo } from "@/lib/undo";
import { usePerfJank, usePerfScreen } from "@/lib/perf";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Raised } from "@/kit/Raised";
import { Alert } from "@/kit/Dialog";
import * as Haptics from "expo-haptics";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { Stack, router, useLocalSearchParams, useNavigation } from "expo-router";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { convertMinor, daysToSalary, dueManualRules, emptyListAction, latestDayBefore, formatMinor, getRow, waitingRules, jsonIds, listRows, listTrips, numberFormat, oneCurrency, remove, save, toSplitQueue, trimNumber, withTransferLegs, friendShares, removeShare, undoRemoveShare, type BulkChange, type RemovedShare } from "@kopiyka/core";
import type { SearchBarCommands } from "react-native-screens";
import { db } from "@/db";
import { mutate, useQuery } from "@/store";
import { newPickKey, usePickResult } from "@/store/pick";
import { TX_SORTS, TransactionList, sortIsFlat, sortRows, useTransactions, type TxSort } from "@/components/TransactionList";
import { BarButton, BottomBar, FloatingLog, LogButton, useScrollHide } from "@/components/BottomBar";
import { isPad } from "@/constants/layout";
import { PeriodPill, periodBar } from "@/components/PeriodPill";
import { TripCard } from "@/components/TripCard";
import { ScopePill } from "@/components/ScopePill";
import { ButtonText, Chip, Empty, Money, StatPair, Tap } from "@/components/ui";
import { FestiveTree, Garland, useFestive } from "@/components/Festive";
import { IconButton, ownHeaderItems } from "@/kit/IconButton";
import { scrollToTop } from "@/lib/bridge";
import { C, Extrude, R, S, Type, themed, Fonts } from "@/constants/theme";
import { ALL_TIME, EMPTY_FILTER, activeCount, buildWhere, filterChips, rangeLabel, type TxFilter, type TxType, sameFilter, parseFilter } from "@/lib/filters";
import { monthOnly } from "@/lib/monthFilter";
import { todayLocal } from "@/lib/dates";
import { onCreated } from "@/lib/justCreated";
import { anchorDay, currentPeriod, getPeriodStartDay, getSelectedPeriod, periodContaining, shiftPeriod, usePeriod, type Period } from "@/lib/period";
import { ENTER_WINDOW_MS, filterShape, listKey, slideDirection } from "@/lib/listMotion";
import { getBaseCurrency, useRates } from "@/lib/rates";
import { getBudgetScope, getShowPerDay, setBudgetScope, waitDefaultDays } from "@/lib/settings";
import { scopeAccount, scopeAccountIds, scopeLabel, scopeOptions } from "@/lib/scope";
import { markBooted } from "@/lib/boot";
import { DISMISS_MS } from "@/lib/nav";
import { useTabGesture } from "@/kit/tabGestures";
import { t } from "@/i18n";
import { usePrivate } from "@/lib/privacy";
import { acctName, catNameById } from "@/lib/names";
import { useSearchIds } from "@/lib/search";


const NO_ACCOUNTS: string[] = [];

const perList = (m: Map<string, number>) => [...m].map(([currency, minor]) => ({ currency, minor }));

type Params = { category?: string; tag?: string; q?: string; name?: string; from?: string; to?: string; accounts?: string; type?: TxType; filter?: string; nonce?: string; back?: string };

const CHIP_IN = FadeIn.duration(180);
const CHIP_OUT = FadeOut.duration(140);

const SORT_ICON: Record<TxSort, SFSymbol> = { date: "calendar", oldest: "calendar.badge.clock", amount: "arrow.down.to.line", smallest: "arrow.up.to.line", name: "textformat" };

export default function TransactionsTab() {
  usePerfScreen("transactions"); usePerfJank("transactions");
  return <TransactionsScreen isSearch={false} />;
}

export function TransactionsScreen({ isSearch }: { isSearch: boolean }) {
  const p = useLocalSearchParams<Params>();
  const festive = useFestive();
  const [period, setSharedPeriod] = usePeriod();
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
  useEffect(() => { markBooted(); }, []);
  const scope = useQuery(() => getBudgetScope());
  const scopeAccounts = useQuery((db) => scopeAccountIds(scope, listRows(db, "accounts", "deleted=0")), [scope]);
  const accounts = useQuery((db) => listRows(db, "accounts", "deleted=0 AND archived=0", [], "sort, name"));
  const inScope = isSearch ? NO_ACCOUNTS : scopeAccounts;
  const fromParams = useCallback((): TxFilter => {
    const given = parseFilter(p.filter);
    const f = given ?? { ...EMPTY_FILTER, q: p.q ?? "", categories: p.category ? [p.category] : [], tags: p.tag ? [p.tag] : [], accounts: p.accounts ? p.accounts.split(",").filter(Boolean) : p.tag ? [] : inScope, type: p.type ?? null, from: p.from ?? null, to: p.to ?? null };
    return isSearch ? f : monthOnly(f);
  }, [p.filter, p.q, p.category, p.tag, p.accounts, p.type, p.from, p.to, inScope, isSearch]);
  const [filter, setFilter] = useState<TxFilter>(fromParams);
  const [sort, setSort] = useState<TxSort>("date");
  const [sortGen, setSortGen] = useState(0);
  const [draggingLog, setDraggingLog] = useState(false);
  const scopeKey = inScope.join(",");
  const [seen, setSeen] = useState({ scope: scopeKey, nonce: p.nonce });
  if (seen.nonce !== p.nonce || seen.scope !== scopeKey) {
    setSeen({ scope: scopeKey, nonce: p.nonce });
    if (seen.nonce !== p.nonce && p.nonce) { setFilter(fromParams()); setSort("date"); setSortGen((g) => g + 1); }
    else setFilter((f) => ({ ...f, accounts: inScope }));
  }
  const navigation = useNavigation();
  const onScreen = useRef({ filter, sort });
  useEffect(() => { onScreen.current = { filter, sort }; }, [filter, sort]);
  const shown = useRef({ filter, period, sort: "date" as TxSort });
  useEffect(() => { shown.current = { filter, period, sort }; }, [filter, period, sort]);
  const [flash, setFlash] = useState<string | null>(null);
  useEffect(() => {
    if (isSearch) return;
    return onCreated(({ id, date }) => {
      const tabs = navigation.getParent()?.getState();
      if (tabs && tabs.routes[tabs.index]?.name !== "transactions") return;
      const day = date.slice(0, 10);
      const { filter: f, period: per } = shown.current;
      if (!f.from && !f.to && (day < per.start || day >= per.end)) setPeriod(periodContaining(day));
      setFlash(id);
    });
  }, [isSearch, navigation, setPeriod]);
  const showEverything = useCallback(() => {
    setBudgetScope("");
    setFilter({ ...EMPTY_FILTER });
    setPeriod(currentPeriod());
    setSort("date"); setSortGen((g) => g + 1);
  }, [setPeriod]);
  const clearFilters = useCallback((inScope: string[]) => {
    setFilter((f) => ({ ...EMPTY_FILTER, q: f.q, accounts: inScope }));
    setSort("date"); setSortGen((g) => g + 1);
  }, []);
  const resetNow = useCallback((full = false) => {
    const inScope = isSearch ? NO_ACCOUNTS : scopeAccountIds(getBudgetScope(), listRows(db, "accounts", "deleted=0"));
    const { filter: f, period: per, sort: sortWas } = shown.current;
    const count = activeCount(f, { accounts: inScope, period: isSearch ? null : per });
    const scopeWas = getBudgetScope();
    const scoped = !isSearch && !!scopeWas, month = !isSearch && per.start !== currentPeriod().start;
    if (!count && !scoped && !month && sortWas === "date") return false;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const everything = full || !count;
    if (everything && !isSearch) showEverything(); else clearFilters(inScope);
    if (full) void scrollToTop();
    offerUndo({
      label: !count || (everything && (scoped || month)) ? t("transactions.reset.defaults") : t("transactions.reset.cleared", { count }),
      undo: () => {
        if (everything && !isSearch) { setBudgetScope(scopeWas); setPeriod(per); }
        setFilter(f); setSort(sortWas); setSortGen((g) => g + 1);
      },
    });
    return true;
  }, [clearFilters, showEverything, isSearch, setPeriod]);
  useTabGesture("transactions", "long", isSearch ? null : () => resetNow(true));
  useEffect(() => {
    const tabs = navigation.getParent();
    if (!tabs || isSearch) return;
    const scoped = () => scopeAccountIds(getBudgetScope(), listRows(db, "accounts", "deleted=0"));
    const tabNav = tabs as unknown as { addListener: (type: string, cb: () => void) => () => void; getState: () => { index: number; routes: { name: string }[] } };
    return tabNav.addListener("tabPress", () => {
      const st = tabNav.getState();
      if (st.routes[st.index]?.name === "transactions" && !navigation.isFocused()) return;
      if (navigation.isFocused()) return;
      const fresh = { ...EMPTY_FILTER, accounts: scoped() };
      if (sameFilter(onScreen.current.filter, fresh) && onScreen.current.sort === "date") return;
      setFilter(fresh);
      setSort("date"); setSortGen((g) => g + 1);
    });
  }, [navigation, isSearch]);
  const keys = useMemo(() => ({ filter: newPickKey("filter"), month: newPickKey("month"), scope: newPickKey("scope"), cat: newPickKey("mcat"), tags: newPickKey("mtags"), date: newPickKey("mdate"), note: newPickKey("mnote"), bulk: newPickKey("mbulk") }), []);
  usePickResult<TxFilter>(keys.filter, useCallback((f: TxFilter) => setFilter(isSearch ? f : monthOnly(f)), [isSearch]));
  usePickResult<string>(keys.scope, useCallback((v: string) => setBudgetScope(v === "all" ? "" : v), []));
  usePickResult<string>(keys.month, useCallback((d: string) => setPeriod(periodContaining(`${d.slice(0, 8)}${String(Math.min(getPeriodStartDay(), 28)).padStart(2, "0")}`)), [setPeriod]));
  const { visible, onScroll } = useScrollHide();

  const trips = useQuery((d) => listTrips(d));
  const tagNames = useQuery((d) => new Map(listRows(d, "tags", "1=1").map((x) => [x.id, x.name])));
  const tripTag = filter.tags.length === 1 && trips.some((t) => t.tag_id === filter.tags[0]) ? filter.tags[0]! : null;
  const custom = isSearch && (!!(filter.from || filter.to) || !!filter.upcoming || !!tripTag);
  const listPeriod = isSearch ? null : period;
  const searchIds = useSearchIds(filter.q);
  const { where, params } = buildWhere(filter, listPeriod, undefined, searchIds);
  const hideIncome = usePrivate() && filter.type !== "income";
  const rows = useTransactions(hideIncome ? `(${where}) AND NOT (t.transfer_id IS NULL AND t.amount_minor>0)` : where, params, 2000);
  const sorted = sortRows(rows, sort);
  const n = activeCount(filter, { accounts: inScope, period: isSearch ? null : period });
  const shownTrip = filter.tags.length === 1 ? trips.find((t) => t.tag_id === filter.tags[0]) ?? null
    : !filter.tags.length && !isSearch ? trips.find((t) => !t.ended) ?? null : null;
  const base = useQuery(() => getBaseCurrency());
  const dueRecurring = useQuery((d) => {
    const today = todayLocal(), waitDefault = waitDefaultDays();
    const due = dueManualRules(d, today, waitDefault);
    const accounts = new Map(listRows(d, "accounts", "1=1").map((a) => [a.id, a]));
    const per = new Map<string, number>();
    for (const { rule, days } of due) {
      const currency = accounts.get(rule.account_id)?.currency;
      if (currency) per.set(currency, (per.get(currency) ?? 0) + rule.amount_minor * days.length);
    }
    return { n: due.length, per: perList(per), waiting: waitingRules(d, today, waitDefault).length };
  }, []);
  const pending = useQuery((d) => {
    const groups = d.all<{ currency: string; minor: number; n: number }>(
      `SELECT a.currency AS currency, SUM(t.amount_minor) AS minor, COUNT(*) AS n
       FROM transactions t JOIN accounts a ON a.id=t.account_id WHERE t.deleted=0 AND t.pending=1 GROUP BY a.currency`);
    return { n: groups.reduce((a, g) => a + g.n, 0), per: groups.map((g) => ({ currency: g.currency, minor: g.minor })) };
  }, []);
  const toSplit = useQuery((d) => toSplitQueue(d).length, []);
  const nowPeriod = period.start === currentPeriod().start;
  const showPerDay = useQuery(() => getShowPerDay());
  const perDay = useQuery((d) => (nowPeriod ? daysToSalary(d, { today: anchorDay(period), startDay: getPeriodStartDay(), accountIds: scopeAccounts, budgetAccount: scopeAccount(scope) }) : null),
    [nowPeriod, period.start, scope, scopeAccounts.join(",")]);
  const perCurrency = useMemo(() => {
    const inc = new Map<string, number>(), exp = new Map<string, number>();
    for (const t of rows) {
      if (t.transfer_id) continue;
      const side = t.amount_minor > 0 ? inc : exp;
      side.set(t.currency, (side.get(t.currency) ?? 0) + t.amount_minor);
    }
    return { inc: perList(inc), exp: perList(exp) };
  }, [rows]);
  const currencies = useMemo(() => [...new Set([...perCurrency.inc, ...perCurrency.exp, ...pending.per, ...dueRecurring.per, ...(perDay?.per_day ?? [])].map((x) => x.currency))],
    [perCurrency, pending, dueRecurring, perDay]);
  const { rateFor, loading: fetchingRates } = useRates(currencies, base);
  const totals = oneCurrency([perCurrency.inc, perCurrency.exp], base, rateFor);
  const pendingSum = oneCurrency([pending.per], base, rateFor);
  const dueSum = oneCurrency([dueRecurring.per], base, rateFor);
  const perDaySum = perDay?.per_day.length ? oneCurrency([perDay.per_day], base, rateFor) : null;
  const missingRates = [...new Set([...totals.missing, ...pendingSum.missing, ...dueSum.missing])];
  const statOf = (s: { minor: number; approx: boolean; converted: { currency: string; minor: number }[] }, kind: "income" | "expense") => ({
    minor: s.minor, currency: totals.currency, approx: s.approx,
    ...(kind === "income" ? { a11y: t("transactions.incomeFilterA11y"), active: filter.type === "income" } : {}),
    onPress: kind === "income" ? () => setFilter((f) => ({ ...f, type: f.type === "income" ? null : "income" }))
      : s.approx ? () => {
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
  const openFilter = () => router.push({ pathname: "/filter", params: { key: keys.filter, value: JSON.stringify(filter), ...(isSearch ? {} : { month: period.subtitle ?? period.title }) } });
  const sortKey = useMemo(() => newPickKey("txsort"), []);
  usePickResult<string>(sortKey, useCallback((v: string) => { setSort(v as TxSort); setSortGen((g) => g + 1); }, []));
  const openSort = () => router.push({ pathname: "/pick/option", params: { key: sortKey, title: t("transactions.filter.sortA11y"), selected: sort,
    options: JSON.stringify(TX_SORTS.map((v) => ({ value: v, label: t(`transactions.sort.${v}`), icon: SORT_ICON[v], color: null }))) } });
  const narrowing = [
    scope && !isSearch ? t("transactions.empty.scope", { scope: scopeLabel(scope, accounts) }) : null,
    custom ? rangeLabel(filter.from, filter.to).toLowerCase() : isSearch ? null : t("transactions.empty.period", { period: period.subtitle ?? period.title }),
    isSearch && filter.q.trim() ? t("transactions.empty.search", { q: filter.q.trim() }) : null,
    n ? t("transactions.empty.filters", { count: n }) : null,
  ].filter(Boolean);
  const onlyMonth = !isSearch && !custom && !n && !scope;
  const isCurrent = period.start === currentPeriod().start;
  const earlierDay = useQuery((d) => (rows.length || !onlyMonth || !isCurrent ? null : latestDayBefore(d, period.start)), [rows.length, onlyMonth, isCurrent, period.start]);
  const emptyAction = emptyListAction({ filters: isSearch ? n + (filter.q.trim() ? 1 : 0) : n, scoped: !isSearch && !!scope, isCurrent: isSearch || custom || isCurrent, earlierDay });
  const earlier = emptyAction.kind === "earlier" ? periodContaining(emptyAction.day) : null;
  const emptyList = (
    <Empty title={t("transactions.empty.title")}
      hint={onlyMonth ? (isCurrent ? t("transactions.empty.monthNow") : t("transactions.empty.month", { period: period.subtitle ?? period.title }))
        : narrowing.length ? t("transactions.empty.hint", { parts: narrowing.join(", ").replace(/\.$/, "") }) : t("transactions.list.emptyHint")}
      action={emptyAction.kind === "reset" ? { label: t("transactions.empty.action"), onPress: showEverything }
        : emptyAction.kind === "current" ? { label: t("transactions.empty.toCurrent"), onPress: () => setPeriod(currentPeriod()) }
        : earlier ? { label: t("transactions.empty.toEarlier", { period: earlier.title }), onPress: () => setPeriod(earlier) }
        : undefined} />
  );
  const pickScope = () => router.push({ pathname: "/pick/option", params: { key: keys.scope, title: t("transactions.scopeTitle"), options: JSON.stringify(scopeOptions(accounts)), selected: scope || "all" } });

  const [selected, setSelected] = useState<Set<string> | null>(null);
  const selecting = selected !== null;
  const chosen = useMemo(() => (selected ? rows.filter((t) => selected.has(t.id)) : []), [rows, selected]);
  const allChosen = rows.length > 0 && chosen.length === rows.length;
  const toggleRow = useCallback((id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; }), []);
  const toggleAll = () => setSelected(allChosen ? new Set() : new Set(rows.map((t) => t.id)));
  const startSelect = useCallback((id: string) => setSelected(new Set([id])), []);
  const selectMany = useCallback((ids: Set<string>) => setSelected(ids), []);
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
  const typing = isSearch && !p.category && !p.tag && !p.q && !p.from;
  useEffect(() => {
    if (!isSearch || !p.q) return;
    const id = setTimeout(() => searchRef.current?.setText(p.q!), 0);
    return () => clearTimeout(id);
  }, [isSearch, p.q, p.nonce]);
  useEffect(() => {
    if (!typing) return;
    return (navigation as unknown as { addListener: (type: "transitionEnd", cb: (e: { data: { closing: boolean } }) => void) => () => void })
      .addListener("transitionEnd", (e) => { if (!e.data.closing) searchRef.current?.focus(); });
  }, [navigation, typing]);
  const chosenIds = () => withTransferLegs(db, chosen.map((t) => t.id));
  const review = (change: BulkChange) => {
    if (!chosen.length) return;
    router.push({ pathname: "/transaction/bulk", params: { key: keys.bulk, ids: chosenIds().join(","), change: JSON.stringify(change) } });
  };
  const reviewAfterPick = (change: BulkChange) => {
    if (!chosen.length) return;
    const ids = chosenIds().join(",");
    setTimeout(() => router.push({ pathname: "/transaction/bulk", params: { key: keys.bulk, ids, change: JSON.stringify(change) } }), DISMISS_MS);
  };
  usePickResult<number>(keys.bulk, useCallback(() => setSelected(null), []));
  const pickDate = () => {
    if (!chosen.length) return;
    const same = chosen.every((t) => t.date.slice(0, 10) === chosen[0]!.date.slice(0, 10)) ? chosen[0]!.date.slice(0, 10) : todayLocal();
    router.push({ pathname: "/pick/date", params: { key: keys.date, selected: same } });
  };
  usePickResult<string>(keys.date, useCallback((day: string) => reviewAfterPick({ kind: "date", day }), [chosen])); // eslint-disable-line react-hooks/exhaustive-deps
  const deleteChosen = () => {
    if (!chosen.length) return;
    const transfers = chosen.filter((x) => x.transfer_id).length;
    void transfers;
    const ids = chosenIds();
    const { rows, shares } = mutate((d) => {
      const was = ids.map((id) => getRow(d, "transactions", id)).filter((r) => !!r && !r.deleted);
      const gone = ids.flatMap((id) => friendShares(d, id)).map((r) => removeShare(d, r.id)).filter((x): x is RemovedShare => !!x);
      for (const id of ids) remove(d, "transactions", id);
      return { rows: was, shares: gone };
    });
    setSelected(null);
    offerUndo({ label: t("misc.deleted", { count: rows.length }), undo: () => mutate((d) => {
      for (const r of rows) save(d, "transactions", { ...r!, deleted: 0 });
      for (const x of shares) undoRemoveShare(d, x);
    }) });
  };
  const pickCategory = () => {
    if (!chosen.length) return;
    const kind = chosen.every((t) => !t.transfer_id && t.amount_minor > 0) ? "income" : "expense";
    const same = chosen.every((t) => t.category_id === chosen[0]!.category_id) ? chosen[0]!.category_id ?? "" : "-";
    router.push({ pathname: "/pick/category", params: { key: keys.cat, kind, selected: same } });
  };
  usePickResult<string | null>(keys.cat, useCallback((v: string | null) => reviewAfterPick({ kind: "category", category_id: v }), [chosen])); // eslint-disable-line react-hooks/exhaustive-deps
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
  const named = p.name && p.category && filter.categories.includes(p.category) ? catNameById(p.category, p.name) ?? p.name
    : p.name && p.tag && filter.tags.includes(p.tag) ? p.name
    : p.name && p.q && filter.q === p.q ? p.name : "";
  const tripName = useQuery((d) => (tripTag ? getRow(d, "tags", tripTag)?.name ?? t("transactions.travel") : ""), [tripTag]);
  const customTitle = [named || tripName, range].filter(Boolean).join(" · ");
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
        headerLeft: selecting ? () => headerButton(allChosen ? t("transactions.deselectAll") : t("transactions.selectAll"), toggleAll)
          : isSearch && p.back === "1" ? () => <IconButton icon="chevron.left" label={t("common.back")} size={36} flat onPress={() => router.back()} /> : undefined,
        unstable_headerRightItems: ownHeaderItems(selecting ? headerButton(t("common.done"), () => setSelected(null), true)
          : isSearch ? null
          : <IconButton icon="magnifyingglass" label={t("transactions.searchTitle")} size={36} flat onPress={() => router.push("/search")} />),
        headerSearchBarOptions: isSearch ? { ref: searchRef, hideNavigationBar: false, placeholder: t("transactions.searchPlaceholder"), hideWhenScrolling: false, autoFocus: typing,
          onChangeText: (e) => { const text = e?.nativeEvent?.text ?? ""; setFilter((f) => (f.q === text ? f : { ...f, q: text })); },
          onCancelButtonPress: () => setFilter((f) => (f.q ? { ...f, q: "" } : f)) } : undefined }} />
      <TransactionList scrollEnabled={!draggingLog} rows={sorted} flat={sortIsFlat(sort)} incoming={!isSearch && !custom} resetKey={listKey(sortGen, listPeriod?.start ?? null, filterShape(filter, sort))} enterFrom={enterFrom} onScroll={onScroll} selected={selected ?? undefined} onToggle={toggleRow} onSelect={startSelect} onSelectMany={selectMany} flash={flash} onFlashed={() => setFlash(null)} keyboardDismissMode={isSearch ? "on-drag" : undefined} empty={emptyList} footer={festive && !isSearch ? <FestiveTree /> : undefined} header={
        <>
          {festive && !isSearch ? <Garland /> : null}
          {!custom && !isSearch ? (
            <View style={[styles.pills, selecting && styles.inert]} pointerEvents={selecting ? "none" : "auto"} importantForAccessibility={selecting ? "no-hide-descendants" : "auto"}>
              <PeriodPill period={period} onPrev={() => setPeriod(shiftPeriod(period, -1))} onNext={() => setPeriod(shiftPeriod(period, 1))} onReset={() => setPeriod(currentPeriod())}
                onPick={() => router.push({ pathname: "/pick/month", params: { key: keys.month, selected: period.start, now: currentPeriod().start } })} />
              <ScopePill label={scopeLabel(scope, accounts)} active={!!scope} onPress={pickScope} />
            </View>
          ) : null}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip} style={selecting && styles.inert}
            pointerEvents={selecting ? "none" : "auto"} keyboardShouldPersistTaps="handled">
            {rows.length || n ? <Chip raised icon="line.3.horizontal.decrease" label={n ? t("transactions.bar.filtersLabel") : t("transactions.bar.filter")} count={n} active={n > 0} compact onPress={openFilter}
              onLongPress={() => resetNow()} a11yLabel={n ? t("transactions.bar.filtersActiveA11y", { count: n }) : t("transactions.bar.filtersA11y")} a11yHint={t("transactions.bar.filtersHint")} /> : null}
            {rows.length > 1 ? <Chip raised icon={SORT_ICON[sort]} trailing="chevron.down" label={t(`transactions.sort.${sort}`)} active={sort !== "date"} compact onPress={openSort}
              a11yLabel={t("transactions.sort.a11y", { sort: t(`transactions.sort.${sort}`) })} /> : null}
            {chips.map((c) => <Animated.View key={c.key} entering={CHIP_IN} exiting={CHIP_OUT}><Chip raised icon={c.icon as SFSymbol} trailing="xmark" label={c.label} compact onPress={() => setFilter(c.without)}
              a11yLabel={t("transactions.filter.removeA11y", { name: c.label })} /></Animated.View>)}
            {chips.length > 1 ? <Animated.View entering={CHIP_IN} exiting={CHIP_OUT}><Chip raised label={t("transactions.filter.clearAll")} compact onPress={() => setFilter({ ...EMPTY_FILTER, accounts: inScope })} /></Animated.View> : null}
          </ScrollView>
          {perDaySum && perDay && showPerDay && !tripTag && !isSearch ? (
            <Tap onPress={() => router.navigate("/budgets")} style={styles.perDay} accessibilityRole="button"
              accessibilityLabel={t("transactions.perDay.a11y", { amount: `${formatMinor(perDaySum.totals[0]!.minor, perDaySum.currency)} ${perDaySum.currency}`, count: perDay.days })}>
              <Money secret minor={perDaySum.totals[0]!.minor} currency={perDaySum.currency} approx={perDaySum.totals[0]!.approx} maxScale={1.4}
                style={[styles.perDayAmt, perDaySum.totals[0]!.minor < 0 ? { color: C.red } : null]} />
              <Text style={styles.perDayText}>{t("transactions.perDay.line", { count: perDay.days })}</Text>
            </Tap>
          ) : null}
          {tripTag || (isSearch && !filter.q.trim() && !n) ? null : <StatPair stats={[
            ...(hideIncome ? [] : [{ label: t("transactions.income"), ...statOf(totals.totals[0]!, "income"), color: C.green }]),
            { label: t("transactions.expenses"), ...statOf(totals.totals[1]!, "expense"), color: C.red },
          ]} />}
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
              size="card" face={C.card} under={C.orange} radius={R.card} style={[styles.banner, styles.raisedBanner]}>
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
          {shownTrip ? <View style={[styles.trip, selecting && styles.inert]} pointerEvents={selecting ? "none" : "auto"}><TripCard budget={shownTrip} foldable={!tripTag} onShow={tripTag === shownTrip.tag_id ? showInTrip : undefined} /></View> : null}
        </>
      } />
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
      {!selecting && !isPad ? <FloatingLog visible={visible && !isSearch} onDrag={setDraggingLog} /> : null}
    </>
  );
}

const styles = themed(() => StyleSheet.create({
  inert: { opacity: 0.4 },
  strip: { flexDirection: "row", alignItems: "center", gap: S.sm, paddingHorizontal: S.lg, paddingTop: S.md, paddingBottom: S.xs },
  pills: periodBar,
  trip: { paddingTop: S.sm },
  banner: { flexDirection: "row", alignItems: "center", gap: S.sm, marginHorizontal: S.lg, marginTop: S.md, paddingHorizontal: S.md, paddingVertical: S.md, minHeight: 56 },
  orangeWash: { backgroundColor: C.orangeSoft, borderRadius: R.card },
  raisedBanner: { marginRight: S.lg + Extrude.card.x, marginBottom: Extrude.card.y },
  redWash: { backgroundColor: C.redSoft, borderRadius: R.card },
  dueSum: { fontFamily: Fonts.rounded, fontSize: 17, fontWeight: "700", color: C.red },
  pendingTitle: { fontFamily: Fonts.rounded, fontSize: 17, fontWeight: "600", color: C.label },
  pendingSub: { fontSize: 13, color: C.secondary },
  pendingSum: { fontFamily: Fonts.rounded, fontSize: 17, fontWeight: "700", color: C.orange },
  headerLink: { fontFamily: Fonts.rounded, color: C.tint, fontSize: 17 },
  headerText: { paddingHorizontal: 12, paddingVertical: 6 },
  perDay: { flexDirection: "row", alignItems: "baseline", alignContent: "center", flexWrap: "wrap", columnGap: S.sm, paddingHorizontal: S.xl, paddingVertical: S.md, minHeight: 44 },
  perDayAmt: { ...Type.title3 },
  perDayText: { ...Type.footnote, color: C.secondary },
  ratesWarn: { color: C.orange, fontSize: 12, paddingHorizontal: S.xl, paddingBottom: S.xs },
}));
