import { useCallback, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import * as Haptics from "expo-haptics";
import { ActionSheetIOS, Alert } from "@/kit/Dialog";
import { DEFAULT_BLOCK, blockOf, blockRows, createInsight, getRow, listRows, parseInsightParams, remove, save, suggestBlocks, uncarriedTagIds, type BlockHint, type BlockSpec, type Category, type Insight, type InsightParams } from "@kopiyka/core";
import { db } from "@/db";
import { mutate, useQuery } from "@/store";
import { newPickKey, usePickResult } from "@/store/pick";
import { Chip, DeleteRow, ModalHeader, Row, Card } from "@/components/ui";
import { InsightCard } from "@/components/InsightCard";
import { blockScopeLabel, blockTitle, useBlockNames } from "@/components/BlockCard";
import { C, S, Type, themed } from "@/constants/theme";
import { getPeriodStartDay } from "@/lib/period";
import { todayLocal } from "@/lib/dates";
import { secretMinor } from "@/lib/privacy";
import { useDirty, useDiscardGuard } from "@/lib/discard";
import { dismissTo } from "@/lib/nav";
import { t } from "@/i18n";

const MEASURES = ["spent", "earned", "count", "average"] as const;
const TIMES = ["period", "week", "months", "weeks", "weekdays", "year"] as const;
const VIEWS = ["number", "bars", "split", "streak"] as const;
const WD = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

/**
 * A card built like a sentence: "Show me [how much I spent] on [McDonald's] [each month] as [bars],
 * warn me over [200 PLN]". Every bracket is a chip that opens its picker, and the card underneath
 * redraws as each one changes, so building one is playing with it. The dice deal a whole block
 * worth having from the person's own spending (core `suggestBlocks`), one roll at a time.
 */
export default function BuildBlock() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const existing = id && id !== "new" ? (getRow(db, "insights", id) as Insight | undefined) ?? null : null;
  const [params, setParams] = useState<InsightParams>(() => (existing ? parseInsightParams(existing.params) : {}));
  const [spec, setSpec] = useState<BlockSpec>(() => (existing ? blockOf(parseInsightParams(existing.params).block) : DEFAULT_BLOCK));
  const [hint, setHint] = useState<BlockHint | null>(null);
  const [roll, setRoll] = useState(0);
  const exit = useDiscardGuard(useDirty([spec, params]));
  const names = useBlockNames();
  const set = (patch: Partial<BlockSpec>) => { void Haptics.selectionAsync(); setHint(null); setSpec((s) => ({ ...s, ...patch })); };

  // The dice: suggestions from this person's own rows, dealt in turn.
  const hints = useQuery((d) => {
    const today = todayLocal();
    const hidden = uncarriedTagIds(d);
    const tagIds = listRows(d, "tags", "deleted=0 AND archived=0").map((x) => x.id).filter((x) => !hidden.has(x));
    return suggestBlocks(blockRows(d, today), { today, startDay: getPeriodStartDay(), cats: listRows(d, "categories", "deleted=0") as Category[], tagIds });
  });
  const dice = () => {
    if (!hints.length) return;
    const h = hints[roll % hints.length]!;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setRoll((n) => n + 1);
    setHint(h);
    setSpec({ ...h.spec, limit: undefined });
  };

  const keys = useMemo(() => ({ measure: newPickKey("bmeasure"), cats: newPickKey("bcats"), tags: newPickKey("btags"), under: newPickKey("bunder"), time: newPickKey("btime"), view: newPickKey("bview"), limit: newPickKey("blimit"), title: newPickKey("btitle") }), []);
  const currency = spec.currency ?? (listRows(db, "accounts", "deleted=0")[0]?.currency ?? "EUR");
  const option = (key: string, title: string, values: readonly string[], label: (v: string) => string, selected: string) =>
    router.push({ pathname: "/pick/option", params: { key, title, selected, options: JSON.stringify(values.map((v) => ({ value: v, label: label(v) }))) } });
  usePickResult<string>(keys.measure, useCallback((v: string) => set({ measure: v as BlockSpec["measure"] }), []));
  usePickResult<string>(keys.time, useCallback((v: string) => set({ time: v as BlockSpec["time"] }), []));
  usePickResult<string>(keys.view, useCallback((v: string) => set({ view: v as BlockSpec["view"] }), []));
  usePickResult<string[]>(keys.cats, useCallback((v: string[]) => set({ scope: { categories: v.filter((x) => x !== "none") } }), []));
  usePickResult<string[]>(keys.tags, useCallback((v: string[]) => set({ scope: { tags: v } }), []));
  usePickResult<number>(keys.under, useCallback((v: number) => set({ scope: { under_minor: v || undefined } }), []));
  usePickResult<number>(keys.limit, useCallback((v: number) => set({ limit: v || undefined }), []));
  usePickResult<string>(keys.title, useCallback((v: string) => setParams((p) => ({ ...p, title: v.trim() || undefined })), []));
  /** "On what": a short menu, then the picker for it, opened straight from here rather than from another picker. */
  const pickScope = () => {
    const ways = ["all", "categories", "tags", "under"] as const;
    ActionSheetIOS.showActionSheetWithOptions({ title: t("insights.block.scope.pickTitle"), options: [...ways.map((w) => t(`insights.block.scope.${w === "all" ? "everything" : w}`)), t("common.cancel")], cancelButtonIndex: ways.length }, (i) => {
      const v = ways[i];
      if (v === "all") set({ scope: {} });
      else if (v === "categories") router.push({ pathname: "/pick/categories", params: { key: keys.cats, selected: (spec.scope.categories ?? []).join(","), title: t("insights.block.scope.categories") } });
      else if (v === "tags") router.push({ pathname: "/pick/tags", params: { key: keys.tags, selected: (spec.scope.tags ?? []).join(",") } });
      else if (v === "under") router.push({ pathname: "/pick/amount", params: { key: keys.under, title: t("insights.block.scope.under"), currency, value: String(spec.scope.under_minor ?? "") } });
    });
  };

  const count = spec.measure === "count";
  const limitLabel = spec.limit == null ? t("insights.block.s.noLimit") : count ? t("insights.block.count", { count: spec.limit }) : `${secretMinor(spec.limit, currency)} ${currency}`;
  const word = (w: string) => <Text style={styles.word}>{w}</Text>;
  // Each chip hugs its words (`compact`): a chip that grows to fill its row reads as a gap in a sentence.
  const chip = (label: string, onPress: () => void, a11y: string) => <Chip compact label={label} active onPress={onPress} a11yLabel={`${label}, ${a11y}`} />;

  const preview: Insight = { ...(existing ?? { id: "preview", sort: 0, deleted: 0, updated_at: "", created_at: "" } as unknown as Insight), kind: "custom", params: JSON.stringify({ ...params, block: spec }) };
  const commit = () => {
    const json = JSON.stringify({ ...params, block: spec });
    mutate((d) => existing ? save(d, "insights", { ...existing, kind: "custom", params: json })
      : createInsight(d, { kind: "custom", params: json, sort: (listRows(d, "insights", "deleted=0") as Insight[]).reduce((m, i) => Math.max(m, i.sort + 1), 0) }));
    exit(() => router.back());
  };
  const del = () => existing && Alert.alert(t("insights.edit.removeTitle"), undefined, [{ text: t("common.cancel"), style: "cancel" }, { text: t("insights.edit.remove"), style: "destructive", onPress: () => { mutate((d) => remove(d, "insights", existing.id)); exit(() => dismissTo({ pathname: "/insights" })); } }]);
  const hintText = hint ? hintLine(hint, names) : null;

  return (
    <View style={{ flex: 1, backgroundColor: C.bgGrouped }}>
      <ModalHeader title={existing ? t("insights.block.build.editTitle") : t("insights.block.build.newTitle")} left={{ label: t("common.cancel"), onPress: () => exit(() => router.back()) }} right={{ label: t("common.save"), onPress: commit }} />
      <ScrollView contentContainerStyle={{ paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        {/* The sentence: words and chips flow together and wrap like text. */}
        <View style={styles.sentence}>
          {word(t("insights.block.s.show"))}
          {chip(t(`insights.block.measure.${spec.measure}`), () => option(keys.measure, t("insights.block.s.show"), MEASURES, (v) => t(`insights.block.measure.${v as BlockSpec["measure"]}`), spec.measure), t("insights.block.s.show"))}
          {word(t("insights.block.s.on"))}
          {chip(blockScopeLabel({ ...spec, currency }, names), pickScope, t("insights.block.scope.pickTitle"))}
          {chip(t(`insights.block.time.${spec.time}`), () => option(keys.time, t("insights.block.time.months"), TIMES, (v) => t(`insights.block.time.${v as BlockSpec["time"]}`), spec.time), t("insights.block.time.months"))}
          {word(t("insights.block.s.as"))}
          {chip(t(`insights.block.view.${spec.view}`), () => option(keys.view, t("insights.block.s.as"), VIEWS, (v) => t(`insights.block.view.${v as BlockSpec["view"]}`), spec.view), t("insights.block.s.as"))}
          {spec.view !== "streak" ? <>
            {word(t("insights.block.s.warn"))}
            {chip(limitLabel, () => router.push({ pathname: "/pick/amount", params: { key: keys.limit, title: t("insights.block.s.warn"), currency, value: String(spec.limit ?? "") } }), t("insights.block.s.warn"))}
          </> : null}
        </View>

        {hints.length ? (
          <View style={styles.diceRow}>
            <Chip compact icon="dice" label={t("insights.block.dice")} onPress={dice} a11yLabel={t("insights.block.diceA11y")} />
            {hintText ? <Text style={styles.hint}>{hintText}</Text> : null}
          </View>
        ) : null}

        <View style={styles.preview}>
          <InsightCard insight={preview} preview />
        </View>

        <Card style={styles.nameCard}>
          <Row icon="textformat" iconColor="#8E8E93" title={t("insights.edit.title")} subtitle={params.title || blockTitle(spec, names)}
            onPress={() => router.push({ pathname: "/pick/text", params: { key: keys.title, title: t("insights.edit.title"), value: params.title || blockTitle(spec, names) } })} />
        </Card>
        {existing ? <DeleteRow label={t("insights.edit.remove")} onPress={del} /> : null}
      </ScrollView>
    </View>
  );
}

/** The dice's one line about what it dealt and why. */
function hintLine(h: BlockHint, names: ReturnType<typeof useBlockNames>): string {
  const name = h.about ? names.tag(h.about) : "";
  switch (h.kind) {
    case "rising": return t("insights.block.hint.rising", { name, n: String(h.n) });
    case "habit": return t("insights.block.hint.habit", { name });
    case "small": return t("insights.block.hint.small");
    case "weekday": return t("insights.block.hint.weekday", { day: t(`insights.block.wdLong.${WD[h.n]!}`), pct: String(h.m ?? 0) });
    case "top": return t("insights.block.hint.top");
  }
}

const styles = themed(() => StyleSheet.create({
  sentence: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: S.sm, paddingHorizontal: S.xl, paddingTop: S.lg },
  word: { ...Type.title3, color: C.label },
  diceRow: { flexDirection: "row", alignItems: "center", gap: S.md, paddingHorizontal: S.lg, paddingTop: S.lg },
  hint: { flex: 1, ...Type.footnote, color: C.secondary },
  preview: { paddingTop: S.lg },
  nameCard: { marginHorizontal: S.lg, marginTop: S.xl },
}));
