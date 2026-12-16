import { useEffect, useMemo, useRef, useState } from "react";
import { Field } from "@/kit/Field";
import { AccessibilityInfo, FlatList, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import Reanimated, { ZoomIn } from "react-native-reanimated";
import { router, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { archivedCategoryIds, categorySearchNames, debtChoices, folderIds, formatMinor, listRows, payeeOptions, type Category } from "@kopiyka/core";
import { useQuery } from "@/store";
import { resolvePick } from "@/store/pick";
import { CategoryIcon, Tap, ButtonText } from "@/components/ui";
import { C, R, S, themed, Fonts, Type } from "@/constants/theme";
import { catName, orderedCategories } from "@/lib/names";
import { t } from "@/i18n";

const RECENT = 6;
const AUTO_PICK_MS = 550;

type Pickable = Category & { folder: Category | null; uses: number; isFolder: boolean; label: string; folderLabel: string | null; also: string[] };
type Item =
  | { row: "header"; id: string; title: string; folder?: Category }
  | { row: "cat"; id: string; cat: Pickable; showFolder: boolean; indent?: boolean };

export default function PickCategory() {
  const { key, kind, selected, folders: withFolders, debts: withDebts, payee, note, except, taken } = useLocalSearchParams<{ key: string; kind?: string; selected?: string; folders?: string; debts?: string; payee?: string; note?: string; except?: string; taken?: string }>();
  const allowFolders = withFolders === "1";
  const [q, setQ] = useState("");
  const chosenDebt = selected?.startsWith("debt:") ? selected.slice(5) : null;
  const debts = useQuery((db) => (withDebts === "1" ? debtChoices(db, chosenDebt) : []), [withDebts, chosenDebt]);
  const [debtStep, setDebtStep] = useState(false);
  const { pickable, sections } = useQuery((db) => {
    const all = orderedCategories(db, listRows(db, "categories", "deleted=0", [], "sort, name"));
    const byId = new Map(all.map((c) => [c.id, c]));
    const folders = folderIds(all);
    const retired = archivedCategoryIds(all);
    const since = new Date(Date.now() - 180 * 86_400_000).toISOString().slice(0, 10);
    const usage = new Map(db.all<{ category_id: string; n: number }>(`SELECT category_id, COUNT(*) AS n FROM transactions WHERE deleted=0 AND category_id IS NOT NULL AND date>=? GROUP BY category_id`, [since]).map((r) => [r.category_id, r.n]));
    const wanted = !kind || kind === "expense" ? "expense" : "income";
    const used = new Set(taken ? taken.split(",") : []);
    const list: Pickable[] = all
      .filter((c) => c.id === selected || (!retired.has(c.id) && !used.has(c.id) && (allowFolders || !folders.has(c.id)) && (c.kind === wanted || (c.parent_id && byId.get(c.parent_id)?.kind === wanted))))
      .map((c) => {
        const folder = c.parent_id ? byId.get(c.parent_id) ?? null : null;
        return { ...c, folder, uses: usage.get(c.id) ?? 0, isFolder: folders.has(c.id), label: catName(c), folderLabel: folder ? catName(folder) : null, also: [...categorySearchNames(c), ...(folder ? categorySearchNames(folder) : [])].map((n) => n.toLowerCase()) };
      });

    const out: Item[] = [];
    const current = list.find((c) => c.id === selected);
    if (current) { out.push({ row: "header", id: "h-assigned", title: t("pick.category.assigned") }, { row: "cat", id: `a-${current.id}`, cat: current, showFolder: true }); }
    const shopIds = payee || note ? [...new Set(payeeOptions(db, payee, note, 6, except).map((o) => o.category_id).filter((x): x is string => !!x))] : [];
    const atShop = shopIds.filter((id) => id !== selected).map((id) => list.find((c) => c.id === id)).filter((c): c is Pickable => !!c && !c.isFolder);
    if (atShop.length) { out.push({ row: "header", id: "h-shop", title: t("pick.category.thisShop") }); for (const c of atShop) out.push({ row: "cat", id: `p-${c.id}`, cat: c, showFolder: true }); }
    const recent = list.filter((c) => c.uses > 0 && c.id !== selected && !atShop.includes(c)).sort((a, b) => b.uses - a.uses || a.label.localeCompare(b.label)).slice(0, RECENT);
    if (recent.length) { out.push({ row: "header", id: "h-recent", title: t("pick.category.recent") }); for (const c of recent) out.push({ row: "cat", id: `r-${c.id}`, cat: c, showFolder: true }); }
    for (const f of all.filter((c) => folders.has(c.id))) {
      const kids = list.filter((c) => c.parent_id === f.id);
      if (!kids.length) continue;
      const whole = list.find((c) => c.id === f.id);
      if (allowFolders && whole) out.push({ row: "cat", id: `g-${f.id}`, cat: whole, showFolder: false });
      else out.push({ row: "header", id: `h-${f.id}`, title: catName(f), folder: f });
      for (const c of kids) out.push({ row: "cat", id: `f-${c.id}`, cat: c, showFolder: false, indent: allowFolders });
    }
    const loose = list.filter((c) => !c.parent_id && !c.isFolder);
    if (loose.length) { out.push({ row: "header", id: "h-loose", title: t("pick.category.noFolder") }); for (const c of loose) out.push({ row: "cat", id: `l-${c.id}`, cat: c, showFolder: false }); }
    return { pickable: list, sections: out };
  }, [kind, selected, allowFolders, payee, note, except, taken]);

  const ql = q.trim().toLowerCase();
  const found = useMemo(() => pickable.filter((c) => c.also.some((n) => n.includes(ql))), [pickable, ql]);
  const data: Item[] = ql ? found.map((c) => ({ row: "cat" as const, id: `s-${c.id}`, cat: c, showFolder: true })) : sections;
  const chosen = useRef(false);
  const choose = (id: string | null) => { if (chosen.current) return; chosen.current = true; resolvePick(key, id); router.back(); };

  const hit = useMemo(() => {
    if (ql.length < 3) return undefined;
    const leaves = pickable.filter((c) => !c.isFolder);
    const starts = leaves.filter((c) => categorySearchNames(c).some((n) => n.toLowerCase().startsWith(ql)));
    const inc = found.filter((c) => !c.isFolder);
    return starts.length === 1 ? starts[0] : starts.length === 0 ? (inc.length === 1 ? inc[0] : undefined) : undefined;
  }, [ql, pickable, found]);
  const auto = debtStep ? null : hit?.id ?? null;

  useEffect(() => {
    if (!auto || !hit) return;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    AccessibilityInfo.announceForAccessibility(t("pick.category.autoPicked", { name: hit.label }));
    const id = setTimeout(() => choose(auto), AUTO_PICK_MS);
    return () => clearTimeout(id);
  }, [auto]); // eslint-disable-line react-hooks/exhaustive-deps

  if (debtStep) return (
    <FlatList
      style={{ flex: 1, backgroundColor: C.bgGrouped }}
      data={debts}
      keyExtractor={(d) => d.id}
      contentContainerStyle={{ paddingBottom: 60 }}
      ListHeaderComponent={
        <View>
          <Tap onPress={() => setDebtStep(false)} style={styles.back} hitSlop={8} accessibilityRole="button" accessibilityLabel={t("pick.category.debtBack")}>
            <SymbolView name="chevron.left" size={14} tintColor={C.tint} /><ButtonText style={styles.backText}>{t("pick.category.debtBack")}</ButtonText>
          </Tap>
          <Text style={styles.debtTitle}>{t("pick.category.whichDebt")}</Text>
        </View>
      }
      renderItem={({ item: d }) => (
        <Tap onPress={() => choose(`debt:${d.id}`)} style={styles.row} accessibilityRole="button" accessibilityLabel={d.person} accessibilityState={{ selected: chosenDebt === d.id }}>
          <View style={styles.noIcon}><SymbolView name={d.direction === "i_owe" ? "arrow.up.right" : "arrow.down.left"} size={14} tintColor={C.secondary} /></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.name}>{d.person}</Text>
            <Text style={styles.folder}>{t(d.direction === "i_owe" ? "pick.category.debtYouOwe" : "pick.category.debtOwedToYou", { amount: `${formatMinor(d.amount_minor, d.currency)} ${d.currency}` })}</Text>
          </View>
          {chosenDebt === d.id ? <Check /> : null}
        </Tap>
      )}
    />
  );

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: C.bgGrouped }}
      data={data}
      keyExtractor={(i) => i.id}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      automaticallyAdjustKeyboardInsets
      contentContainerStyle={{ paddingBottom: 60 }}
      ListHeaderComponent={
        <View>
          <Field icon="magnifyingglass" wrapStyle={styles.search} autoFocus value={q} onChangeText={setQ} placeholder={t("pick.category.search")} style={styles.input} autoCorrect={false} clearButtonMode="while-editing" accessibilityLabel={t("pick.category.search")} />
          {!ql ? <Tap onPress={() => choose(null)} style={styles.row} accessibilityRole="button" accessibilityLabel={t("common.noCategory")}><View style={styles.noIcon}><SymbolView name="minus" size={14} tintColor={C.tertiary} /></View><Text style={[styles.name, { color: C.secondary }]}>{t("common.noCategory")}</Text>{!selected ? <Check /> : null}</Tap> : null}
          {!ql && debts.length ? (
            <Tap onPress={() => setDebtStep(true)} style={styles.row} accessibilityRole="button" accessibilityLabel={t("pick.category.debt")} accessibilityHint={t("pick.category.debtHint")}>
              <View style={styles.noIcon}><SymbolView name="creditcard.and.123" size={14} tintColor={C.secondary} /></View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.name}>{t("pick.category.debt")}</Text>
                <Text style={styles.folder}>{chosenDebt ? debts.find((d) => d.id === chosenDebt)?.person ?? "" : t("pick.category.debtSub")}</Text>
              </View>
              {chosenDebt ? <Check /> : <SymbolView name="chevron.right" size={12} tintColor={C.tertiary} />}
            </Tap>
          ) : null}
        </View>
      }
      renderItem={({ item }) => {
        if (item.row === "header") return (
          <View style={styles.headerRow}>
            {item.folder ? <CategoryIcon name={catName(item.folder)} icon={item.folder.icon} color={item.folder.color} size={18} /> : null}
            <Text style={styles.header}>{item.title}</Text>
          </View>
        );
        const c = item.cat;
        return (
          <Tap onPress={() => choose(c.id)} style={[styles.row, item.indent && styles.indent, auto === c.id && styles.autoRow]} accessibilityRole="button" accessibilityLabel={c.isFolder ? t("pick.category.wholeA11y", { name: c.label }) : c.folderLabel ? t("pick.category.inA11y", { name: c.label, folder: c.folderLabel }) : c.label} accessibilityState={{ selected: selected === c.id }}>
            <CategoryIcon name={c.label} icon={c.icon} color={c.color} size={32} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.name}>{c.label}</Text>
              {c.isFolder ? <Text style={styles.folder}>{allowFolders ? t("pick.category.everything") : t("pick.category.folder")}</Text> : item.showFolder && c.folder ? (
                <View style={styles.folderRow}>
                  <CategoryIcon name={c.folderLabel ?? c.folder.name} icon={c.folder.icon} color={c.folder.color} size={14} />
                  <Text style={styles.folder}>{c.folderLabel}</Text>
                </View>
              ) : null}
            </View>
            {auto === c.id ? (
              <Reanimated.View entering={ZoomIn.duration(200)} style={styles.autoBadge}>
                <SymbolView name="checkmark" size={13} weight="bold" tintColor={C.onTint} />
                <Text style={styles.autoText}>{t("pick.category.picked")}</Text>
              </Reanimated.View>
            ) : selected === c.id ? <Check /> : null}
          </Tap>
        );
      }}
      ListEmptyComponent={ql ? <Text style={styles.empty}>{t("pick.nothingMatches", { query: q.trim() })}</Text> : null}
      ListFooterComponent={<Tap onPress={() => router.replace({ pathname: "/category/edit", params: { id: "new", pickKey: key, name: q.trim(), kind: kind === "income" ? "income" : "expense" } })} style={styles.row} accessibilityRole="button" accessibilityLabel={q.trim() ? t("pick.category.newNamed", { name: q.trim() }) : t("pick.category.new")}><SymbolView name="plus.circle" size={20} tintColor={C.tint} /><Text style={[styles.name, { color: C.tint }]}>{q.trim() ? t("pick.category.newNamed", { name: q.trim() }) : t("pick.category.newEllipsis")}</Text></Tap>}
    />
  );
}

