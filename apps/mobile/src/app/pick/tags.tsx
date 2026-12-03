import { useMemo, useState } from "react";
import { Field } from "@/kit/Field";
import { StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { createTag, getRow, jsonIds, listRows, tripTagIds } from "@kopiyka/core";
import { mutate, useQuery } from "@/store";
import { resolvePick } from "@/store/pick";
import { PickerHeader, PickerList, TagPill, Tap } from "@/components/ui";
import { C, R, S, themed, Type } from "@/constants/theme";
import { t } from "@/i18n";

export default function PickTags() {
  const { key, selected, category } = useLocalSearchParams<{ key: string; selected?: string; category?: string }>();
  const [chosen, setChosen] = useState<string[]>(() => (selected ? selected.split(",").filter(Boolean) : []));
  const [q, setQ] = useState("");
  const [created, setCreated] = useState<string[]>([]);
  const tags = useQuery((db) => {
    const keep = new Set(selected ? selected.split(",").filter(Boolean) : []);
    const rows = listRows(db, "tags", "deleted=0", [], "name").filter((tg) => !tg.archived || keep.has(tg.id));
    const since = new Date(Date.now() - 180 * 86_400_000).toISOString().slice(0, 10);
    const recent = db.all<{ tag_ids: string }>(`SELECT tag_ids FROM transactions WHERE deleted=0 AND date>=? AND tag_ids<>'[]'`, [since]);
    const usage = new Map<string, number>();
    for (const r of recent) for (const id of jsonIds(r.tag_ids)) usage.set(id, (usage.get(id) ?? 0) + 1);
    const cat = category ? getRow(db, "categories", category) : undefined;
    const scope = new Set([category ?? "", cat?.parent_id ?? ""]);
    const withCat = new Map<string, number>();
    if (category) for (const r of db.all<{ tag_ids: string }>(`SELECT t.tag_ids FROM transactions t LEFT JOIN categories c ON c.id=t.category_id WHERE t.deleted=0 AND t.tag_ids<>'[]' AND (t.category_id=? OR c.parent_id=? OR t.category_id=?)`, [category, category, cat?.parent_id ?? ""])) {
      for (const id of jsonIds(r.tag_ids)) withCat.set(id, (withCat.get(id) ?? 0) + 1);
    }
    const rank = (tg: { id: string; category_ids: string }) => { const ids = jsonIds(tg.category_ids); return ids.length && !ids.some((id) => scope.has(id)) ? 2 : ids.length || withCat.has(tg.id) ? 0 : 1; };
    const initial = new Set(selected ? selected.split(",").filter(Boolean) : []);
    const trips = new Set(tripTagIds(db));
    return rows.map((tg) => ({ ...tg, rank: rank(tg), together: withCat.get(tg.id) ?? 0, travel: trips.has(tg.id) && !initial.has(tg.id) }))
      .sort((a, b) => Number(initial.has(b.id)) - Number(initial.has(a.id)) || Number(a.travel) - Number(b.travel) || a.rank - b.rank || b.together - a.together || (usage.get(b.id) ?? 0) - (usage.get(a.id) ?? 0) || a.name.localeCompare(b.name));
  }, [category, selected]);
  const ordered = useMemo(() => {
    if (!created.length) return tags;
    const at = (id: string) => { const i = created.indexOf(id); return i < 0 ? created.length : created.length - 1 - i; };
    return [...tags].sort((a, b) => at(a.id) - at(b.id));
  }, [tags, created]);
  const filtered = q ? ordered.filter((tg) => tg.name.toLowerCase().includes(q.toLowerCase())) : ordered.filter((tg) => tg.rank < 2 || chosen.includes(tg.id));
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const canCreate = !!q.trim() && !tags.some((tg) => tg.name.toLowerCase() === q.trim().toLowerCase());
  const make = () => mutate((db) => createTag(db, { name: q.trim(), ...(category ? { category_ids: JSON.stringify([category]) } : null) }));
  const create = () => {
    if (!q.trim()) return;
    const tag = make();
    setChosen((c) => [...c, tag.id]); setCreated((c) => [...c, tag.id]); setQ("");
  };
  const done = () => { resolvePick(key, canCreate ? [...chosen, make().id] : chosen); router.back(); };
  return (
    <PickerList data={filtered} keyExtractor={(tg) => tg.id} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets
      header={
        <PickerHeader title={t("pick.tags.title")} done={{ onPress: done, count: chosen.length + (canCreate ? 1 : 0) }}>
          <Field icon="magnifyingglass" wrapStyle={styles.search} autoFocus value={q} onChangeText={setQ} placeholder={t("pick.tags.search")} style={styles.input} autoCorrect={false} onSubmitEditing={canCreate ? create : done} returnKeyType={canCreate ? "default" : "done"} accessibilityLabel={t("pick.tags.searchA11y")} />
          {canCreate ? <Tap onPress={create} style={styles.row} accessibilityRole="button" accessibilityLabel={t("pick.tags.create", { name: q.trim() })}><SymbolView name="plus.circle" size={20} tintColor={C.tint} /><Text style={[styles.name, { color: C.tint }]}>{t("pick.tags.create", { name: q.trim() })}</Text></Tap> : null}
        </PickerHeader>
      }
      renderItem={({ item: tg, index }) => (
        <>
          {category && !tg.travel && index === 0 && tg.rank === 0 ? <Text style={styles.section}>{t("pick.tags.usedWith")}</Text> : null}
          {category && !tg.travel && tg.rank === 1 && (index === 0 || filtered[index - 1]!.rank === 0) ? <Text style={styles.section}>{t("pick.tags.other")}</Text> : null}
          {category && !tg.travel && tg.rank === 2 && (index === 0 || filtered[index - 1]!.rank < 2) ? <Text style={styles.section}>{t("pick.tags.elsewhere")}</Text> : null}
          {tg.travel && (index === 0 || !filtered[index - 1]!.travel) ? <Text style={styles.section}>{t("pick.tags.travel")}</Text> : null}
          <Tap onPress={() => toggle(tg.id)} style={styles.row} accessibilityRole="button" accessibilityLabel={tg.name} accessibilityState={{ selected: chosen.includes(tg.id) }}>
            <TagPill name={tg.name} color={tg.color} />
            <Text style={styles.count}>{tg.together ? `${tg.together}×` : ""}</Text>
            <View style={{ flex: 1 }} />
            <SymbolView name={chosen.includes(tg.id) ? "checkmark.circle.fill" : "circle"} size={22} tintColor={chosen.includes(tg.id) ? C.tint : C.tertiary} />
          </Tap>
        </>
      )}
      ListEmptyComponent={<Text style={styles.empty}>{t("pick.tags.empty")}</Text>}
    />
  );
}

const styles = themed(() => StyleSheet.create({
  count: { fontSize: 12, color: C.tertiary },
  search: { flexDirection: "row", alignItems: "center", gap: S.sm, marginHorizontal: S.lg, marginTop: S.sm, marginBottom: S.xs, paddingHorizontal: S.md, minHeight: 44, borderRadius: R.md, backgroundColor: C.fill },
  input: { flex: 1, fontSize: 17, color: C.label, minHeight: 44 },
  section: { ...Type.section, color: C.secondary, paddingHorizontal: S.xl, paddingTop: S.md, paddingBottom: S.xs },
  row: { flexDirection: "row", alignItems: "center", gap: S.md, paddingHorizontal: S.xl, minHeight: 48 },
  name: { flex: 1, fontSize: 17, color: C.label },
  empty: { color: C.tertiary, textAlign: "center", padding: S.xl },
}));
