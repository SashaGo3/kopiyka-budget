import type { ReactNode } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Alert } from "@/kit/Dialog";
import { Stack, router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { archivedCategoryIds, getCategoryOrder, keepOrder, type CategoryOrder, categoryImportance, categoryTypes, folderIds, listRows, markableCategories, markableLeaves, missingPresets, unmarkedCount, categoryName, categoryNames, getCategoryNamesSeen, wantsTranslation } from "@kopiyka/core";
import { mutate, useQuery } from "@/store";
import { Card, CategoryIcon, Empty, Footnote, Row, ScreenNote, SectionHeader, Segmented, AppearList } from "@/components/ui";
import { setCategoryOrderSetting } from "@/lib/settings";
import { FloatingAction, useScrollHide } from "@/components/BottomBar";
import { C, S, themed } from "@/constants/theme";
import { catName, orderedCategories } from "@/lib/names";
import { getLanguage, LANGUAGES, t } from "@/i18n";

export default function CategoriesScreen() {
  const { visible, onScroll } = useScrollHide();
  const groups = useQuery((db) => {
    const every = orderedCategories(db, listRows(db, "categories", "deleted=0", [], "sort, name"));
    const retired = archivedCategoryIds(every);
    const all = every.filter((c) => !retired.has(c.id));
    const parents = all.filter((c) => !c.parent_id);
    const orphans = all.filter((c) => c.parent_id && !parents.some((p) => p.id === c.parent_id));
    return {
      list: parents.map((p) => ({ parent: p, children: all.filter((c) => c.parent_id === p.id) })),
      orphans,
      archived: every.filter((c) => retired.has(c.id)).map((c) => ({ c, byFolder: !c.archived })),
    };
  });
  const matters = useQuery((db) => {
    const asked = markableCategories(db);
    const level = categoryImportance(asked);
    const leaves = markableLeaves(asked);
    return { total: leaves.length, unmarked: unmarkedCount(asked), marked: leaves.filter((c) => level.get(c.id)).length };
  });
  const missing = useQuery((db) => missingPresets(db).length);
  const lang = getLanguage();
  const foreign = useQuery((db) => {
    const seen = getCategoryNamesSeen(db);
    return listRows(db, "categories", "deleted=0 AND archived=0").filter((c) => !seen.has(c.id) && wantsTranslation(c, lang) && !categoryNames(c.names)[lang]);
  }, [lang]);
  const untranslated = foreign.filter((c) => categoryName(c, lang) === c.name).length;
  const untyped = useQuery((db) => {
    const all = listRows(db, "categories", "deleted=0");
    const folders = folderIds(all), gone = archivedCategoryIds(all);
    return all.filter((c) => !folders.has(c.id) && !gone.has(c.id) && !categoryTypes(c).length && c.type !== "none" && c.type !== "[]").length;
  });
  const order = useQuery((db) => getCategoryOrder(db));
  const mattersDue = matters.marked && matters.unmarked ? matters.unmarked : 0;
  const toSort = mattersDue + untyped;
  const mattersRow = (divider: boolean) => (
    <Row key="matters" title={t("settingsLists.categories.matters")} icon="heart.text.square" style={divider ? styles.divider : undefined}
      subtitle={matters.marked === 0 ? t("settingsLists.categories.mattersNone")
        : matters.unmarked ? t("settingsLists.categories.mattersPartial", { marked: matters.marked, unmarked: matters.unmarked })
        : t("settingsLists.categories.mattersAll", { count: matters.marked })}
      subtitleColor={mattersDue ? C.orange : undefined}
      onPress={() => router.push("/category/importance")} />
  );
  const typesRow = (divider: boolean) => (
    <Row key="types" title={t("settingsLists.categories.types")} icon="storefront" style={divider ? styles.divider : undefined}
      subtitle={untyped ? t("settingsLists.categories.typesMissing", { count: untyped }) : t("settingsLists.categories.typesAll")}
      subtitleColor={untyped ? C.orange : undefined}
      onPress={() => router.push("/category/types")} />
  );
  const tools: ((divider: boolean) => ReactNode)[] = [
    ...(matters.total && !mattersDue ? [mattersRow] : []),
    ...(matters.total && !untyped ? [typesRow] : []),
    ...(missing ? [(divider: boolean) => <Row key="presets" title={t("settingsLists.categories.presets.title")} icon="plus.square.on.square" style={divider ? styles.divider : undefined}
      subtitle={t("settingsLists.categories.presets.count", { count: missing })} onPress={() => router.push("/category/presets")} />] : []),
    ...(foreign.length ? [(divider: boolean) => <Row key="names" icon="character.bubble" iconColor="#5E5CE6" style={divider ? styles.divider : undefined}
      title={t("category.names.row", { language: LANGUAGES.find((l) => l.code === lang)?.name ?? lang })}
      subtitle={untranslated ? t("category.names.rowCount", { count: untranslated }) : t("category.names.rowNew", { count: foreign.length })} onPress={() => router.push("/category/names")} />] : []),
  ];
  const changeOrder = (v: CategoryOrder) => {
    if (v === order) return;
    if (order !== "usage" || v !== "custom") { setCategoryOrderSetting(v); return; }
    Alert.alert(t("settingsLists.categories.order.keepTitle"), t("settingsLists.categories.order.keepBody"), [
      { text: t("settingsLists.categories.order.keepThis"), onPress: () => { mutate((d) => keepOrder(d, orderedCategories(d, listRows(d, "categories", "deleted=0", [], "sort, name")))); setCategoryOrderSetting("custom"); } },
      { text: t("settingsLists.categories.order.keepOld"), onPress: () => setCategoryOrderSetting("custom") },
      { text: t("common.cancel"), style: "cancel" },
    ]);
  };
  const add = () => Alert.alert(t("settingsLists.categories.add"), undefined, [
    { text: t("settingsLists.categories.newCategory"), onPress: () => router.push({ pathname: "/category/edit", params: { id: "new" } }) },
    { text: t("settingsLists.categories.newFolder"), onPress: () => router.push({ pathname: "/category/edit", params: { id: "new", folder: "1" } }) },
    { text: t("common.cancel"), style: "cancel" },
  ]);
  return (
    <>
      <Stack.Screen options={{ title: t("settingsLists.categories.title") }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 180 }} onScroll={onScroll} scrollEventThrottle={16}>
        <AppearList>
        <ScreenNote more={t("settingsLists.categories.introMore")}>{t("settingsLists.categories.introShort")}</ScreenNote>
        {toSort ? <SectionHeader>{t("settingsLists.categories.toSort", { count: toSort })}</SectionHeader> : null}
        {toSort ? (
          <Card raised>
            {mattersDue ? mattersRow(false) : null}
            {untyped ? typesRow(!!mattersDue) : null}
          </Card>
        ) : null}
        {tools.length ? <SectionHeader>{t("settingsLists.categories.setUp")}</SectionHeader> : null}
        {tools.length ? <Card raised>{tools.map((row, i) => row(i > 0))}</Card> : null}
        {groups.list.reduce((n, g) => n + 1 + g.children.length, 0) > 1 ? (
          <>
            <SectionHeader>{t("settingsLists.categories.order.title")}</SectionHeader>
            <View style={styles.order}>
              <Segmented<CategoryOrder> value={order} onChange={changeOrder} options={[
                { value: "usage", label: t("settingsLists.categories.order.usage") },
                { value: "custom", label: t("settingsLists.categories.order.custom") },
              ]} />
            </View>
            <Card raised>
              <Row icon="line.3.horizontal" iconColor="#8E8E93" title={t("settingsLists.categories.order.reorder")} onPress={() => router.push("/category/reorder")}
                subtitle={order === "usage" ? t("settingsLists.categories.order.reorderFromUsage") : undefined} />
            </Card>
            {order === "usage" ? <Footnote>{t("settingsLists.categories.order.usageNote")}</Footnote> : null}
          </>
        ) : null}
        {groups.list.length === 0 ? <Empty title={t("settingsLists.categories.emptyTitle")} hint={t("settingsLists.categories.emptyHint")} /> : null}
        {groups.list.length || groups.orphans.length ? <SectionHeader>{t("settingsLists.categories.yours")}</SectionHeader> : null}
        <View style={styles.folders}>
        {groups.list.map(({ parent, children }) => (
          <Card raised key={parent.id}>
            <Row title={catName(parent)} subtitle={parent.kind === "income" ? t("settingsLists.categories.folderIncome", { count: children.length }) : t("settingsLists.categories.folder", { count: children.length })}
              onPress={() => router.push({ pathname: "/category/edit", params: { id: parent.id } })}
              right={<View style={styles.right}><CategoryIcon name={catName(parent)} icon={parent.icon} color={parent.color} size={30} /><SymbolView name="chevron.right" size={13} tintColor={C.tertiary} /></View>} />
            {children.map((c) => <Row appear key={c.id} title={catName(c)} onPress={() => router.push({ pathname: "/category/edit", params: { id: c.id } })} style={[styles.divider, styles.child]}
              right={<View style={styles.right}><CategoryIcon name={catName(c)} icon={c.icon} color={c.color} size={26} /><SymbolView name="chevron.right" size={13} tintColor={C.tertiary} /></View>} />)}
            <Row icon="plus" iconColor="#8E8E93" title={t("settingsLists.categories.addHere")} onPress={() => router.push({ pathname: "/category/edit", params: { id: "new", parent: parent.id } })} style={[styles.divider, styles.child]} />
          </Card>
        ))}
        {groups.orphans.length ? (
          <Card raised>
            {groups.orphans.map((c, i) => <Row appear key={c.id} title={catName(c)} subtitle={t("settingsLists.categories.noFolder")} onPress={() => router.push({ pathname: "/category/edit", params: { id: c.id } })} style={i > 0 ? styles.divider : undefined} />)}
          </Card>
        ) : null}
        </View>
        {groups.archived.length ? <SectionHeader>{t("settingsLists.categories.archived")}</SectionHeader> : null}
        {groups.archived.length ? (
          <Card raised>
            {groups.archived.map(({ c, byFolder }, i) => (
              <Row appear key={c.id} title={catName(c)} subtitle={byFolder ? t("settingsLists.categories.inArchivedFolder") : t("settingsLists.categories.archived")} onPress={() => router.push({ pathname: "/category/edit", params: { id: c.id } })} style={[i > 0 ? styles.divider : undefined, { opacity: 0.6 }]}
                right={<View style={styles.right}><CategoryIcon name={catName(c)} icon={c.icon} color={c.color} size={26} /><SymbolView name="chevron.right" size={13} tintColor={C.tertiary} /></View>} />
            ))}
          </Card>
        ) : null}
        {groups.archived.length ? <Footnote>{t("settingsLists.categories.archivedNote")}</Footnote> : null}
      </AppearList>
      </ScrollView>
      <FloatingAction visible={visible} icon="plus" label={t("settingsLists.categories.add")} onPress={add} a11y={t("settingsLists.categories.add")} />
    </>
  );
}

const styles = themed(() => StyleSheet.create({
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  child: { paddingLeft: S.xxl },
  right: { flexDirection: "row", alignItems: "center", gap: S.sm },
  order: { paddingHorizontal: S.lg, paddingBottom: S.md },
  folders: { gap: S.xl },
}));
