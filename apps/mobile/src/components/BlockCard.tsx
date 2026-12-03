import { useState } from "react";
import { StyleSheet, Text, View, type ColorValue } from "react-native";
import * as Haptics from "expo-haptics";
import { blockFor, listRows, type BlockResult, type BlockSpec } from "@kopiyka/core";
import { useQuery } from "@/store";
import { Money, Tap } from "@/components/ui";
import { C, R, S, Type, themed, themeHue } from "@/constants/theme";
import { getPeriodStartDay } from "@/lib/period";
import { todayLocal, monthShort } from "@/lib/dates";
import { catName } from "@/lib/names";
import { secretMinor, usePrivate } from "@/lib/privacy";
import { t } from "@/i18n";

const WD = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

/** The names a block's words need: categories and tags by id. */
export function useBlockNames(): { category: (id: string) => string; tag: (id: string) => string } {
  const m = useQuery((db) => ({
    cats: new Map(listRows(db, "categories", "1=1").map((c) => [c.id, catName(c)])),
    tags: new Map(listRows(db, "tags", "1=1").map((x) => [x.id, x.name])),
  }));
  return { category: (id) => m.cats.get(id) ?? "?", tag: (id) => m.tags.get(id) ?? "?" };
}

/** What a block is about, in a few words: its first category or tag (and how many more), or everything. */
export function blockScopeLabel(spec: BlockSpec, names: ReturnType<typeof useBlockNames>): string {
  const s = spec.scope;
  const list = s.tags?.length ? s.tags.map(names.tag) : s.categories?.length ? s.categories.map(names.category) : [];
  if (s.under_minor != null && !list.length) return t("insights.block.scope.small", { amount: `${secretMinor(s.under_minor, spec.currency ?? "")} ${spec.currency ?? ""}`.trim() });
  if (!list.length) return t("insights.block.scope.all");
  return list.length > 1 ? t("insights.block.scope.more", { name: list[0]!, count: list.length - 1 }) : list[0]!;
}

/** The card's own name when the person gave none: what it is about and over what time. */
export function blockTitle(spec: BlockSpec, names: ReturnType<typeof useBlockNames>): string {
  const about = blockScopeLabel(spec, names);
  const what = spec.scope.tags?.length || spec.scope.categories?.length ? about : t(`insights.block.measure.${spec.measure}`);
  const s = `${what} · ${t(`insights.block.time.${spec.time}`)}`;
  return s.charAt(0).toLocaleUpperCase() + s.slice(1);
}

/** The block's answer for today, re-read whenever the data changes. */
export function useBlock(spec: BlockSpec): BlockResult {
  const startDay = useQuery(() => getPeriodStartDay());
  const today = todayLocal();
  return useQuery((db) => blockFor(db, spec, { today, startDay }), [spec, today, startDay]);
}

/**
 * A block drawn: its figure, compared with the usual, and the view chosen — bars to tap through, a
 * split, or a streak to keep. Over its limit (or heading there) it says so in orange (DESIGN.md
 * rule 2: a warning), in words as well as colour.
 */
