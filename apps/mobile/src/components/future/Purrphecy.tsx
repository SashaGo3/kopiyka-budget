import { useCallback, useMemo, useState, type ReactNode } from "react";
import { StyleSheet, Text, View, type ColorValue } from "react-native";
import { router } from "expo-router";
import type { SFSymbol } from "expo-symbols";
import { Slider } from "@/kit/Slider";
import {
  jsonIds, uncarriedTagIds, categoryImportance, categorySpend, convertMinor, currencyDecimals, formatMinor, futureInputs, getRow, growth, keepRate, listRows, monthAfter, monthsToTarget,
  moneyPace, mortgage, numberFormat, paceIn, parseInsightParams, periodWindows, save, FUTURE_KEEPS, FUTURE_QUESTIONS, type Category, type FutureInputs, type FutureQuestion, type Insight, type MoneyPace,
} from "@kopiyka/core";
import { mutate, useQuery } from "@/store";
import { newPickKey, usePickResult } from "@/store/pick";
import { ButtonText, Card, PickCheck, ProgressBar, Row, SectionHeader, Segmented, Tap } from "@/components/ui";
import { ActionSheetIOS } from "@/kit/Dialog";
import { Legend, LineChart, StackChart } from "@/components/FutureChart";
import { Siriusia, SiriusiaSays, type SiriusiaMood } from "@/components/Siriusia";
import { C, S, Type, themed, themeHue, Fonts } from "@/constants/theme";
import { monthPill, todayLocal } from "@/lib/dates";
import { getPeriodStartDay } from "@/lib/period";
import { acctName, catName } from "@/lib/names";
import { getBaseCurrency, useRates } from "@/lib/rates";
import { t } from "@/i18n";
import * as Haptics from "expo-haptics";
import { HIDDEN, isPrivate, usePrivate } from "@/lib/privacy";

type Inputs = ReturnType<typeof futureInputs>;

export function whole(minor: number, currency: string): string {
  if (isPrivate()) return HIDDEN;
  const d = currencyDecimals(currency), unit = 10 ** d;
  const s = formatMinor(Math.round(minor / unit) * unit, currency);
  return d ? s.slice(0, -(d + 1)) : s;
}
const money = (minor: number, currency: string) => `${whole(minor, currency)} ${currency}`;
const pct = (x: number) => `${decimal(x)}%`;
function decimal(x: number): string {
  const s = Number.isInteger(x) ? String(x) : String(Math.round(x * 100) / 100);
  return s.replace(".", numberFormat().decimal);
}

type Rate = (from: string, to: string) => number | null;
type Pace = (MoneyPace & { missing: string[] }) | null;

function usePace(future: FutureInputs | undefined): { pace: Pace; currency: string; rateFor: Rate } {
  const startDay = useQuery(() => getPeriodStartDay());
  const base = useQuery(() => getBaseCurrency());
  const ids = future?.account_ids ?? [];
  const paces = useQuery((d) => moneyPace(d, { today: todayLocal(), startDay, accountIds: ids }), [startDay, ids.join(",")]);
  const currency = future?.currency ?? base;
  const { rateFor } = useRates(paces.map((x) => x.currency), currency);
  return { pace: paceIn(paces, currency, rateFor), currency, rateFor };
}

function useFuture(insight: Insight) {
  const p = parseInsightParams(insight.params);
  const { pace, currency, rateFor } = usePace(p.future);
  const f = futureInputs({ ...p.future, currency }, pace);
  const set = useCallback((patch: Partial<FutureInputs>) => {
    if (insight.id === "preview") return;
    mutate((d) => {
      const row = getRow(d, "insights", insight.id) as Insight | undefined;
      if (!row) return;
      const cur = parseInsightParams(row.params);
      save(d, "insights", { ...row, params: JSON.stringify({ ...cur, future: { ...cur.future, ...patch } }) });
    });
  }, [insight.id]);
  return { pace, f, set, rateFor, own: p.future ?? {} };
}

