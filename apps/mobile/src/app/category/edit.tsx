import { useCallback, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Alert } from "@/kit/Dialog";
import { router, useLocalSearchParams } from "expo-router";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { COLORS, autoIcon, categoryNames, nameLooksIn, namesToStore, wantsTranslation, categoryTypeName, categoryTypes, convertCategoryToTag, getLocationAllow, getLocationIgnore, isPlaceless, setLocationSuggest, suggestCategoryTypes, typeIsStated, typesToStore, createCategory, getRow, listRows, remove, save, type Category } from "@kopiyka/core";
import { db } from "@/db";
import { mutate, useQuery } from "@/store";
import { newPickKey, resolvePick, usePickResult } from "@/store/pick";
import { BusyOverlay, Card, CategoryIcon, DeleteRow, ModalHeader, Row, SectionHeader, Segmented, TILE_ALPHA, Tap, ToggleRow, runBusy, ButtonText } from "@/components/ui";
import { dismissTo } from "@/lib/nav";
import { C, R, S, Type, themed, Fonts } from "@/constants/theme";
import { Field } from "@/kit/Field";
import Reanimated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useDirty, useDiscardGuard } from "@/lib/discard";
import { catDescription, catName, catNameById } from "@/lib/names";
import { getLocationEnabled } from "@/lib/settings";
import { getLanguage, LANGUAGES, t } from "@/i18n";
import { colorLabel } from "@/app/pick/color";

/**
 * Category editor: name at the top, icon auto-suggested from the name. Icon, colour and
 * (for a category) folder are compact rows that open a picker sheet rather than inline
 * grids. A folder is a top-level category; a category lives inside a folder. Renaming
 * either updates every transaction, budget and rule that points at it.
 */
