import { Fragment, useCallback, useMemo, useState, type ReactNode } from "react";
import { HIDDEN, isPrivate, secretMinor, usePrivate } from "@/lib/privacy";
import { IconButton, ownHeaderItems } from "@/kit/IconButton";
import { useTabBarScroll } from "@/kit/tabBarMotion";
import { useTabGesture } from "@/kit/tabGestures";
import { usePerfJank, usePerfScreen } from "@/lib/perf";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { Collapsible } from "@/components/Collapsible";
import Reanimated, { FadeIn, FadeOut, LinearTransition } from "react-native-reanimated";
import { Stack, router } from "expo-router";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { budgetRows, categorySpend, convertMinor, listRows, listTrips, oneCurrency, sumInBase, tagSpend, tripTagIds } from "@kopiyka/core";
import { useQuery } from "@/store";
import { newPickKey, usePickResult } from "@/store/pick";
import { OwedCard } from "@/components/OwedCard";
import { AmountPill, Card, CategoryIcon, CategoryIconStack, Empty, Money, PressCard, ProgressBar, SectionHeader, StatPair, Tap, ButtonText, useLargeText, AppearList } from "@/components/ui";
import { PeriodPill, periodBar } from "@/components/PeriodPill";
import { TripCard } from "@/components/TripCard";
import { ScopePill } from "@/components/ScopePill";
import { C, R, S, themed, Fonts } from "@/constants/theme";
import { todayLocal } from "@/lib/dates";
import { currentPeriod, getPeriodStartDay, periodContaining, shiftPeriod, usePeriod } from "@/lib/period";
import { getBaseCurrency, useRates } from "@/lib/rates";
import { useCloudRefresh } from "@/lib/backup";
import { getBudgetScope, getBudgetsSections, setBudgetScope, type BudgetsSection } from "@/lib/settings";
import { scopeAccount, scopeAccountIds, scopeLabel, scopeOptions } from "@/lib/scope";
import { catName } from "@/lib/names";
import { tripLook } from "@/lib/travel";
import { budgetLook } from "@/lib/budgetName";
import { t } from "@/i18n";
import { freshNonce } from "@/lib/nav";

type Line = { id: string | null; name: string; spent: number; icon: string | null; color: string | null };
type Group = Line & { currency: string; children: Line[]; trip?: string; debts?: boolean; approx?: boolean };

function mergeCurrencies(groups: Group[], base: string, rateFor: (from: string, to: string) => number | null): Group[] {
  const keyOf = (g: Group) => (g.trip ? `trip:${g.trip}` : g.debts ? "debts" : g.id ?? "none");
  const out = new Map<string, Group>(), alone: Group[] = [];
  for (const g of groups) {
    const rate = g.currency === base ? 1 : rateFor(g.currency, base);
    if (rate === null) { alone.push(g); continue; }
    const k = keyOf(g), seen = out.get(k);
    if (!seen) { out.set(k, g); continue; }
    const into = (minor: number, cur: string) => (cur === base ? minor : Math.round(convertMinor(minor, cur, base, cur === g.currency ? rate : rateFor(cur, base) ?? 1)));
    const children = new Map<string | null, Line>();
    for (const [ch, cur] of [...seen.children.map((c) => [c, seen.currency] as const), ...g.children.map((c) => [c, g.currency] as const)]) {
      const was = children.get(ch.id);
      children.set(ch.id, { ...ch, spent: (was?.spent ?? 0) + into(ch.spent, cur) });
    }
    out.set(k, { ...seen, currency: base, approx: true, spent: into(seen.spent, seen.currency) + into(g.spent, g.currency),
      children: [...children.values()].sort((a, b) => b.spent - a.spent) });
  }
  return [...out.values(), ...alone].sort((a, b) => b.spent - a.spent);
}