const known = (pace: Pace): pace is NonNullable<Pace> => !!pace && (pace.periods > 0 || pace.balance_minor !== 0);

export function PurrphecyCardBody({ cat = true }: { insight: Insight; cat?: boolean }) {
  return (
    <View style={styles.cardRow}>
      {cat ? <Siriusia mood="seer" size={56} float /> : null}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={styles.teaser}>{t("future.card.teaser")}</Text>
        <Text style={styles.sub}>{t("insights.kind.forecast.hint")}</Text>
      </View>
    </View>
  );
}


const QUESTION_ICON: Record<FutureQuestion, { icon: SFSymbol; color: string }> = {
  have: { icon: "chart.line.uptrend.xyaxis", color: "#34C759" },
  when: { icon: "flag.checkered", color: "#30B0C7" },
  habit: { icon: "cup.and.saucer", color: "#FF9F0A" },
  loan: { icon: "house", color: "#5856D6" },
};

export function PurrphecyDetails({ insight }: { insight: Insight }) {
  usePrivate();
  const { pace, f: saved, set, rateFor, own } = useFuture(insight);
  const [live, setLive] = useState<Partial<FutureInputs>>({});
  const f: Inputs = { ...saved, ...live } as Inputs;
  const change = useCallback((patch: Partial<FutureInputs>) => setLive((l) => ({ ...l, ...patch })), []);
  const commit = useCallback((patch: Partial<FutureInputs>) => {
    set(patch);
    setLive((l) => { const n = { ...l }; for (const k of Object.keys(patch)) delete n[k as keyof FutureInputs]; return n; });
  }, [set]);
  const io: IO = { f, pace, change, commit, rateFor, own };
  const answer = useAnswer(io);
  return (
    <>
      <Hero mood={answer.mood}>{answer.says}</Hero>
      <SectionHeader>{t("future.calc.step1")}</SectionHeader>
      <Card>
        {FUTURE_QUESTIONS.map((q, i) => (
          <Row key={q} icon={QUESTION_ICON[q].icon} iconColor={QUESTION_ICON[q].color} title={t(`future.calc.q.${q}`)} style={i ? styles.divider : undefined}
            right={<PickCheck state={f.question === q} />} selected={f.question === q}
            onPress={() => { void Haptics.selectionAsync(); commit({ question: q }); }} />
        ))}
      </Card>
      <SectionHeader>{t("future.calc.step2")}</SectionHeader>
      <NumbersCard {...io} />
      <SectionHeader>{t("future.calc.step3")}</SectionHeader>
      {answer.view}
      <Text style={styles.hint}>{t("future.disclaimer")}</Text>
    </>
  );
}

function Hero({ mood, children }: { mood: SiriusiaMood; children: string }) {
  return <View style={{ marginTop: S.md }}><SiriusiaSays mood={mood} float>{children}</SiriusiaSays></View>;
}

interface IO {
  f: Inputs; pace: Pace; rateFor: Rate; own: FutureInputs;
  change: (p: Partial<FutureInputs>) => void; commit: (p: Partial<FutureInputs>) => void;
}