export default function CategoryEdit() {
  const { id, pickKey, parent, name: presetName, folder, kind: presetKind } = useLocalSearchParams<{ id: string; pickKey?: string; parent?: string; name?: string; folder?: string; kind?: string }>();
  const existing = id === "new" ? null : getRow(db, "categories", id) ?? null;
  const parents = useQuery((d) => listRows(d, "categories", "deleted=0 AND parent_id IS NULL", [], "sort, name"));
  // A ready-made category is shown in the app's language (DATA.md rule 16). Saved untouched, the stored
  // name goes back as it was, so the row stays a preset and keeps following the language.
  const shownName = existing ? catName(existing) : null;
  const shownDescription = existing ? catDescription(existing) ?? "" : null;
  const [name, setName] = useState(shownName ?? presetName ?? "");
  // A category named in another language than the app's ("Cats" on a Ukrainian phone — the app's
  // language was changed after it was named) can have a name of its own in this one (`categories.names`,
  // v27). Then the field above is that name, and the name it was given stays below as the original.
  // Nothing about translation is shown for a category named in the language the app is in.
  const here = getLanguage();
  const stored = useMemo(() => categoryNames(existing?.names), [existing?.names]);
  const translatable = !!existing && (!!stored[here] || wantsTranslation(existing, here));
  const [original, setOriginal] = useState(existing?.name ?? "");
  // Folder or category is its own answer, not read off `parentId`: a new category starts in no folder
  // until one is picked — never silently in the first one — and is not a folder for that.
  // An EXISTING top-level row reads as a folder, which is how the Categories list shows it too.
  const [shape, setShape] = useState<"category" | "folder">(existing ? (existing.parent_id === null ? "folder" : "category") : folder === "1" ? "folder" : "category");
  const [parentId, setParentId] = useState<string | null>(existing ? existing.parent_id : folder === "1" ? null : parent || null);
  const [kind, setKind] = useState<"expense" | "income">(existing?.kind ?? (presetKind === "income" ? "income" : "expense"));
  const [icon, setIcon] = useState<string | null>(existing?.icon ?? null);
  const [color, setColor] = useState<string | null>(existing?.color ?? null);
  const [description, setDescription] = useState(shownDescription ?? "");
  // What kind of thing this is (DATA.md rule 21), so a well-known shop can be filed here whatever it
  // is called. `type` is only what this row states; a ready-made one answers with its preset, and a
  // category of your own is offered what its name suggests — kept when you save.
  const [types, setTypes] = useState<string[] | null>(() => (existing && typeIsStated(existing) ? categoryTypes(existing) : null));
  // Whether this category's payments may suggest a category where you stand. Untouched (null) it
  // follows the default: out when every type is placeless (parking, taxi), or as Settings has it.
  const [placeOn, setPlaceOn] = useState<boolean | null>(null);
  // How much it matters (DATA.md rule 15), answered here so a new category is set up in one go rather
  // than waiting for the What matters flow. The same two questions, never Medium as a third: tick
  // "could stop" or "could not live without", or neither — in between. Null is untouched: a new
  // category saved without an answer stays unmarked, and the flow asks about it later.
  const [level, setLevel] = useState<0 | 1 | 2 | 3 | null>(null);
  const isFolder = shape === "folder";
  const children = useQuery((d) => (existing ? listRows(d, "categories", "deleted=0 AND parent_id=?", [existing.id], "sort, name") : []), [existing?.id]);
  const hasChildren = children.length;
  /** Folder colour → every category inside it, applied on Save so Cancel still undoes everything. */
  const [recolour, setRecolour] = useState(false);
  // Closing with changes asks first (lib/discard.ts); saving, deleting and converting leave through `leave`.
  const exit = useDiscardGuard(useDirty([name, original, shape, parentId, types, placeOn, level, kind, icon, color, description, recolour]));
  const leave = useCallback(() => exit(() => router.back()), [exit]);
  const uses = useQuery((d) => (existing ? d.get<{ n: number }>(`SELECT COUNT(*) AS n FROM transactions t LEFT JOIN categories c ON c.id=t.category_id WHERE t.deleted=0 AND (t.category_id=? OR c.parent_id=?)`, [existing.id, existing.id])?.n ?? 0 : 0), [existing?.id]);
  const keys = useMemo(() => ({ icon: newPickKey("cicon"), color: newPickKey("ccolor"), folder: newPickKey("cfolder"), where: newPickKey("cwhere"), moveTo: newPickKey("cmoveto"), type: newPickKey("ctype") }), []);
  usePickResult<string | null>(keys.icon, useCallback((v) => setIcon(v), []));
  usePickResult<string | null>(keys.color, useCallback((v) => setColor(v), []));
  usePickResult<string>(keys.folder, useCallback((v) => setParentId(v || null), []));
  usePickResult<string[]>(keys.type, useCallback((v) => setTypes(v), []));
  // Jump to this category's transactions: Search, filtered to it — every month and every account,
  // over the tab rather than in it, so the Transactions tab keeps its own month and filters, and
  // everything there (sorting, the filter sheet, multi-select) works on this list too. One
  // navigation rather than a dismissal and a timer — see `lib/nav.ts` for what the timer cost.
  const showTransactions = () => {
    if (!existing) return;
    dismissTo({ pathname: "/search", params: { category: existing.id, name: catName(existing), nonce: String(Date.now()) } });
  };
  const parentFolder = parentId && !isFolder ? parents.find((p) => p.id === parentId) ?? null : null;

  // ---- Turn this category into a tag -------------------------------------------------------------
  // The mirror of the tag editor's "Turn into a category", for a category that turned out to be a
  // property of a purchase rather than a kind of it: "Lidl" belongs on a Food expense, not beside it.
  // Where its transactions end up is asked rather than assumed — the folder it is in is the usual
  // answer, but a shop moved out of "Groceries" may belong anywhere.
  const [converting, setConverting] = useState(false);
  const convert = (moveTo: string | null) => {
    if (!existing) return;
    const home = moveTo ? catNameById(moveTo, t("category.convert.another")) ?? t("category.convert.another") : null;
    // The tag takes the name the category is shown under, so a translated ready-made one stays readable.
    Alert.alert(t("category.convert.title", { name: catName(existing) }),
      home ? t("category.convert.bodyMove", { count: uses, tag: catName(existing), home }) : t("category.convert.bodyNone", { count: uses, tag: catName(existing) }), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("category.convert.confirm"), style: "destructive", onPress: () => runBusy(
        () => setConverting(true),
        () => mutate((d) => convertCategoryToTag(d, existing.id, { moveTo, name: catName(existing) })),
        () => { setConverting(false); leave(); },
      ) },
    ]);
  };
  usePickResult<string>(keys.moveTo, useCallback((id: string) => convert(id || null), [existing?.id, uses])); // eslint-disable-line react-hooks/exhaustive-deps
  usePickResult<string>(keys.where, useCallback((v: string) => {
    if (v === "none") { convert(null); return; }
    if (v !== "pick") { convert(v); return; }
    // The first sheet is still dismissing; push the picker once it is gone (same as pickDay in Settings).
    setTimeout(() => router.push({ pathname: "/pick/category", params: { key: keys.moveTo, kind: existing?.kind ?? "expense", selected: "" } }), 450);
  }, [existing?.id, existing?.kind, keys.moveTo, uses])); // eslint-disable-line react-hooks/exhaustive-deps
  const askWhere = () => {
    if (!existing) return;
    const options = [
      ...(parentFolder ? [{ value: parentFolder.id, label: catName(parentFolder), subtitle: t("category.convert.parentSubtitle") }] : []),
      { value: "pick", label: t("category.convert.pick"), subtitle: t("category.convert.pickSubtitle") },
      { value: "none", label: t("category.convert.none"), subtitle: t("category.convert.noneSubtitle") },
    ];
    router.push({ pathname: "/pick/option", params: { key: keys.where, title: t("category.convert.where", { count: uses }), options: JSON.stringify(options) } });
  };
  // A category with no colour of its own takes its folder's, so a folder that was given a colour
  // really does colour what is inside it. It is stored on Save, not resolved at display time:
  // every list, chart and widget already reads the category's own colour and none of them knows
  // about folders — and a category moved to another folder keeps the colour it was last saved with.
  const inherited = !isFolder ? parentFolder?.color ?? null : null;
  const auto = autoIcon(name);
  const shownIcon = icon ?? auto?.icon ?? "tag.fill";
  const shownColor = color ?? inherited ?? auto?.color ?? "#8E8E93";
  const colorName = COLORS.find((c) => c.hex === shownColor)?.name;
  // Untouched fields write back what was stored, so a preset stays one (DATA.md rule 16).
  // Translatable, the field above is this language's name and `original` is the stored one; the same
  // as the original (or empty) means "no name of its own here".
  const nameToSave = () => (translatable ? original.trim() || existing!.name : existing && name.trim() === shownName?.trim() ? existing.name : name.trim());
  const namesToSave = (base: string) => namesToStore(translatable ? { ...stored, [here]: name.trim() } : stored, { name: base, preset: existing?.preset });
  const languageName = (code: string) => LANGUAGES.find((l) => l.code === code)?.name ?? code;
  const originalLang = LANGUAGES.find((l) => l.code !== here && nameLooksIn(original, l.code))?.code ?? null;
  const descriptionToSave = () => (existing && description.trim() === shownDescription?.trim() ? existing.description : description.trim() || null);
  const valid = name.trim().length > 0 && (!translatable || original.trim().length > 0);
  const parentToSave = isFolder ? null : parentId;
  const presetTypes = categoryTypes({ preset: existing?.preset ?? null });
  const suggested = types === null && !presetTypes.length ? suggestCategoryTypes(name, kind, parentFolder ? catName(parentFolder) : null) : [];
  const shownTypes = types ?? (presetTypes.length ? presetTypes : suggested);
  // A folder has no type; a ready-made category left alone keeps following its preset (NULL).
  // `types` is null until the picker hands something back: then an empty list is None, chosen.
  const typeToSave = isFolder ? null : typesToStore(shownTypes, existing?.preset, types !== null);
  const lang = getLanguage();
  const typesLine = shownTypes.map((x) => categoryTypeName(x, lang)).join(", ");
  const locationOn = getLocationEnabled();
  const allowed = getLocationAllow(db), ignored = getLocationIgnore(db);
  const placeDefault = existing && allowed.includes(existing.id) ? true
    : (existing && ignored.includes(existing.id)) || (!!parentId && ignored.includes(parentId)) ? false
    : !isPlaceless({ type: JSON.stringify(shownTypes) });
  const placeShown = placeOn ?? placeDefault;
  // A folder that is marked answers for what is in it; then there is nothing to ask here.
  const folderLevel = parentFolder?.importance ?? 0;
  const asksLevel = !isFolder && kind === "expense" && !folderLevel;
  const levelShown = level ?? existing?.importance ?? 0;
  const tickLevel = (v: 1 | 3) => setLevel(levelShown === v ? 2 : v);
  const levelToSave = asksLevel && level !== null ? level : undefined;
  const commit = () => {
    if (!valid) return;
    const c = mutate((d) => {
      const row = existing
        ? save(d, "categories", { ...existing, name: nameToSave(), names: namesToSave(nameToSave()), parent_id: parentToSave, type: typeToSave, kind, icon: icon ?? auto?.icon ?? null, color: color ?? inherited ?? auto?.color ?? null, description: descriptionToSave(), ...(levelToSave !== undefined ? { importance: levelToSave } : null) } as Category)
        : createCategory(d, { name: name.trim(), names: namesToSave(name.trim()), parent_id: parentToSave, type: typeToSave, kind, icon: icon ?? auto?.icon ?? null, color: color ?? inherited ?? auto?.color ?? null, description: description.trim() || null, ...(levelToSave !== undefined ? { importance: levelToSave } : null) });
      // Same batch as the folder itself: one refresh, and a half-recoloured folder is impossible.
      if (recolour && isFolder) for (const child of children) save(d, "categories", { ...child, color: shownColor });
      if (!isFolder && placeOn !== null) setLocationSuggest(d, row.id, placeOn);
      return row;
    });
    if (pickKey) resolvePick(pickKey, c.id);
    leave();
  };
  /**
   * Retire this category instead of deleting it. Nothing filed under it changes — that history is
   * exactly why it should not be deleted — it simply stops being offered: not in the pickers, not
   * from a shop's history (`payeeHistory`), not from where you are standing (`suggestCategoryAt`).
   * A payment the automation would have filed here lands in the Pending queue instead, with no
   * category, which is the whole point: it asks rather than guessing at something retired.
   *
   * Archiving a folder retires what is inside it too, so that is spelled out before it happens.
   */
  const archived = existing?.archived === 1;
  const archive = () => {
    if (!existing) return;
    if (archived) { mutate((d) => save(d, "categories", { ...existing, archived: 0 } as Category)); leave(); return; }
    Alert.alert(isFolder ? t("category.archive.titleFolder") : t("category.archive.titleCategory"),
      [t("category.archive.keep", { count: uses }),
       hasChildren ? t("category.archive.inside", { count: hasChildren }) : "",
       t("category.archive.offered"),
      ].filter(Boolean).join(" "), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("category.archive.confirm"), onPress: () => { mutate((d) => save(d, "categories", { ...existing, archived: 1 } as Category)); leave(); } },
    ]);
  };
  const del = () => existing && Alert.alert(isFolder ? t("category.delete.titleFolder") : t("category.delete.titleCategory"), hasChildren ? t("category.delete.bodyChildren", { count: hasChildren }) : t("category.delete.body"), [
    { text: t("common.cancel"), style: "cancel" },
    { text: t("common.delete"), style: "destructive", onPress: () => { mutate((d) => remove(d, "categories", existing.id)); leave(); } },
  ]);
  const pickFolder = () => {
    const options = [
      { value: "", label: t("category.noFolder"), icon: "tray", color: "#8E8E93" },
      ...parents.filter((p) => p.id !== existing?.id).map((p) => ({ value: p.id, label: catName(p), icon: p.icon, color: p.color, subtitle: p.kind === "income" ? t("category.income") : undefined })),
    ];
    router.push({ pathname: "/pick/option", params: { key: keys.folder, title: t("category.whichFolder"), selected: parentId ?? "", options: JSON.stringify(options) } });
  };
  const folderName = parentFolder ? catName(parentFolder) : null;
  const pickIcon = () => router.push({ pathname: "/pick/icon", params: { key: keys.icon, selected: icon ?? "", color: shownColor } });
  const pickType = () => router.push({ pathname: "/pick/types", params: { key: keys.type, title: t("category.type.title"), selected: shownTypes.join(","), kind, exclude: existing?.id ?? "" } });
  return (
    <View style={{ flex: 1, backgroundColor: C.bgGrouped }}>
      <ModalHeader title={existing ? (isFolder ? t("category.title.editFolder") : t("category.title.editCategory")) : isFolder ? t("category.title.newFolder") : t("category.title.newCategory")} left={{ label: t("common.cancel"), onPress: () => router.back() }} right={{ label: t("common.save"), onPress: commit, disabled: !valid }} />
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets contentContainerStyle={{ paddingBottom: 60 }}>
        <View style={styles.nameRow}>
          {/* The icon is a way in to choosing one, as the Icon row below is. */}
          <Tap onPress={pickIcon} style={[styles.preview, { backgroundColor: shownColor + TILE_ALPHA }]} accessibilityRole="button" accessibilityLabel={t("category.icon")}><SymbolView name={shownIcon as SFSymbol} size={26} tintColor={shownColor} /></Tap>
          <Field value={name} onChangeText={setName} placeholder={isFolder ? t("category.folderName") : t("category.categoryName")} wrapStyle={styles.field} autoFocus={!existing}
            multiline submitBehavior="blurAndSubmit" returnKeyType="done" onSubmitEditing={commit} accessibilityLabel={isFolder ? t("category.folderName") : t("category.categoryName")} />
        </View>
        <View style={{ paddingHorizontal: S.md, gap: S.sm }}>
          <Segmented<"category" | "folder"> value={isFolder ? "folder" : "category"} onChange={setShape}
            options={[{ value: "category", label: t("category.shape.category") }, { value: "folder", label: t("category.shape.folder") }]} />
          <Segmented value={kind} onChange={setKind} options={[{ value: "expense", label: t("category.expense") }, { value: "income", label: t("category.income") }]} />
        </View>
        {isFolder && hasChildren ? <Text style={styles.hint}>{t("category.contains", { count: hasChildren })}</Text> : null}
        {/* Grouped by the question each part answers (2026-12-03): what it is called and where it
            lives, how it looks, how a payment is recognised as belonging here, how much it matters,
            and — for one that exists — what can be done with it. */}
        {translatable ? (
          <>
            <SectionHeader right={name.trim() !== original.trim() ? <Tap onPress={() => setName(original)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t("category.translations.useOriginal")}><ButtonText style={styles.useOriginal}>{t("category.translations.useOriginal")}</ButtonText></Tap> : undefined}>
              {originalLang ? t("category.translations.originalIn", { language: languageName(originalLang) }) : t("category.translations.original")}
            </SectionHeader>
            <Field value={original} onChangeText={setOriginal} wrapStyle={styles.original} returnKeyType="done"
              accessibilityLabel={t("category.translations.original")} />
            <Text style={styles.hint}>{t("category.translations.hint", { language: languageName(here) })}</Text>
          </>
        ) : null}
        {/* The folder right under the name: where it lives is part of what it is. */}
        {!isFolder ? (
          <Reanimated.View entering={SHOW} exiting={HIDE} style={styles.gap}>
            <Card>
              <Row icon="folder.fill" iconColor="#8E8E93" title={t("category.folder")} subtitle={folderName ?? t("category.noFolder")} onPress={pickFolder}
                right={parentFolder ? <View style={styles.right}><CategoryIcon name={catName(parentFolder)} icon={parentFolder.icon} color={parentFolder.color} size={30} /><SymbolView name="chevron.right" size={13} tintColor={C.tertiary} /></View> : undefined} />
            </Card>
          </Reanimated.View>
        ) : null}
        <SectionHeader>{t("category.appearance")}</SectionHeader>
        <Card>
          <Row icon="app.fill" iconColor="#8E8E93" title={t("category.icon")} subtitle={icon ? icon : t("category.automatic")} onPress={pickIcon}
            right={<View style={styles.right}><View style={[styles.rowIcon, { backgroundColor: shownColor + TILE_ALPHA }]}><SymbolView name={shownIcon as SFSymbol} size={16} tintColor={shownColor} /></View><SymbolView name="chevron.right" size={13} tintColor={C.tertiary} /></View>} />
          <Row icon="paintpalette.fill" iconColor="#8E8E93" title={t("category.colour")} subtitle={color ? (colorName ? colorLabel(colorName) : color) : t("category.automatic")} onPress={() => router.push({ pathname: "/pick/color", params: { key: keys.color, selected: color ?? "" } })}
            style={styles.divider} right={<View style={styles.right}><View style={[styles.swatch, { backgroundColor: shownColor }]} /><SymbolView name="chevron.right" size={13} tintColor={C.tertiary} /></View>} />
          {isFolder && hasChildren ? (
            <ToggleRow icon="paintbrush.fill" iconColor="#8E8E93" title={t("category.recolour.title")}
              subtitle={t("category.recolour.subtitle")}
              value={recolour} onChange={setRecolour} style={styles.divider} />
          ) : null}
        </Card>
        {!isFolder && inherited && !color ? <Text style={styles.hint}>{t("category.inheritedColour", { folder: folderName ?? "" })}</Text> : null}
        {isFolder ? <Text style={styles.hint}>{t("category.folderHint")}</Text> : null}
        {/* Everything the app reads to file a payment here by itself: the kind of shop, the place, and
            the words a receipt might carry. */}
        {!isFolder ? (
          <Reanimated.View entering={SHOW} exiting={HIDE}>
            <SectionHeader>{t("category.section.matching")}</SectionHeader>
            <Card>
              <Row icon="storefront.fill" iconColor="#8E8E93" title={t("category.type.title")} onPress={pickType}
                subtitle={shownTypes.length ? (suggested.length ? t("category.type.suggested", { type: typesLine }) : typesLine) : t("category.type.none")} />
              {existing && locationOn ? <ToggleRow icon="location" iconColor="#34C759" title={t("category.suggestHere")} value={placeShown} onChange={(v) => setPlaceOn(v)} style={styles.divider} /> : null}
              {existing ? (
                <View style={[styles.descBox, styles.divider]}>
                  <Text style={styles.descLabel}>{t("category.description.header")}</Text>
                  <TextInput value={description} onChangeText={setDescription} placeholder={t("category.description.placeholder")} placeholderTextColor={C.tertiary} style={styles.desc} multiline accessibilityLabel={t("category.description.a11y")} />
                </View>
              ) : null}
            </Card>
            {existing ? <Text style={styles.hint}>{t("category.description.hint")}</Text> : null}
          </Reanimated.View>
        ) : null}
        {!isFolder && kind === "expense" ? (
          <Reanimated.View entering={SHOW} exiting={HIDE}>
            <SectionHeader>{t("category.matters.header")}</SectionHeader>
            {asksLevel ? (
              <Card>
                <Row icon="moon.zzz" iconColor="#8E8E93" title={t("ui.value.low")} onPress={() => tickLevel(1)}
                  right={<SymbolView name={levelShown === 1 ? "checkmark.circle.fill" : "circle"} size={22} tintColor={levelShown === 1 ? C.tint : C.tertiary} />} />
                <Row icon="heart.fill" iconColor="#FF2D55" title={t("ui.value.high")} onPress={() => tickLevel(3)} style={styles.divider}
                  right={<SymbolView name={levelShown === 3 ? "checkmark.circle.fill" : "circle"} size={22} tintColor={levelShown === 3 ? C.tint : C.tertiary} />} />
              </Card>
            ) : (
              <Card><Row icon="folder.fill" iconColor="#8E8E93" title={t(folderLevel === 3 ? "ui.value.high" : folderLevel === 1 ? "ui.value.low" : "ui.value.medium")} subtitle={t("category.matters.fromFolder", { folder: folderName ?? "" })} /></Card>
            )}
            {asksLevel ? <Text style={styles.hint}>{levelShown === 2 ? t("category.matters.between") : levelShown ? t("category.matters.tapAgain") : t("category.matters.unmarked")}</Text> : null}
          </Reanimated.View>
        ) : null}
        {/* One card for what can be done with a category that exists: see its payments, turn it into a
            tag, retire it. Delete stays apart, under it, as everywhere. */}
        {existing ? (
          <>
            <SectionHeader>{t("category.section.manage")}</SectionHeader>
            <Card>
              <Row icon="list.bullet" iconColor="#8E8E93" title={t("category.transactions.count", { count: uses })} subtitle={isFolder ? t("category.transactions.inFolder") : t("category.transactions.inCategory")} onPress={uses ? showTransactions : undefined} />
              <Row icon="number" iconColor="#5E5CE6" title={t("category.convert.row")} style={styles.divider}
                subtitle={hasChildren
                  ? t("category.convert.notWithChildren")
                  : t("category.convert.rowSubtitle", { count: uses })}
                onPress={hasChildren ? undefined : askWhere} />
              <Row icon={archived ? "tray.and.arrow.up" : "archivebox"} iconColor="#FF9F0A" style={styles.divider}
                title={archived ? (isFolder ? t("category.archive.restoreFolder") : t("category.archive.restoreCategory")) : (isFolder ? t("category.archive.rowFolder") : t("category.archive.rowCategory"))}
                subtitle={archived ? t("category.archive.restoreSubtitle") : t("category.archive.rowSubtitle")}
                onPress={archive} />
            </Card>
          </>
        ) : null}
        {existing ? <View style={{ marginTop: S.xl }}><DeleteRow label={isFolder ? t("category.delete.rowFolder") : t("category.delete.rowCategory")} onPress={del} /></View> : null}
      </ScrollView>
      {converting ? <BusyOverlay label={t("category.convert.busy", { count: uses })} /> : null}
    </View>
  );
}