export default function BudgetsScreen() {
  usePrivate();
  const onTabScroll = useTabBarScroll();
  usePerfScreen("budgets"); usePerfJank("budgets");
  const [period, setPeriod] = usePeriod();
  const { start, end } = period;
  const ended = end <= useQuery(() => todayLocal());
  const stacked = useLargeText();
  const base = useQuery(() => getBaseCurrency());
  const scope = useQuery(() => getBudgetScope());
  const accounts = useQuery((db) => listRows(db, "accounts", "deleted=0 AND archived=0", [], "sort, name"));
  const scopeIds = useMemo(() => scopeAccountIds(scope, accounts), [scope, accounts]);
  const budgetAccount = scopeAccount(scope);
  const scopeName = scopeLabel(scope, accounts);
  const keys = useMemo(() => ({ scope: newPickKey("scope"), month: newPickKey("month") }), []);
  usePickResult<string>(keys.scope, useCallback((v: string) => setBudgetScope(v === "all" ? "" : v), []));
  usePickResult<string>(keys.month, useCallback((d: string) => setPeriod(periodContaining(`${d.slice(0, 8)}${String(Math.min(getPeriodStartDay(), 28)).padStart(2, "0")}`)), [setPeriod]));
  const addBudget = () => router.push({ pathname: "/budget/edit", params: { id: "new", ...(budgetAccount ? { account: budgetAccount } : {}) } });
  useTabGesture("budgets", "long", addBudget);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const pickScope = () => router.push({ pathname: "/pick/option", params: { key: keys.scope, title: t("budgets.scopePicker"), options: JSON.stringify(scopeOptions(accounts)), selected: scope || "all" } });

  const { refreshing, onRefresh } = useCloudRefresh();
  const pastTrips = useQuery((db) => listTrips(db)).filter((x) => {
    if (!x.ended) return false;
    const last = (x.ends && x.ends < x.ended ? x.ends : x.ended).slice(0, 10);
    return x.starts.slice(0, 10) < end && last >= start;
  });
  const [pastOpen, setPastOpen] = useState(false);
  const data = useQuery((db) => {
    const cats = new Map(listRows(db, "categories", "1=1").map((c) => [c.id, c]));
    const tags = new Map(listRows(db, "tags", "1=1").map((x) => [x.id, x]));
    const nm = (c: { name: string; preset?: string | null } | undefined) => (c ? catName(c) : undefined);
    const rows = budgetRows(db, { start, end, accountIds: scopeIds, budgetAccount }).map((r) => {
      const b = r.budget;
      return { id: b.id, ...budgetLook(b, cats, tags), counted: b.in_planned !== 0, currency: b.currency, limit: b.amount_minor, spent: r.spent_minor };
    });
    const groups = new Map<string, Group>();
    const trips = tripTagIds(db);
    const lookByTag = new Map(listTrips(db).reverse().map((b) => [b.tag_id, tripLook(b)]));
    for (const s of categorySpend(db, start, end, scopeIds, { exceptTags: trips, exceptDebts: true })) {
      const c = s.category_id ? cats.get(s.category_id) : undefined;
      const top = c?.parent_id ? cats.get(c.parent_id) : c;
      const key = `${top?.id ?? "none"}|${s.currency}`;
      const g = groups.get(key) ?? { id: top?.id ?? null, name: nm(top) ?? t("budgets.title.uncategorized"), currency: s.currency, spent: 0, icon: top?.icon ?? null, color: top?.color ?? null, children: [] };
      g.spent += -s.spent_minor;
      g.children.push({ id: c?.id ?? null, name: c ? (c.id === top?.id ? t("budgets.direct") : catName(c)) : t("budgets.title.uncategorized"), spent: -s.spent_minor, icon: c?.icon ?? null, color: c?.color ?? null });
      groups.set(key, g);
    }
    for (const tagId of trips) {
      const tag = tags.get(tagId);
      for (const s of tagSpend(db, tagId, { fromIso: start, toIso: end, accountIds: scopeIds, oneOff: true })) {
        const c = s.category_id ? cats.get(s.category_id) : undefined;
        const key = `trip:${tagId}|${s.currency}`;
        const g = groups.get(key) ?? { id: null, trip: tagId, name: tag?.name ?? t("budgets.travel"), currency: s.currency, spent: 0, icon: lookByTag.get(tagId)?.icon ?? "airplane", color: lookByTag.get(tagId)?.color ?? "#0A84FF", children: [] };
        g.spent += -s.spent_minor;
        g.children.push({ id: c?.id ?? null, name: nm(c) ?? t("budgets.title.uncategorized"), spent: -s.spent_minor, icon: c?.icon ?? null, color: c?.color ?? null });
        groups.set(key, g);
      }
    }
    const debtSpend = db.all<{ debt_id: string; person: string | null; currency: string; spent: number }>(
      `SELECT t.debt_id, d.person, a.currency, -SUM(t.amount_minor) AS spent
       FROM transactions t JOIN accounts a ON a.id=t.account_id LEFT JOIN debts d ON d.id=t.debt_id
       WHERE t.deleted=0 AND t.transfer_id IS NULL AND t.debt_id IS NOT NULL AND t.category_id IS NULL AND t.amount_minor<0 AND t.date>=? AND t.date<?${scopeIds.length ? ` AND t.account_id IN (${scopeIds.map(() => "?").join(",")})` : ""}
       GROUP BY t.debt_id, a.currency`, [start, end, ...scopeIds]);
    for (const s of debtSpend) {
      const key = `debts|${s.currency}`;
      const g = groups.get(key) ?? { id: null, debts: true, name: t("budgets.spending.debts"), currency: s.currency, spent: 0, icon: "creditcard.and.123", color: "#8E8E93", children: [] };
      g.spent += s.spent;
      g.children.push({ id: s.debt_id, name: s.person || t("budgets.spending.debts"), spent: s.spent, icon: "person.crop.circle", color: "#8E8E93" });
      groups.set(key, g);
    }
    return { rows, spending: [...groups.values()].map((g) => ({ ...g, children: g.children.sort((a, b) => b.spent - a.spent) })).sort((a, b) => b.spent - a.spent) };
  }, [start, end, scopeIds.join(","), budgetAccount]);

  const { rateFor } = useRates([...new Set([...data.rows, ...data.spending].map((r) => r.currency))], base);
  const counted = data.rows.filter((r) => r.counted);
  const planned = sumInBase(counted.map((r) => ({ currency: r.currency, minor: r.limit })), base, rateFor);
  const available = sumInBase(counted.map((r) => ({ currency: r.currency, minor: r.limit - r.spent })), base, rateFor);
  const exceeded = data.rows.filter((r) => r.spent > r.limit).length;
  const spendingTotal = oneCurrency([data.spending.map((g) => ({ currency: g.currency, minor: -g.spent }))], base, rateFor);
  const spending = mergeCurrencies(data.spending, base, rateFor);
  const openCategory = (id: string | null | undefined, name: string, tag?: string | null) => router.push({ pathname: "/transactions", params: { ...(id !== undefined ? { category: id ?? "none" } : {}), name, ...(tag ? { tag } : {}), from: start, to: end, accounts: scopeIds.join(","), nonce: freshNonce() } });
  const openTrip = (tag: string, name: string) => openCategory(undefined, name, tag);
  const toggle = (key: string) => { setExpanded((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; }); };

  const sections = useQuery(() => getBudgetsSections());
  const blocks: Record<BudgetsSection, ReactNode> = {
    owed: <OwedCard />,
    budgets: (
      <>
          {data.rows.length && sections[0] !== "budgets" ? <SectionHeader>{t("budgets.monthlyTitle")}</SectionHeader> : null}
          {data.rows.length ? (
            <StatPair stats={[
              { label: data.rows.length > counted.length ? t("budgets.plannedOf", { counted: counted.length, total: data.rows.length }) : t("budgets.planned.title"), minor: planned.minor, currency: base, color: C.green, onPress: () => router.push("/budget/planned") },
              { label: t("budgets.available"), minor: available.minor, currency: base, color: available.minor < 0 ? C.orange : undefined, onPress: () => router.push("/budget/planned") },
            ]} />
          ) : null}
          {exceeded ? (
            <View style={[styles.note, styles.noteRow]}>
              <SymbolView name="lightbulb" size={16} tintColor={C.orange} />
              <Text style={[styles.noteText, { flex: 1 }]}>{ended ? t("budgets.exceededEnded", { count: exceeded }) : t("budgets.exceeded", { count: exceeded })}</Text>
            </View>
          ) : null}
          {data.rows.length === 0 ? <Empty title={budgetAccount ? t("budgets.emptyFor", { account: scopeName }) : t("budgets.empty")} hint={t("budgets.emptyHint")} /> : null}
          {data.rows.map((b) => {
            const ratio = b.limit > 0 ? Math.min(1, b.spent / b.limit) : 0;
            const over = b.spent > b.limit;
            const exact = b.spent === b.limit && b.limit > 0;
            const kept = ended && !over;
            const saved = b.limit - b.spent;
            const status = [over ? t("budgets.status.exceeded") : exact ? t("budgets.status.exact") : kept ? t("budgets.status.saved", { amount: `${secretMinor(saved, b.currency)} ${b.currency}` }) : null,
              b.counted ? null : t("budgets.notInPlanned")].filter(Boolean).join(" · ");
            const badge = exact || kept ? (
              <View style={styles.celebrate} accessibilityLabel={exact ? t("budgets.status.metLabel") : t("budgets.status.keptLabel", { amount: `${secretMinor(saved, b.currency)} ${b.currency}` })}>
                <SymbolView name="party.popper.fill" size={18} tintColor={C.green} />
                {saved > 0 ? <Money secret minor={saved} currency={b.currency} sign style={styles.celebrateText} /> : null}
              </View>
            ) : <AmountPill secret minor={b.limit - b.spent} currency={b.currency} warn />;
            return (
              <Reanimated.View key={b.id} entering={ROW_IN} exiting={ROW_OUT} layout={LinearTransition.duration(220)}>
              <PressCard style={styles.budget} onPress={() => router.push({ pathname: "/budgets/[id]", params: { id: b.id } })}
                accessibilityLabel={t("budgets.openLabel", { name: b.name })}>
                <View style={styles.budgetHead}>
                  {b.icons.length > 1 && !stacked
                    ? <CategoryIconStack items={b.icons} size={34} />
                    : <CategoryIcon name={b.name} icon={b.icon} color={b.color} size={34} />}
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={styles.budgetName}>{b.parent ? `${b.parent} › ` : ""}{b.name}</Text>
                    {status ? <Text style={styles.budgetSub}>{status}</Text> : null}
                    {stacked ? <View style={{ flexDirection: "row" }}>{badge}</View> : null}
                  </View>
                  {stacked ? null : badge}
                </View>
                {exact ? null : <ProgressBar ratio={ratio} color={over || ratio > 0.85 ? C.orange : C.green} />}
                <Text style={styles.budgetSub}>{t("budgets.spentOf", { spent: fmt(b.spent), limit: fmt(b.limit), currency: b.currency })}</Text>
              </PressCard>
              </Reanimated.View>
            );
          })}
          <Tap onPress={addBudget} style={styles.addRow} accessibilityRole="button" accessibilityLabel={budgetAccount ? t("budgets.addFor", { account: scopeName }) : t("budgets.add")}>
            <SymbolView name="plus.circle" size={18} tintColor={C.tint} />
            <ButtonText style={styles.addText}>{budgetAccount ? t("budgets.addFor", { account: scopeName }) : t("budgets.add")}</ButtonText>
          </Tap>
      </>
    ),
    spending: (
      <>
          {data.spending.length ? <SectionHeader>{scope ? t("budgets.spending.headerScoped", { period: period.subtitle ?? period.title, scope: scopeName }) : t("budgets.spending.header", { period: period.subtitle ?? period.title })}</SectionHeader> : null}
          {data.spending.length ? (
            <Card>
              {spending.map((g, i) => {
                const key = g.trip ? `trip:${g.trip}|${g.currency}` : g.debts ? `debts|${g.currency}` : `${g.id ?? "none"}|${g.currency}`;
                const open = expanded.has(key);
                const expandable = g.debts ? true : g.trip ? g.children.length > 1 : g.id !== null && (g.children.length > 1 || g.children[0]?.id !== g.id);
                const openAll = () => (g.trip ? openTrip(g.trip, g.name) : openCategory(g.id, g.name));
                const openDebt = (id: string | null) => id && router.push({ pathname: "/debt/edit", params: { id } });
                return (
                  <View key={key}>
                    <Tap onPress={() => (expandable ? toggle(key) : g.trip ? openCategory(g.children[0]?.id ?? null, g.name, g.trip) : openCategory(g.id, g.name))} style={[styles.spendRow, i > 0 && styles.divider]} accessibilityRole="button" accessibilityLabel={`${g.name}, ${g.spent / 100} ${g.currency}`} accessibilityState={{ expanded: open }}>
                      <CategoryIcon name={g.name} icon={g.icon} color={g.color} size={28} />
                      <Text style={styles.spendName}>{g.name}</Text>
                      <Money secret minor={-g.spent} currency={g.currency} approx={g.approx} />
                      <SymbolView name={expandable ? (open ? "chevron.down" : "chevron.right") : "chevron.right"} size={12} tintColor={C.tertiary} />
                    </Tap>
                    {expandable ? (
                      <Collapsible open={open} lazy>
                      <View style={styles.children}>
                        {g.debts ? null : (
                          <Tap onPress={openAll} style={styles.childRow} accessibilityRole="button" accessibilityLabel={t("budgets.spending.allLabel", { name: g.name })}>
                            <SymbolView name={g.trip ? (g.icon as SFSymbol | null) ?? "airplane" : "folder"} size={14} tintColor={C.tint} />
                            <Text style={[styles.childText, { fontFamily: Fonts.rounded, color: C.tint, fontWeight: "600" }]}>{t("budgets.spending.allIn", { name: g.name })}</Text>
                            <SymbolView name="chevron.right" size={11} tintColor={C.tertiary} />
                          </Tap>
                        )}
                        {g.children.map((ch) => (
                          <Tap key={ch.id ?? "none"} onPress={() => (g.debts ? openDebt(ch.id) : openCategory(ch.id, ch.name, g.trip))} style={styles.childRow} accessibilityRole="button" accessibilityLabel={t("budgets.childLabel", { name: ch.name })}>
                            <CategoryIcon name={ch.name} icon={ch.icon} color={ch.color} size={20} />
                            <Text style={styles.childText}>{ch.name}</Text>
                            <Money secret minor={-ch.spent} currency={g.currency} approx={g.approx} style={styles.childAmt} />
                            <SymbolView name="chevron.right" size={11} tintColor={C.tertiary} />
                          </Tap>
                        ))}
                      </View>
                      </Collapsible>
                    ) : null}
                  </View>
                );
              })}
              {spending.length > 1 ? (
                <View accessible style={[styles.spendRow, styles.divider]} accessibilityLabel={t("budgets.spending.totalLabel", { amount: `${secretMinor(spendingTotal.totals[0]!.minor, spendingTotal.currency)} ${spendingTotal.currency}` })}>
                  <Text style={[styles.spendName, styles.totalName]}>{t("budgets.spending.total")}</Text>
                  <Money secret minor={spendingTotal.totals[0]!.minor} currency={spendingTotal.currency} approx={spendingTotal.totals[0]!.approx} style={styles.totalAmt} />
                </View>
              ) : null}
            </Card>
          ) : null}
          {spendingTotal.missing.length ? <Text style={styles.ratesWarn}>{t("budgets.spending.noRate", { currencies: spendingTotal.missing.join(", ") })}</Text> : null}
      </>
    ),
    travel: (
      <>
          {pastTrips.length ? (
            <SectionHeader right={pastTrips.length > 3 ? <Tap onPress={() => setPastOpen((v) => !v)} accessibilityRole="button" accessibilityLabel={pastOpen ? t("budgets.travelHistory.hideLabel") : t("budgets.travelHistory.showLabel")}><ButtonText style={styles.addText}>{pastOpen ? t("budgets.travelHistory.hide") : t("budgets.travelHistory.show", { count: pastTrips.length })}</ButtonText></Tap> : undefined}>{t("budgets.travelHistory.title")}</SectionHeader>
          ) : null}
          {pastTrips.length > 3
            ? <Collapsible open={pastOpen} lazy>{pastTrips.map((x) => <TripCard key={x.id} budget={x} compact />)}</Collapsible>
            : pastTrips.map((x) => <TripCard key={x.id} budget={x} compact />)}
      </>
    ),
  };
  const canReorder = data.rows.length > 1 || (data.rows.length > 0 && (data.spending.length > 0 || pastTrips.length > 0));
  return (
    <>
      <Stack.Screen options={{ title: t("budgets.screenTitle"), headerLargeTitle: true,
        unstable_headerRightItems: ownHeaderItems(canReorder ? <IconButton icon="line.3.horizontal" label={t("budgets.reorder.title")} size={36} flat onPress={() => router.push("/budget/reorder")} /> : null) }} />
      <ScrollView onScroll={onTabScroll} scrollEventThrottle={16} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 120 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <AppearList>
        <View style={styles.pills}>
          <PeriodPill period={period} onPrev={() => setPeriod(shiftPeriod(period, -1))} onNext={() => setPeriod(shiftPeriod(period, 1))} onReset={() => setPeriod(currentPeriod())}
            onPick={() => router.push({ pathname: "/pick/month", params: { key: keys.month, selected: period.start, now: currentPeriod().start } })} />
          <ScopePill label={scopeName} active={!!scope} onPress={pickScope} />
        </View>
        {sections.map((sec) => <Fragment key={sec}>{blocks[sec]}</Fragment>)}
      </AppearList>
      </ScrollView>
    </>
  );
}

