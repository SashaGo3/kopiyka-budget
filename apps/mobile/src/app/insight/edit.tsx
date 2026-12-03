import { useCallback, useMemo, useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Alert } from "@/kit/Dialog";
import { router, useLocalSearchParams } from "expo-router";
import { INSIGHT_KINDS, createInsight, formatMinor, getRow, listRows, parseInsightParams, remove, retiredKind, save, subscriptionsPerYear, type Insight, type InsightKind, type InsightParams, type RecurringRule } from "@kopiyka/core";
import { SymbolView } from "expo-symbols";
import { db } from "@/db";
import { mutate, useQuery } from "@/store";
import { newPickKey, usePickResult } from "@/store/pick";
import { Card, DeleteRow, ModalHeader, Row, SectionHeader, Segmented, Tap, ToggleRow } from "@/components/ui";
import { humanDayTime, todayLocal } from "@/lib/dates";
import { InsightCard } from "@/components/InsightCard";
import { C, S, themed, themeTone, Fonts } from "@/constants/theme";
import { INSIGHT_GROUPS, INSIGHT_LOOK, addableKinds, comfortDefaults, kindsIn, kindHint, kindTitle, perPeriod, ruleTitle } from "@/lib/insights";
import { catName, acctName } from "@/lib/names";
import { t } from "@/i18n";
import { useDirty, useDiscardGuard } from "@/lib/discard";
import { dismissTo } from "@/lib/nav";