/** Sections that come and go with Category/Folder and Expense/Income fade instead of blinking. */
const SHOW = FadeIn.duration(200);
const HIDE = FadeOut.duration(120);

const styles = themed(() => StyleSheet.create({
  hint: { color: C.tertiary, fontSize: 13, paddingHorizontal: S.xl, paddingTop: S.sm },
  original: { marginHorizontal: S.lg },
  useOriginal: { fontFamily: Fonts.rounded, color: C.tint, fontSize: 13, fontWeight: "600" },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  nameRow: { flexDirection: "row", alignItems: "center", gap: S.md, padding: S.lg },
  preview: { width: 50, height: 50, borderRadius: R.card, alignItems: "center", justifyContent: "center" },
  // Multiline so a long name wraps whole and can be read and selected; Return still saves.
  field: { flex: 1 },
  gap: { paddingTop: S.lg },
  // The description inside the matching card: a caption over a field that grows with what is typed.
  descBox: { paddingHorizontal: S.lg, paddingTop: S.md, paddingBottom: S.sm, gap: S.xs },
  descLabel: { ...Type.footnote, color: C.secondary },
  desc: { minHeight: 44, fontSize: 17, color: C.label, paddingVertical: S.xs },
  right: { flexDirection: "row", alignItems: "center", gap: S.sm },
  rowIcon: { width: 30, height: 30, borderRadius: R.sm, alignItems: "center", justifyContent: "center" },
  swatch: { width: 24, height: 24, borderRadius: R.pill },
}));