function NumbersCard(io: IO) {
  const { f, change, commit, own } = io;
  const cur = f.currency;
  const mine = own.start_minor !== undefined || own.monthly_minor !== undefined;
  const money = (title: string, key: "start_minor" | "monthly_minor" | "target_minor" | "loan_minor", divider: boolean, subtitle?: string) => (
    <AmountRow title={title} subtitle={subtitle} minor={f[key]} currency={cur} divider={divider} onPick={(v) => commit({ [key]: v })} />
  );
  const keep = (
    <View style={[styles.keep, styles.divider]}>
      <Text style={styles.sliderLabel}>{t("future.calc.keep")}</Text>
      <Segmented value={f.keep} onChange={(v) => commit({ keep: v })} options={FUTURE_KEEPS.map((k) => ({ value: k, label: t(`future.calc.keepIn.${k}`) }))} />
      {f.keep !== "cash" ? (
        <SliderRow label={t("future.calc.rate")} value={keepRate(f)} min={0} max={15} step={0.25} format={pct} first
          onChange={(v) => change(f.keep === "deposit" ? { deposit_pct: v } : { rate_pct: v })} onCommit={(v) => commit(f.keep === "deposit" ? { deposit_pct: v } : { rate_pct: v })} />
      ) : null}
    </View>
  );
  const fromData = !mine ? t("future.calc.fromData") : undefined;
  return (
    <>
      <Card>
        {f.question === "have" ? <>
          {money(t("future.calc.have"), "start_minor", false, fromData)}
          {money(t("future.calc.monthly"), "monthly_minor", true, fromData)}
          <SliderRow label={t("future.yearsLabel")} value={f.years} min={1} max={40} step={1} format={(v) => t("future.yearsCount", { count: v })} onChange={(v) => change({ years: v })} onCommit={(v) => commit({ years: v })} />
          {keep}
        </> : null}
        {f.question === "when" ? <>
          {money(t("future.calc.target"), "target_minor", false)}
          {money(t("future.calc.have"), "start_minor", true, fromData)}
          {money(t("future.calc.monthly"), "monthly_minor", true, fromData)}
          {keep}
        </> : null}
        {f.question === "habit" ? <HabitInputs {...io} keep={keep} /> : null}
        {f.question === "loan" ? <>
          {money(t("future.calc.loan"), "loan_minor", false)}
          <SliderRow label={t("future.home.rate")} value={f.mortgage_rate_pct} min={0} max={15} step={0.25} format={pct} onChange={(v) => change({ mortgage_rate_pct: v })} onCommit={(v) => commit({ mortgage_rate_pct: v })} />
          <SliderRow label={t("future.home.years")} value={f.mortgage_years} min={1} max={35} step={1} format={(v) => t("future.yearsCount", { count: v })} onChange={(v) => change({ mortgage_years: v })} onCommit={(v) => commit({ mortgage_years: v })} />
        </> : null}
      </Card>
      {(f.question === "have" || f.question === "when") ? <Setup {...io} /> : null}
      {mine && (f.question === "have" || f.question === "when") ? (
        <Tap onPress={() => commit({ start_minor: undefined, monthly_minor: undefined })} style={styles.reset} accessibilityRole="button" accessibilityLabel={t("future.grow.mine")}>
          <ButtonText style={styles.link}>{t("future.grow.mine")}</ButtonText>
        </Tap>
      ) : null}
    </>
  );
}

function Setup({ f, pace, commit }: IO) {
  const cur = f.currency;
  const keys = useMemo(() => ({ acc: newPickKey("faccounts"), cur: newPickKey("fcurrency") }), []);
  usePickResult<string[]>(keys.acc, useCallback((ids: string[]) => commit({ account_ids: ids.length ? ids : undefined }), [commit]));
  usePickResult<string>(keys.cur, useCallback((c: string) => commit({ currency: c, start_minor: undefined, monthly_minor: undefined, target_minor: undefined, loan_minor: undefined }), [commit]));
  const accounts = useQuery((d) => {
    const ids = f.account_ids;
    if (!ids.length) return null;
    const rows = ids.map((id) => getRow(d, "accounts", id)).filter((a) => a && !a.deleted);
    return rows.length === 1 ? acctName(rows[0]!) : t("future.setup.accountsSome", { count: rows.length });
  }, [f.account_ids.join(",")]);
  return (
    <Card style={{ marginTop: S.sm }}>
      <Row icon="creditcard" iconColor="#5856D6" title={t("future.setup.accounts")} right={<Text style={styles.value}>{accounts ?? t("future.setup.accountsAll")}</Text>}
        onPress={() => router.push({ pathname: "/pick/accounts", params: { key: keys.acc, selected: f.account_ids.join(",") } })} />
      <Row icon="coloncurrencysign.circle" iconColor="#34C759" title={t("future.setup.currency")} subtitle={pace?.missing.length ? t("future.setup.missing", { list: pace.missing.join(", ") }) : undefined} subtitleColor={C.orange}
        right={<Text style={styles.value}>{cur}</Text>} style={styles.divider}
        onPress={() => router.push({ pathname: "/pick/currency", params: { key: keys.cur, selected: cur, title: t("future.setup.currency") } })} />
    </Card>
  );
}