function Check() { return <SymbolView name="checkmark" size={16} tintColor={C.tint} />; }

const styles = themed(() => StyleSheet.create({
  search: { marginHorizontal: S.lg, marginTop: S.lg, marginBottom: S.xs },
  input: {},
  row: { flexDirection: "row", alignItems: "center", gap: S.md, paddingHorizontal: S.xl, minHeight: 52, paddingVertical: 6 },
  indent: { paddingLeft: S.xl + S.lg },
  autoRow: { backgroundColor: C.fill },
  autoBadge: { flexDirection: "row", alignItems: "center", gap: S.xs, backgroundColor: C.tintFill, borderRadius: R.pill, paddingHorizontal: S.sm, paddingVertical: S.xs },
  autoText: { ...Type.caption, fontFamily: Fonts.rounded, color: C.onTint },
  headerRow: { flexDirection: "row", alignItems: "center", gap: S.sm, paddingHorizontal: S.xl, paddingTop: S.lg, paddingBottom: S.xs },
  header: { ...Type.section, color: C.secondary, flexShrink: 1 },
  noIcon: { width: 32, height: 32, borderRadius: 9, backgroundColor: C.fill, alignItems: "center", justifyContent: "center" },
  name: { fontFamily: Fonts.rounded, fontSize: 17, color: C.label },
  folderRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 1 },
  folder: { fontSize: 12, color: C.secondary },
  empty: { color: C.tertiary, fontSize: 15, textAlign: "center", paddingTop: S.xl },
  back: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: S.xl, paddingTop: S.lg },
  backText: { fontFamily: Fonts.rounded, color: C.tint, fontSize: 17 },
  debtTitle: { fontFamily: Fonts.rounded, fontSize: 22, fontWeight: "700", color: C.label, paddingHorizontal: S.xl, paddingTop: S.md, paddingBottom: S.sm },
}));