export default function InsightEdit() {
  const { id, kind: presetKind, params: presetParams } = useLocalSearchParams<{ id: string; kind?: string; params?: string }>();
  const existing = id === "new" ? null : (getRow(db, "insights", id) as Insight | undefined) ?? null;
  const [kind, setKind] = useState<InsightKind | null>((existing ? retiredKind(existing.kind) ?? existing.kind : null) ?? (presetKind as InsightKind) ?? null);
  const [p, setP] = useState<InsightParams>(() => (existing ? parseInsightParams(existing.params) : presetParams ? parseInsightParams(presetParams) : {}));
  const exit = useDiscardGuard(useDirty([kind, p]));
  const leave = useCallback(() => exit(() => router.back()), [exit]);
  const names = useQuery((d) => ({ accounts: new Map(listRows(d, "accounts", "1=1").map((a) => [a.id, a])), categories: new Map(listRows(d, "categories", "1=1").map((c) => [c.id, catName(c)])), tags: new Map(listRows(d, "tags", "1=1").map((x) => [x.id, x.name])) }));
  const subs = useQuery((d) => subscriptionsPerYear(d).lines);
  const expenseRules = useQuery((d) => listRows(d, "recurring_rules", "deleted=0 AND active=1 AND amount_minor<0", [], "next_date") as RecurringRule[]);
  const others = useQuery((d) => (listRows(d, "insights", "deleted=0") as Insight[]).filter((i) => i.id !== existing?.id));
  const kinds = addableKinds(others);
  const excluded = new Set(p.exclude_rule_ids ?? []);
  const toggleRule = (id: string) => setP((s) => { const ex = new Set(s.exclude_rule_ids ?? []); if (ex.has(id)) ex.delete(id); else ex.add(id); return { ...s, exclude_rule_ids: [...ex] }; });
  const keys = useMemo(() => ({ title: newPickKey("ititle"), acc: newPickKey("iacc"), accs: newPickKey("iaccs"), target: newPickKey("itarget"), monthly: newPickKey("imonthly"), months: newPickKey("imonths"), deadline: newPickKey("ideadline"), cats: newPickKey("icats"), ctags: newPickKey("ictags") }), []);
  const startKind = (k: InsightKind) => {
    setKind(k);
    if (k === "safety_buffer") setP((s) => ({ ...s, category_ids: s.category_ids?.length ? s.category_ids : comfortDefaults(db), months: s.months ?? 0, extra_pct: s.extra_pct ?? 10 }));
  };
  const tagsFor = useRef<string | null>(null);
  usePickResult<string[]>(keys.ctags, useCallback((v: string[]) => {
    const cid = tagsFor.current; if (!cid) return;
    setP((s) => { const ct = { ...(s.category_tags ?? {}) }; if (v.length) ct[cid] = v; else delete ct[cid]; return { ...s, category_tags: Object.keys(ct).length ? ct : undefined }; });
  }, []));
  const defaultName = kind ? kindTitle(kind) : "";
  usePickResult<string>(keys.title, useCallback((v: string) => setP((s) => ({ ...s, title: v.trim() && v.trim() !== defaultName ? v.trim() : undefined })), [defaultName]));
  usePickResult<string>(keys.acc, useCallback((v: string) => setP((s) => ({ ...s, account_id: v })), []));
  usePickResult<string[]>(keys.accs, useCallback((v: string[]) => setP((s) => { const { account_id: _, ...rest } = s; return { ...rest, account_ids: v }; }), []));
  usePickResult<number>(keys.target, useCallback((v: number) => setP((s) => ({ ...s, target_minor: v })), []));
  usePickResult<number>(keys.monthly, useCallback((v: number) => setP((s) => ({ ...s, monthly_minor: v })), []));
  usePickResult<string>(keys.deadline, useCallback((v: string) => setP((s) => ({ ...s, deadline: v })), []));
  usePickResult<string>(keys.months, useCallback((v: string) => setP((s) => ({ ...s, months: Number(v) })), []));
  usePickResult<string[]>(keys.cats, useCallback((v: string[]) => setP((s) => {
    const ids = v.filter((x) => x !== "none");
    const ct = Object.fromEntries(Object.entries(s.category_tags ?? {}).filter(([k]) => ids.includes(k)));
    return { ...s, category_ids: ids, category_tags: Object.keys(ct).length ? ct : undefined };
  }), []));
  const kindName = defaultName;
  const account = p.account_id ? names.accounts.get(p.account_id) : undefined;
  const currency = account?.currency ?? "EUR";
  const needsAccount = kind === "savings_goal" || kind === "account_balance";
  const bufferAccounts = p.account_ids?.length ? p.account_ids : p.account_id ? [p.account_id] : [];
  const needsTarget = kind === "savings_goal";
  const needsCategories = kind === "checklist" || kind === "regular";
  const hasCategories = !!p.category_ids?.length || (kind === "checklist" && !!p.include_recurring);
  const valid = !!kind && (!needsAccount || !!p.account_id) && (kind !== "safety_buffer" || bufferAccounts.length > 0) && (!needsCategories || hasCategories);
  const required = (missing: boolean) => (missing ? C.orange : undefined);
  const kindTone = themeTone(kind ? INSIGHT_LOOK[kind]?.color ?? "#8E8E93" : "#8E8E93");
  const commit = (k: InsightKind | null = kind, params: InsightParams = p) => {
    if (!k) return;
    mutate((d) => existing ? save(d, "insights", { ...existing, kind: k, params: JSON.stringify(params) }) : createInsight(d, { kind: k, params: JSON.stringify(params), sort: nextSort(d) }));
    leave();
  };
  const del = () => existing && Alert.alert(t("insights.edit.removeTitle"), undefined, [{ text: t("common.cancel"), style: "cancel" }, { text: t("insights.edit.remove"), style: "destructive", onPress: () => { mutate((d) => remove(d, "insights", existing.id)); exit(() => dismissTo({ pathname: "/insights" })); } }]);
  const money = (minor?: number) => (minor != null ? `${formatMinor(minor, currency)} ${currency}` : t("insights.edit.notSet"));
  const catList = (p.category_ids ?? []).map((cid) => names.categories.get(cid) ?? "?").join(", ");

  return (
    <View style={{ flex: 1, backgroundColor: C.bgGrouped }}>
      <ModalHeader title={existing ? t("insights.edit.editTitle") : t("insights.edit.newTitle")} left={{ label: t("common.cancel"), onPress: () => router.back() }} right={{ label: t("common.save"), onPress: () => commit(), disabled: !valid }} />
      <ScrollView contentContainerStyle={{ paddingBottom: 60 }}>
        {!kind ? (
          <>
            <Text style={styles.question}>{t("insights.edit.question")}</Text>
            <Card style={styles.build}>
              <Row icon={INSIGHT_LOOK.custom.icon} iconColor={INSIGHT_LOOK.custom.color} title={t("insights.block.build.cta")} subtitle={t("insights.block.build.ctaHint")}
                onPress={() => router.replace({ pathname: "/insight/build", params: { id: "new" } })} />
            </Card>
            {INSIGHT_GROUPS.map((g) => {
              const here = kindsIn(g.id, kinds);
              if (!here.length) return null;
              return (
                <View key={g.id}>
                  <SectionHeader>{t(`insights.edit.group.${g.id}`)}</SectionHeader>
                  <Card>{here.map((k, i) => <Row key={k.kind} icon={INSIGHT_LOOK[k.kind].icon} iconColor={INSIGHT_LOOK[k.kind].color} title={kindTitle(k.kind)} subtitle={kindHint(k.kind)}
                    onPress={() => (k.instant ? commit(k.kind, {}) : startKind(k.kind))} right={k.instant ? <Text style={styles.instant}>{t("insights.edit.addNow")}</Text> : undefined} style={i > 0 ? styles.divider : undefined} />)}</Card>
                </View>
              );
            })}
            {kinds.length < INSIGHT_KINDS.length ? <Text style={[styles.hint, { marginTop: S.sm }]}>{t("insights.edit.offeredOnce")}</Text> : null}
          </>
        ) : (
          <>
            <View style={styles.kindHead}>
              <View style={[styles.kindIcon, { backgroundColor: kindTone.fill }]}><SymbolView name={INSIGHT_LOOK[kind]?.icon ?? "sparkles"} size={20} tintColor={kindTone.glyph} /></View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.kindTitle}>{kindName}</Text>
                <Text style={styles.kindHint}>{kindHint(kind)}</Text>
              </View>
            </View>
            <Card>
              <Row icon="textformat" iconColor="#8E8E93" title={t("insights.edit.title")} subtitle={p.title || t("insights.edit.defaultTitle", { title: kindName })} onPress={() => router.push({ pathname: "/pick/text", params: { key: keys.title, title: t("insights.edit.title"), value: p.title || kindName } })} />
              {needsAccount ? <Row icon="creditcard" title={t("insights.edit.account")} subtitle={acctName(account) ?? t("insights.edit.required")} subtitleColor={required(!account)} onPress={() => router.push({ pathname: "/pick/account", params: { key: keys.acc, selected: p.account_id ?? "" } })} style={styles.divider} /> : null}
              {kind === "safety_buffer" ? (
                <>
                  <Row icon="creditcard" title={t("insights.edit.bufferAccounts")} subtitle={bufferAccounts.map((id) => acctName(names.accounts.get(id))).filter(Boolean).join(", ") || t("insights.edit.required")} subtitleColor={required(!bufferAccounts.length)}
                    onPress={() => router.push({ pathname: "/pick/accounts", params: { key: keys.accs, selected: bufferAccounts.join(",") } })} style={styles.divider} />
                  <Row icon="house" iconColor="#32ADE6" title={t("insights.edit.comfort")} subtitle={catList || t("insights.edit.mostImportant")}
                    onPress={() => router.push({ pathname: "/pick/categories", params: { key: keys.cats, selected: (p.category_ids ?? []).join(","), title: t("insights.edit.comfort") } })} style={styles.divider} />
                </>
              ) : null}
              {needsTarget ? <Row icon="flag" iconColor="#34C759" title={t("insights.edit.target")} subtitle={money(p.target_minor)} onPress={() => router.push({ pathname: "/pick/amount", params: { key: keys.target, title: t("insights.edit.target"), currency, value: String(p.target_minor ?? "") } })} style={styles.divider} /> : null}
              {needsTarget ? <Row icon="calendar" iconColor="#FF9F0A" title={t("future.goal.deadline")} subtitle={p.deadline ? humanDayTime(p.deadline, null, todayLocal(), true) : t("future.goal.noDeadline")}
                onPress={() => router.push({ pathname: "/pick/date", params: { key: keys.deadline, selected: p.deadline ?? `${Number(todayLocal().slice(0, 4)) + 1}${todayLocal().slice(4)}` } })} style={styles.divider}
                right={p.deadline ? <Tap onPress={() => setP((s) => { const { deadline: _, ...rest } = s; return rest; })} hitSlop={10} accessibilityRole="button" accessibilityLabel={t("future.goal.clearDeadline")}><SymbolView name="xmark.circle.fill" size={20} tintColor={C.tertiary} /></Tap> : undefined} /> : null}
              {kind === "checklist" || kind === "regular" ? <Row icon="folder" iconColor="#FF9F0A" title={t("insights.edit.categories")} subtitle={catList || (kind === "checklist" && p.include_recurring ? t("insights.edit.none") : t("insights.edit.required"))} subtitleColor={required(!hasCategories)} onPress={() => router.push({ pathname: "/pick/categories", params: { key: keys.cats, selected: (p.category_ids ?? []).join(","), title: t("insights.edit.categories") } })} style={styles.divider} /> : null}
            </Card>
            {kind === "checklist" && p.category_ids?.length ? (
              <>
                <SectionHeader>{t("insights.edit.perTag.title")}</SectionHeader>
                <Card>
                  {p.category_ids.map((cid, i) => {
                    const tags = p.category_tags?.[cid] ?? [];
                    return <Row key={cid} icon="number" iconColor="#5E5CE6" title={names.categories.get(cid) ?? "?"}
                      subtitle={tags.length ? tags.map((x) => `#${names.tags.get(x) ?? "?"}`).join(" ") : t("insights.edit.perTag.once")}
                      onPress={() => { tagsFor.current = cid; router.push({ pathname: "/pick/tags", params: { key: keys.ctags, selected: tags.join(","), category: cid } }); }} style={i > 0 ? styles.divider : undefined} />;
                  })}
                </Card>
                <Text style={[styles.hint, { marginTop: S.sm }]}>{t("insights.edit.perTag.hint")}</Text>
              </>
            ) : null}
            {kind === "checklist" ? (
              <>
                <Card style={{ marginTop: S.md }}>
                  <ToggleRow icon="repeat" iconColor="#AF52DE" title={t("insights.edit.recurring.title")} subtitle={t("insights.edit.recurring.subtitle")}
                    value={!!p.include_recurring} onChange={(v) => setP((s) => ({ ...s, include_recurring: v || undefined }))} />
                </Card>
              </>
            ) : null}
            {kind === "checklist" && p.include_recurring && expenseRules.length ? (
              <>
                <SectionHeader>{t("insights.edit.recurring.which")}</SectionHeader>
                <Card>
                  {expenseRules.map((r, i) => {
                    const cur = names.accounts.get(r.account_id)?.currency ?? "";
                    return <Row key={r.id} title={ruleTitle(r)} subtitle={t("insights.subscriptions.amountPer", { amount: `${formatMinor(Math.abs(r.amount_minor), cur)} ${cur}`, per: perPeriod(r.frequency, r.interval) })} onPress={() => toggleRule(r.id)} style={i > 0 ? styles.divider : undefined}
                      right={<SymbolView name={excluded.has(r.id) ? "circle" : "checkmark.circle.fill"} size={22} tintColor={excluded.has(r.id) ? C.tertiary : C.tint} />} />;
                  })}
                </Card>
                <Text style={[styles.hint, { marginTop: S.sm }]}>{t("insights.edit.recurring.whichHint")}</Text>
              </>
            ) : null}
            {kind === "regular" ? (
              <>
                <View style={{ paddingHorizontal: S.lg, marginTop: S.md }}><Segmented<"weekly" | "monthly"> value={p.frequency ?? "monthly"} onChange={(v) => setP((s) => ({ ...s, frequency: v }))} options={[{ value: "weekly", label: t("insights.edit.perWeek") }, { value: "monthly", label: t("insights.edit.perMonth") }]} /></View>
                <SectionHeader>{t("insights.edit.averageOver")}</SectionHeader>
                <View style={{ paddingHorizontal: S.lg }}>
                  <Segmented<"3" | "6" | "12"> value={String(p.window_months ?? (p.frequency === "weekly" ? 3 : 6)) as "3" | "6" | "12"} onChange={(v) => setP((s) => ({ ...s, window_months: Number(v) }))}
                    options={[{ value: "3", label: t("insights.months", { count: 3 }) }, { value: "6", label: t("insights.months", { count: 6 }) }, { value: "12", label: t("insights.months", { count: 12 }) }]} />
                </View>
              </>
            ) : null}
            {kind === "safety_buffer" ? (
              <>
                <Text style={[styles.hint, { marginTop: S.sm }]}>{t("insights.edit.bufferAccountsHint")}</Text>
                <Card style={{ marginTop: S.md }}>
                  <ToggleRow icon="umbrella" iconColor="#32ADE6" title={t("insights.edit.cushion")} subtitle={t("insights.edit.cushionSubtitle")}
                    value={!!p.extra_pct} onChange={(v) => setP((s) => ({ ...s, extra_pct: v ? 10 : 0 }))} />
                </Card>
                <SectionHeader>{t("insights.edit.goal")}</SectionHeader>
                <View style={{ paddingHorizontal: S.lg }}>
                  <Segmented<"0" | "3" | "6" | "12"> value={String(p.months ?? 3) as "0" | "3" | "6" | "12"} onChange={(v) => setP((s) => ({ ...s, months: Number(v) }))}
                    options={[{ value: "0", label: t("insights.edit.noGoal") }, { value: "3", label: t("insights.months", { count: 3 }) }, { value: "6", label: t("insights.months", { count: 6 }) }, { value: "12", label: t("insights.months", { count: 12 }) }]} />
                </View>
                <Text style={[styles.hint, { marginTop: S.sm }]}>{t("insights.edit.goalHint")}</Text>
              </>
            ) : null}
            {kind === "subscriptions" ? (
              <>
                <SectionHeader>{t("insights.edit.includedRules")}</SectionHeader>
                <Card>
                  {subs.map((l, i) => (
                    <Row key={l.rule.id} title={ruleTitle(l.rule)} subtitle={t("insights.edit.ruleLine", { amount: `${formatMinor(Math.abs(l.rule.amount_minor), l.currency)} ${l.currency}`, per: perPeriod(l.rule.frequency, l.rule.interval), yearly: `${formatMinor(l.yearly_minor, l.currency)} ${l.currency}` })} onPress={() => toggleRule(l.rule.id)} style={i > 0 ? styles.divider : undefined}
                      right={<SymbolView name={excluded.has(l.rule.id) ? "circle" : "checkmark.circle.fill"} size={22} tintColor={excluded.has(l.rule.id) ? C.tertiary : C.tint} />} />
                  ))}
                  {subs.length === 0 ? <Row title={t("insights.edit.noRules")} subtitle={t("insights.edit.noRulesHint")} /> : null}
                </Card>
              </>
            ) : null}
            <SectionHeader>{t("insights.edit.preview")}</SectionHeader>
            <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <InsightCard preview insight={{ ...(existing ?? { id: "preview", sort: 0, deleted: 0, updated_at: "", created_at: "" } as unknown as Insight), kind, params: JSON.stringify(p) }} />
            </View>
            {existing ? <View style={{ marginTop: S.xl }}><DeleteRow label={t("insights.edit.removeInsight")} onPress={del} /></View> : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}

function nextSort(d: Parameters<typeof listRows>[0]): number {
  return (listRows(d, "insights", "deleted=0") as Insight[]).reduce((m, i) => Math.max(m, i.sort + 1), 0);
}

const styles = themed(() => StyleSheet.create({
  build: { marginHorizontal: S.lg, marginBottom: S.sm },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  hint: { color: C.secondary, fontSize: 13, paddingHorizontal: S.xl },
  question: { fontFamily: Fonts.rounded, color: C.label, fontSize: 22, fontWeight: "700", paddingHorizontal: S.xl, paddingTop: S.md },
  instant: { fontFamily: Fonts.rounded, color: C.tint, fontSize: 15, fontWeight: "600" },
  kindHead: { flexDirection: "row", alignItems: "center", gap: S.md, paddingHorizontal: S.xl, paddingTop: S.lg, paddingBottom: S.md },
  kindIcon: { width: 40, height: 40, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  kindTitle: { fontFamily: Fonts.rounded, color: C.label, fontSize: 20, fontWeight: "700" },
  kindHint: { color: C.secondary, fontSize: 15, marginTop: 2 },
}));