function span(months: number): string {
  const y = Math.floor(months / 12), m = months % 12;
  if (!y) return t("future.span.months", { count: m });
  if (!m) return t("future.span.years", { count: y });
  return t("future.span.both", { years: t("future.span.years", { count: y }), months: t("future.span.months", { count: m }) });
}

function useHabit(f: Inputs, rateFor: Rate) {
  const cur = f.currency;
  const startDay = useQuery(() => getPeriodStartDay());
  const raw = useQuery((d) => {
    const cats = listRows(d, "categories", "deleted=0 AND archived=0") as Category[];
    const parents = new Set(cats.map((c) => c.parent_id).filter(Boolean));
    const level = categoryImportance(cats);
    const windows = periodWindows(todayLocal(), startDay, 7).filter((w) => !w.current);
    const spent: { id: string; currency: string; minor: number }[] = [];
    for (const w of windows) for (const x of categorySpend(d, w.start, w.end)) if (x.category_id) spent.push({ id: x.category_id, currency: x.currency, minor: -x.spent_minor });
    const hidden = uncarriedTagIds(d);
    const tags = listRows(d, "tags", "deleted=0 AND archived=0").filter((x) => !hidden.has(x.id));
    const tagSpent: { id: string; currency: string; minor: number }[] = [];
    if (windows.length) {
      const rows = d.all<{ tag_ids: string | null; currency: string; amount_minor: number }>(
        `SELECT t.tag_ids, a.currency, t.amount_minor FROM transactions t JOIN accounts a ON a.id=t.account_id
         WHERE t.deleted=0 AND t.transfer_id IS NULL AND t.person_id IS NULL AND t.amount_minor<0 AND t.tag_ids IS NOT NULL AND t.tag_ids<>'[]' AND t.date>=? AND t.date<?`,
        [windows[0]!.start, windows[windows.length - 1]!.end]);
      for (const r of rows) for (const id of jsonIds(r.tag_ids)) tagSpent.push({ id, currency: r.currency, minor: -r.amount_minor });
    }
    return { cats: cats.filter((c) => !parents.has(c.id)), tags, low: new Set(cats.filter((c) => level.get(c.id) === 1).map((c) => c.id)), spent, tagSpent, periods: Math.max(1, windows.length) };
  }, [startDay]);
  const inCur = (minor: number, from: string) => { const r = rateFor(from, cur); return r === null ? 0 : convertMinor(minor, from, cur, r); };
  const avg = (list: { id: string; currency: string; minor: number }[]) => {
    const sum = new Map<string, number>();
    for (const x of list) sum.set(x.id, (sum.get(x.id) ?? 0) + inCur(x.minor, x.currency));
    return (id: string) => Math.round((sum.get(id) ?? 0) / raw.periods);
  };
  const average = avg(raw.spent), tagAverage = avg(raw.tagSpent);
  const tagIdeas = raw.tags.map((x) => ({ id: x.id, name: `# ${x.name}`, tag: true, minor: tagAverage(x.id), low: false })).filter((x) => x.minor > 0).sort((a, b) => b.minor - a.minor).slice(0, 3);
  const catIdeas = raw.cats.map((c) => ({ id: c.id, name: catName(c), tag: false, minor: average(c.id), low: raw.low.has(c.id) }))
    .filter((x) => x.minor > 0).sort((a, b) => Number(b.low) - Number(a.low) || b.minor - a.minor).slice(0, 5);
  const ideas = [...catIdeas, ...tagIdeas];
  const pickedTag = f.habit_tag_id ? raw.tags.find((x) => x.id === f.habit_tag_id) ?? null : null;
  const cat = !pickedTag && f.habit_category_id ? raw.cats.find((c) => c.id === f.habit_category_id) ?? null : null;
  const first = !pickedTag && !cat ? ideas[0] ?? null : null;
  const chosen = pickedTag ? { id: pickedTag.id, name: `# ${pickedTag.name}`, minor: tagAverage(pickedTag.id) }
    : cat ? { id: cat.id, name: catName(cat), minor: average(cat.id) }
    : first ? { id: first.id, name: first.name, minor: first.minor } : null;
  const cut = chosen ? Math.round((chosen.minor * f.habit_cut_pct) / 100) : 0;
  return { ideas, chosen, cut };
}

