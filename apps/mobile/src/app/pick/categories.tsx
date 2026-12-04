import { useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { archivedCategoryIds, listRows, type Category } from "@kopiyka/core";
import { useQuery } from "@/store";
import { resolvePick } from "@/store/pick";
import { CategoryIcon, PickCheck, PickerHeader, PickerList, Tap, ButtonText } from "@/components/ui";
import { C, R, S, themed, Fonts } from "@/constants/theme";
import { catName, orderedCategories } from "@/lib/names";
import { t } from "@/i18n";

type Item = { kind: "none" } | { kind: "folder"; c: Category; kids: Category[] } | { kind: "child"; c: Category; parent: Category };

export default function PickCategories() {
  const { key, selected, title } = useLocalSearchParams<{ key: string; selected?: string; title?: string }>();
  const groups = useQuery((db) => {
    const keep = new Set((selected ?? "").split(",").filter(Boolean));
    const retired = archivedCategoryIds(listRows(db, "categories", "deleted=0"));
    const all = orderedCategories(db, listRows(db, "categories", "deleted=0", [], "sort, name")).filter((c) => keep.has(c.id) || !retired.has(c.id));
    return all.filter((c) => !c.parent_id).map((p) => ({ p, kids: all.filter((c) => c.parent_id === p.id) }));
  });
  const [chosen, setChosen] = useState<Set<string>>(() => {
    const ids = selected ? selected.split(",").filter(Boolean) : [];
    const out = new Set<string>();
    for (const id of ids) {
      if (id === "none") { out.add("none"); continue; }
      const folder = groups.find((g) => g.p.id === id);
      if (folder && folder.kids.length) for (const k of folder.kids) out.add(k.id);
      else out.add(id);
    }
    return out;
  });
  const items = useMemo<Item[]>(() => {
    const out: Item[] = [{ kind: "none" }];
    for (const { p, kids } of groups) { out.push({ kind: "folder", c: p, kids }); for (const c of kids) out.push({ kind: "child", c, parent: p }); }
    return out;
  }, [groups]);
  const toggle = (id: string) => setChosen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleFolder = (kids: Category[]) => setChosen((s) => {
    const n = new Set(s);
    const full = kids.every((k) => n.has(k.id));
    for (const k of kids) { if (full) n.delete(k.id); else n.add(k.id); }
    return n;
  });
  const catCount = [...chosen].filter((id) => id !== "none").length;
  const done = () => {
    const out: string[] = [];
    for (const { p, kids } of groups) {
      if (!kids.length) { if (chosen.has(p.id)) out.push(p.id); continue; }
      const picked = kids.filter((k) => chosen.has(k.id));
      if (picked.length === kids.length) out.push(p.id);
      else out.push(...picked.map((k) => k.id));
    }
    if (chosen.has("none")) out.push("none");
    resolvePick(key, out);
    router.back();
  };
  return (
    <PickerList data={items} keyExtractor={(i) => (i.kind === "none" ? "none" : i.c.id)}
      header={<PickerHeader title={title ?? t("pick.categories.title")} clear={{ label: t("pick.any"), a11y: t("pick.categories.anyA11y"), onPress: () => setChosen(new Set()), active: !chosen.size }} done={{ onPress: done, count: catCount }} />}
      renderItem={({ item }) => {
        if (item.kind === "none") return (
          <Tap onPress={() => toggle("none")} style={styles.row} accessibilityRole="button" accessibilityLabel={t("pick.categories.uncategorized")} accessibilityState={{ selected: chosen.has("none") }}>
            <View style={styles.noIcon}><SymbolView name="minus" size={14} tintColor={C.tertiary} /></View>
            <Text style={[styles.name, { color: C.secondary }]}>{t("pick.categories.uncategorized")}</Text><PickCheck state={chosen.has("none")} />
          </Tap>
        );
        if (item.kind === "folder") {
          const full = item.kids.length ? item.kids.every((k) => chosen.has(k.id)) : chosen.has(item.c.id);
          const half = item.kids.length ? !full && item.kids.some((k) => chosen.has(k.id)) : false;
          return (
            <Tap onPress={() => (item.kids.length ? toggleFolder(item.kids) : toggle(item.c.id))} style={[styles.row, styles.folder]} accessibilityRole="button" accessibilityLabel={t("pick.categories.folderA11y", { name: catName(item.c) })} accessibilityState={{ selected: full }}>
              <CategoryIcon name={catName(item.c)} icon={item.c.icon} color={item.c.color} size={28} />
              <ButtonText style={[styles.name, { fontFamily: Fonts.rounded, fontWeight: "600" }]}>{catName(item.c)} <Text style={styles.all}>{t("pick.categories.wholeFolder")}</Text></ButtonText>
              <PickCheck state={full || (half && "half")} />
            </Tap>
          );
        }
        const on = chosen.has(item.c.id);
        return (
          <Tap onPress={() => toggle(item.c.id)} style={[styles.row, styles.child]} accessibilityRole="button" accessibilityLabel={catName(item.c)} accessibilityState={{ selected: on }}>
            <CategoryIcon name={catName(item.c)} icon={item.c.icon} color={item.c.color} size={26} />
            <Text style={styles.name}>{catName(item.c)}</Text>
            <PickCheck state={on} />
          </Tap>
        );
      }} />
  );
}

const styles = themed(() => StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: S.md, paddingHorizontal: S.xl, minHeight: 48 },
  folder: { marginTop: S.sm },
  child: { paddingLeft: S.xl + 12 },
  noIcon: { width: 28, height: 28, borderRadius: R.sm, backgroundColor: C.fill, alignItems: "center", justifyContent: "center" },
  name: { fontFamily: Fonts.rounded, flex: 1, fontSize: 17, color: C.label },
  all: { fontSize: 13, color: C.secondary, fontWeight: "400" },
}));