export function BlockBody({ spec, detail }: { spec: BlockSpec; detail?: boolean }) {
  usePrivate();
  const r = useBlock(spec);
  const names = useBlockNames();
  const [picked, setPicked] = useState<number | null>(null);
  if (!r.rows) return <Text style={styles.sub}>{t("insights.block.empty")}</Text>;
  const count = spec.measure === "count";
  const fig = (v: number, style = styles.big) => count
    ? <Text style={style}>{t("insights.block.count", { count: v })}</Text>
    : <Money secret minor={v} currency={r.currency} style={style} />;
  const money = (v: number) => (count ? t("insights.block.count", { count: v }) : `${secretMinor(v, r.currency)} ${r.currency}`);

  const warn = spec.limit != null ? (
    r.over ? <Text style={[styles.line, styles.warn]}>{t("insights.block.over", { limit: money(spec.limit), amount: money(r.value - spec.limit) })}</Text>
    : r.heading ? <Text style={[styles.line, styles.warn]}>{t("insights.block.heading", { amount: money(r.projected ?? r.value), limit: money(spec.limit) })}</Text>
    : <Text style={styles.sub}>{t("insights.block.left", { amount: money(spec.limit - r.value), limit: money(spec.limit) })}</Text>
  ) : null;

  if (spec.view === "streak") {
    const s = r.streak;
    if (!s) return <Text style={styles.sub}>{t("insights.block.streak.none")}</Text>;
    const about = blockScopeLabel(spec, names);
    const record = s.days > 0 && s.days >= s.best;
    return (
      <View style={styles.gap}>
        {s.days === 0 ? <Text style={styles.big}>{t("insights.block.streak.today")}</Text>
          : <Text style={styles.big}>{t("insights.block.streak.days", { count: s.days })} <Text style={styles.bigSub}>{t("insights.block.streak.without", { name: about })}</Text></Text>}
        <Text style={[styles.line, record && { color: C.green }]}>{record ? t("insights.block.streak.record") : t("insights.block.streak.best", { days: t("insights.block.streak.days", { count: s.best }) })}</Text>
        <StreakDots result={r} />
      </View>
    );
  }

  if (spec.view === "split") {
    const total = r.split.reduce((n, x) => n + x.value, 0) || 1;
    const top = r.split.slice(0, detail ? 8 : 4);
    const rest = r.split.slice(top.length).reduce((n, x) => n + x.value, 0);
    const byTag = !!spec.scope.categories?.length && !spec.scope.tags?.length;
    const label = (id: string | null) => (id == null ? t(byTag ? "insights.block.noTag" : "insights.block.noCategory") : byTag ? names.tag(id) : names.category(id));
    const lines = [...top.map((x) => ({ key: x.id ?? "-", name: label(x.id), value: x.value })), ...(rest ? [{ key: "rest", name: t("insights.block.other"), value: rest }] : [])];
    return (
      <View style={styles.gap}>
        {fig(r.value)}
        <Usual r={r} count={count} />
        <View style={styles.stack}>
          {lines.map((l, i) => <View key={l.key} style={{ flex: l.value / total, backgroundColor: tone(i), borderRadius: 3 }} />)}
        </View>
        {lines.map((l, i) => (
          <View key={l.key} style={styles.legend}>
            <View style={[styles.swatch, { backgroundColor: tone(i) }]} />
            <Text style={styles.legendName}>{l.name}</Text>
            <Text style={styles.legendValue}>{money(l.value)}</Text>
            <Text style={styles.pct}>{Math.round((l.value / total) * 100)}%</Text>
          </View>
        ))}
        {warn}
      </View>
    );
  }

  const bars = <Bars spec={spec} r={r} tall={detail || spec.view === "bars"} picked={picked} onPick={setPicked} />;
  const p = picked != null ? r.bars[picked] : null;
  return (
    <View style={styles.gap}>
      {p ? <Text style={styles.big}>{fig(p.value, styles.big)} <Text style={styles.bigSub}>{barLabel(spec, p.key, true)}</Text></Text> : fig(r.value)}
      {p ? null : <Usual r={r} count={count} />}
      {spec.view === "bars" || detail ? bars : <MiniBars r={r} />}
      {warn}
    </View>
  );
}

function tone(i: number): ColorValue {
  const hues = ["#FF9500", "#AF52DE", "#34C759", "#007AFF", "#FF2D55", "#5AC8FA", "#A2845E", "#5856D6", "#8E8E93"];
  return themeHue(hues[i % hues.length]!);
}

function Usual({ r, count }: { r: BlockResult; count: boolean }) {
  if (r.usual == null) return null;
  if (r.usual === 0) return null;
  const ratio = r.value / r.usual;
  const text = ratio >= 1.95 ? t("insights.block.usual.times", { n: String(Math.round(ratio * 10) / 10) })
    : Math.abs(ratio - 1) < 0.08 ? t("insights.block.usual.same")
    : t(ratio > 1 ? "insights.block.usual.up" : "insights.block.usual.down", { pct: `${Math.round(Math.abs(ratio - 1) * 100)}%` });
  // Spending above the usual is the thing to notice; income above it is good news.
  const up = ratio > 1.08;
  return <Text style={[styles.line, { color: up && !count ? C.orange : C.secondary }]}>{text}</Text>;
}

/** What a bar stands for: a month, a week's Monday, a weekday, or a day. */
function barLabel(spec: BlockSpec, key: string, long = false): string {
  if (spec.time === "weekdays") return t(long ? `insights.block.wdLong.${WD[Number(key)]!}` : `insights.block.wd.${WD[Number(key)]!}`);
  const [, m, d] = key.split("-").map(Number) as [number, number, number];
  if (spec.time === "months" || spec.time === "year") return monthShort(m);
  return long || spec.time === "weeks" ? t("dates.dayMonth", { day: d, month: monthShort(m) }) : String(d);
}