function HabitInputs({ f, change, commit, rateFor, keep }: IO & { keep: ReactNode }) {
  const { ideas, chosen, cut } = useHabit(f, rateFor);
  const key = useMemo(() => newPickKey("fhabit"), []);
  usePickResult<string | null>(key, useCallback((id: string | null) => { if (id) commit({ habit_category_id: id, habit_tag_id: undefined }); }, [commit]));
  const pick = () => {
    const options = [...ideas.map((x) => x.name), t("future.habit.other"), t("common.cancel")];
    ActionSheetIOS.showActionSheetWithOptions({ options, cancelButtonIndex: options.length - 1 }, (i) => {
      const x = ideas[i];
      if (x) { void Haptics.selectionAsync(); commit(x.tag ? { habit_tag_id: x.id, habit_category_id: undefined } : { habit_category_id: x.id, habit_tag_id: undefined }); }
      else if (i === ideas.length) router.push({ pathname: "/pick/category", params: { key, selected: f.habit_category_id ?? "" } });
    });
  };
  return (
    <>
      <Row title={t("future.calc.habit")} right={<Text style={styles.value}>{chosen?.name ?? t("future.habit.other")}</Text>} onPress={pick}
        subtitle={chosen ? t("future.calc.habitAvg", { amount: money(chosen.minor, f.currency) }) : undefined} />
      <SliderRow label={t("future.habit.cut")} value={f.habit_cut_pct} min={10} max={100} step={10} format={pct} onChange={(v) => change({ habit_cut_pct: v })} onCommit={(v) => commit({ habit_cut_pct: v })} />
      <Row title={t("future.habit.freed")} right={<Amount minor={cut} currency={f.currency} color={C.green} />} style={styles.divider} />
      {keep}
    </>
  );
}