function fmt(minor: number) { return isPrivate() ? HIDDEN : (minor / 100).toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, " "); }

const ROW_IN = FadeIn.duration(200);
const ROW_OUT = FadeOut.duration(150);

const styles = themed(() => StyleSheet.create({
  addRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginHorizontal: S.lg, minHeight: 48 },
  addText: { fontFamily: Fonts.rounded, color: C.tint, fontSize: 15, fontWeight: "600" },
  pills: periodBar,
  noteRow: { flexDirection: "row", alignItems: "center", gap: S.sm },
  note: { marginHorizontal: S.lg, marginTop: S.md, backgroundColor: C.card, borderRadius: R.card, padding: S.md },
  noteText: { fontFamily: Fonts.rounded, color: C.label, fontSize: 15 },
  budget: { marginHorizontal: S.lg, marginBottom: S.md, padding: S.lg, gap: S.sm },
  budgetHead: { flexDirection: "row", alignItems: "center", gap: S.sm },
  budgetName: { fontFamily: Fonts.rounded, flexShrink: 1, fontSize: 17, fontWeight: "600", color: C.label },
  budgetSub: { fontSize: 13, color: C.secondary },
  celebrate: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 8, paddingVertical: 3, borderRadius: R.sm, backgroundColor: C.greenSoft },
  celebrateText: { fontFamily: Fonts.rounded, fontSize: 15, fontWeight: "600", color: C.green },
  childAmt: { fontSize: 15, color: C.secondary },
  spendRow: { flexDirection: "row", alignItems: "center", gap: S.sm, paddingHorizontal: S.lg, minHeight: 46 },
  spendName: { fontFamily: Fonts.rounded, flex: 1, fontSize: 17, color: C.label },
  totalName: { fontFamily: Fonts.rounded, fontWeight: "600" },
  totalAmt: { fontFamily: Fonts.rounded, fontWeight: "700" },
  ratesWarn: { color: C.orange, fontSize: 12, paddingHorizontal: S.xl, paddingTop: S.xs },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  children: { backgroundColor: C.bgGrouped, paddingVertical: 4, paddingLeft: S.lg + 36, paddingRight: S.lg },
  childRow: { flexDirection: "row", alignItems: "center", gap: S.sm, minHeight: 40 },
  childText: { fontFamily: Fonts.rounded, flex: 1, fontSize: 15, color: C.label },
}));