function Bars({ spec, r, tall, picked, onPick }: { spec: BlockSpec; r: BlockResult; tall: boolean; picked: number | null; onPick: (i: number | null) => void }) {
  const max = Math.max(1, ...r.bars.map((b) => b.value), spec.limit ?? 0);
  const many = r.bars.length > 12;
  const h = tall ? 96 : 40;
  // A limit is per bar only when each bar is a whole period: months, weeks, the year's months.
  const perBar = spec.time === "months" || spec.time === "weeks" || spec.time === "year";
  const accent = themeHue("#FF9500");
  return (
    <View>
      <View style={[styles.bars, { height: h }]}>
        {perBar && spec.limit != null ? <View pointerEvents="none" style={[styles.limit, { bottom: (spec.limit / max) * h }]} /> : null}
        {r.bars.map((b, i) => {
          const on = picked === i;
          const over = perBar && spec.limit != null && b.value > spec.limit;
          return (
            <Tap key={b.key} style={styles.slot} dim={0.7} hitSlop={{ top: 8, bottom: 8 }}
              onPress={() => { void Haptics.selectionAsync(); onPick(on ? null : i); }}
              accessibilityRole="button" accessibilityLabel={`${barLabel(spec, b.key, true)}: ${spec.measure === "count" ? t("insights.block.count", { count: b.value }) : `${secretMinor(b.value, r.currency)} ${r.currency}`}`} accessibilityState={{ selected: on }}>
              <View style={{ height: Math.max(b.value ? 3 : 1, (b.value / max) * h), borderRadius: many ? 2 : R.sm / 2,
                backgroundColor: over ? C.orange : on || (picked == null && b.now) ? accent : C.fill, opacity: picked != null && !on ? 0.5 : 1 }} />
            </Tap>
          );
        })}
      </View>
      <View style={styles.labels}>
        {r.bars.map((b, i) => (
          <Text key={b.key} style={[styles.barLabel, (picked === i || (picked == null && b.now)) && styles.barLabelOn]} numberOfLines={1} adjustsFontSizeToFit>
            {many && i % 7 !== 0 && i !== r.bars.length - 1 ? "" : barLabel(spec, b.key)}
          </Text>
        ))}
      </View>
    </View>
  );
}

/** A number card's quiet trend underneath: the same bars, small and without labels. */
function MiniBars({ r }: { r: BlockResult }) {
  const max = Math.max(1, ...r.bars.map((b) => b.value));
  return (
    <View style={[styles.bars, { height: 22, marginTop: S.xs }]} accessible={false}>
      {r.bars.map((b) => <View key={b.key} style={[styles.slot]}><View style={{ height: Math.max(1, (b.value / max) * 22), borderRadius: 2, backgroundColor: b.now ? themeHue("#FF9500") : C.fill }} /></View>)}
    </View>
  );
}

/** The last four weeks as dots: filled on a day it happened, so the streak is something to look at. */
function StreakDots({ result }: { result: BlockResult }) {
  const days = result.streak ? Math.min(28, result.streak.days) : 28;
  return (
    <View style={styles.dots} accessible={false}>
      {Array.from({ length: 28 }, (_, i) => {
        const clean = i >= 28 - days;
        return <View key={i} style={[styles.dot, { backgroundColor: clean ? themeHue("#34C759") : C.fill }]} />;
      })}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  gap: { gap: S.xs },
  big: { ...Type.largeTitle, fontSize: 30, color: C.label },
  bigSub: { ...Type.callout, color: C.secondary },
  sub: { ...Type.footnote, color: C.secondary },
  line: { ...Type.callout, fontWeight: "500", color: C.secondary },
  warn: { color: C.orange, fontWeight: "600" },
  bars: { flexDirection: "row", alignItems: "flex-end", gap: 3, marginTop: S.sm },
  slot: { flex: 1, justifyContent: "flex-end", height: "100%" },
  limit: { position: "absolute", left: 0, right: 0, height: StyleSheet.hairlineWidth * 2, backgroundColor: C.orange, opacity: 0.7 },
  labels: { flexDirection: "row", gap: 3, marginTop: S.xs },
  barLabel: { flex: 1, ...Type.caption2, fontWeight: "500", color: C.tertiary, textAlign: "center" },
  barLabelOn: { color: C.label, fontWeight: "700" },
  stack: { flexDirection: "row", gap: 2, height: 12, marginTop: S.sm, marginBottom: S.xs },
  legend: { flexDirection: "row", alignItems: "center", gap: S.sm, minHeight: 26 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  legendName: { flex: 1, ...Type.body, fontSize: 15, color: C.label },
  legendValue: { ...Type.callout, fontWeight: "500", color: C.label, fontVariant: ["tabular-nums"] },
  pct: { ...Type.footnote, color: C.secondary, width: 40, textAlign: "right", fontVariant: ["tabular-nums"] },
  // Four weeks on one line whatever the width: the dots share it rather than wrap.
  dots: { flexDirection: "row", gap: 3, marginTop: S.sm },
  dot: { flex: 1, maxWidth: 10, aspectRatio: 1, borderRadius: R.pill },
}));