function useAnswer(io: IO): { mood: SiriusiaMood; says: string; view: ReactNode } {
  const { f, pace, rateFor } = io;
  const cur = f.currency;
  const rate = keepRate(f);
  const grew = themeHue("#34C759");
  const habit = useHabit(f, rateFor);
  const empty = !known(pace) && !f.start_minor && !f.monthly_minor;
  if (f.question === "have") {
    const g = growth({ start_minor: f.start_minor, monthly_minor: f.monthly_minor, rate_pct: rate, years: f.years });
    const end = g[g.length - 1]!;
    return {
      mood: empty ? "sleep" : end.growth_minor > end.contributed_minor / 4 ? "wow" : "happy",
      says: empty ? t("future.card.noData") : t("future.calc.haveSays", { count: f.years, amount: money(end.total_minor, cur) }),
      view: (
        <Card>
          <StackChart currency={cur} height={110} stacks={g.map((y) => [y.contributed_minor, y.growth_minor])} colors={[C.tint, grew]}
            describe={(i) => t("future.grow.at", { year: g[i]!.year, total: money(g[i]!.total_minor, cur), put: money(g[i]!.contributed_minor, cur), grew: money(g[i]!.growth_minor, cur) })}
            startLabel={t("future.now")} endLabel={t("future.yearsCount", { count: f.years })}
            legend={<Legend items={[{ color: C.tint, label: t("future.grow.youPut") }, { color: grew, label: t("future.grow.itGrew") }]} />} />
          <Row title={t("future.grow.total")} right={<Amount minor={end.total_minor} currency={cur} big />} style={styles.divider} />
          <Row title={t("future.grow.youPut")} right={<Amount minor={end.contributed_minor} currency={cur} />} style={styles.divider} />
          <Row title={t("future.grow.itGrew")} right={<Amount minor={end.growth_minor} currency={cur} color={C.green} />} style={styles.divider} />
        </Card>
      ),
    };
  }
  if (f.question === "when") {
    const months = monthsToTarget({ have_minor: f.start_minor, monthly_minor: f.monthly_minor, rate_pct: rate, target_minor: f.target_minor });
    const years = Math.min(50, Math.max(1, months !== null ? Math.ceil(months / 12) : 10));
    const path = growth({ start_minor: f.start_minor, monthly_minor: f.monthly_minor, rate_pct: rate, years });
    const ratio = f.target_minor ? Math.min(1, f.start_minor / f.target_minor) : 1;
    return {
      mood: months === null ? "behind" : months <= 36 ? "happy" : "seer",
      says: months === 0 ? t("future.calc.whenDone") : months === null ? t("future.calc.whenNever") : t("future.calc.whenSays", { amount: money(f.target_minor, cur), when: monthPill(monthAfter(todayLocal(), months)), span: span(months) }),
      view: (
        <Card>
          <LineChart currency={cur} height={110} series={[{ key: "p", color: C.green, values: path.map((y) => y.total_minor), fill: true, width: 3 }]}
            target={{ minor: f.target_minor, color: C.tint, label: money(f.target_minor, cur) }}
            describe={(i) => t("future.calc.whenAt", { year: i, total: money(path[i]!.total_minor, cur) })}
            startLabel={t("future.now")} endLabel={t("future.yearsCount", { count: years })} />
          <View style={[styles.divider, styles.progress]}>
            <ProgressBar ratio={ratio} color={C.green} height={10} />
            <Text style={styles.sub}>{t("future.calc.progress", { have: money(f.start_minor, cur), pct: Math.round(ratio * 100) })}</Text>
          </View>
        </Card>
      ),
    };
  }
  if (f.question === "habit") {
    const g = growth({ start_minor: 0, monthly_minor: habit.cut, rate_pct: rate, years: 20 });
    return {
      mood: habit.chosen && habit.cut > 0 ? "wow" : "sleep",
      says: habit.chosen && habit.cut > 0 ? t("future.habit.says", { category: habit.chosen.name, amount: money(g[20]!.total_minor, cur) }) : t("future.habit.none"),
      view: habit.cut > 0 ? (
        <Card>
          {[1, 5, 10, 20].map((y, i) => <Row key={y} title={t("future.habit.inYears", { count: y })} right={<Amount minor={g[y]!.total_minor} currency={cur} big={y === 20} />} style={i ? styles.divider : undefined} />)}
        </Card>
      ) : null,
    };
  }
  const loan = mortgage({ principal_minor: f.loan_minor, rate_pct: f.mortgage_rate_pct, years: f.mortgage_years });
  const share = pace?.income_minor ? loan.monthly_minor / pace.income_minor : null;
  return {
    mood: share !== null && share > 0.35 ? "behind" : "seer",
    says: t("future.calc.loanSays", { amount: money(loan.monthly_minor, cur), count: f.mortgage_years }),
    view: (
      <Card>
        <Row title={t("future.home.instalment")} subtitle={share !== null ? t("future.home.share", { pct: Math.round(share * 100) }) : undefined} subtitleColor={share !== null && share > 0.35 ? C.orange : undefined}
          right={<Amount minor={loan.monthly_minor} currency={cur} big />} />
        <Row title={t("future.home.interest")} right={<Amount minor={loan.interest_minor} currency={cur} color={C.red} />} style={styles.divider} />
        <Row title={t("future.calc.loanTotal")} right={<Amount minor={loan.total_minor} currency={cur} />} style={styles.divider} />
      </Card>
    ),
  };
}

function Amount({ minor, currency, color, big, sign }: { minor: number; currency: string; color?: ColorValue; big?: boolean; sign?: boolean }) {
  const s = `${sign && minor > 0 ? "+" : minor < 0 ? "−" : ""}${whole(Math.abs(minor), currency)} ${currency}`;
  return <Text style={[styles.amount, big && styles.amountBig, color ? { color } : null]}>{s}</Text>;
}

function AmountRow({ title, subtitle, icon, iconColor, minor, currency, onPick, divider }: {
  title: string; subtitle?: string; icon?: SFSymbol; iconColor?: string; minor: number; currency: string; onPick: (v: number) => void; divider?: boolean;
}) {
  const key = useMemo(() => newPickKey("famount"), []);
  usePickResult<number>(key, useCallback((v: number) => onPick(v), [onPick]));
  return <Row title={title} subtitle={subtitle} icon={icon} iconColor={iconColor} right={<Amount minor={minor} currency={currency} />} onPress={() => router.push({ pathname: "/pick/amount", params: { key, title, currency, value: String(minor || "") } })} style={divider ? styles.divider : undefined} />;
}

function SliderRow({ label, value, min, max, step, format, onChange, onCommit, first }: {
  label: string; value: number; min: number; max: number; step: number; format: (v: number) => string;
  onChange: (v: number) => void; onCommit: (v: number) => void; first?: boolean;
}) {
  return (
    <View style={[styles.slider, !first && styles.divider]}>
      <View style={styles.sliderTop}>
        <Text style={styles.sliderLabel}>{label}</Text>
        <Text style={styles.sliderValue}>{format(value)}</Text>
      </View>
      <Slider value={value} min={min} max={max} step={step} onChange={onChange} onCommit={onCommit} accessibilityLabel={label} accessibilityValueText={format(value)} />
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  cardRow: { flexDirection: "row", alignItems: "center", gap: S.md },
  sub: { ...Type.footnote, color: C.secondary },
  big: { fontFamily: Fonts.rounded, fontSize: 26, fontWeight: "700", color: C.label, fontVariant: ["tabular-nums"] },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  hint: { ...Type.footnote, color: C.secondary, paddingHorizontal: S.xl, marginTop: S.lg },
  link: { ...Type.body, color: C.tint },
  value: { ...Type.body, color: C.secondary, flexShrink: 1, textAlign: "right" },
  teaser: { ...Type.headline, fontFamily: Fonts.rounded, color: C.label },
  amount: { ...Type.headline, fontFamily: Fonts.rounded, color: C.label, fontVariant: ["tabular-nums"] },
  amountBig: { fontFamily: Fonts.rounded, fontWeight: "700" },
  keep: { paddingHorizontal: S.lg, paddingTop: S.md, paddingBottom: S.sm, gap: S.sm },
  progress: { paddingHorizontal: S.lg, paddingVertical: S.md, gap: S.sm },
  reset: { minHeight: 44, justifyContent: "center", paddingHorizontal: S.xl },
  slider: { paddingHorizontal: S.lg, paddingTop: S.md, paddingBottom: S.sm },
  sliderTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" },
  sliderLabel: { ...Type.body, color: C.label, flex: 1 },
  sliderValue: { ...Type.callout, fontFamily: Fonts.rounded, color: C.tint, fontVariant: ["tabular-nums"] },
}));
