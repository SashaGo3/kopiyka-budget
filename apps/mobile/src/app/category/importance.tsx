import { useEffect, useMemo, useRef, useState } from "react";
import { FlatList, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import {
  applyImportance, categoryImportance, importanceAffected, importanceMarks, markableCategories,
  markableLeaves, type Category,
} from "@kopiyka/core";
import { db } from "@/db";
import { mutate, useQuery } from "@/store";
import { BigButton, Card, Empty, ModalHeader, CategoryIcon, Tap, ButtonText } from "@/components/ui";
import { C, R, S, themed, Fonts } from "@/constants/theme";
import { catName } from "@/lib/names";
import { t } from "@/i18n";

const steps = () => [
  { header: t("category.importance.low.header"), title: t("category.importance.low.title"), hint: t("category.importance.low.hint") },
  { header: t("category.importance.high.header"), title: t("category.importance.high.title"), hint: t("category.importance.high.hint") },
] as const;

type Group = { folder: Category | null; kids: Category[] };

export default function ImportanceFlow() {
  const asked = useQuery((d) => markableCategories(d));
  const [step, setStep] = useState(0);
  const list = useRef<FlatList<number>>(null);
  useEffect(() => { list.current?.scrollToOffset({ offset: 0, animated: false }); }, [step]);
  const seed = useMemo(() => {
    const level = categoryImportance(asked);
    const leaves = markableLeaves(asked);
    const fresh = leaves.filter((c) => !level.get(c.id)).map((c) => c.id);
    return {
      high: new Set(leaves.filter((c) => level.get(c.id) === 3).map((c) => c.id)),
      low: new Set(leaves.filter((c) => level.get(c.id) === 1).map((c) => c.id)),
      fresh: new Set(fresh),
      partial: fresh.length > 0 && fresh.length < leaves.length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [high, setHigh] = useState<Set<string>>(seed.high);
  const [low, setLow] = useState<Set<string>>(seed.low);
  const [onlyNew, setOnlyNew] = useState(seed.partial);

  const groups = useMemo<Group[]>(() => {
    const here = new Set(asked.map((c) => c.id));
    const kidsOf = new Map<string, Category[]>();
    for (const c of asked) {
      if (!c.parent_id) continue;
      const list = kidsOf.get(c.parent_id);
      if (list) list.push(c); else kidsOf.set(c.parent_id, [c]);
    }
    const out: Group[] = [];
    for (const c of asked) if (!c.parent_id && kidsOf.get(c.id)?.length) out.push({ folder: c, kids: kidsOf.get(c.id)! });
    const loose = asked.filter((c) => !kidsOf.get(c.id)?.length && (!c.parent_id || !here.has(c.parent_id)));
    if (loose.length) out.push({ folder: null, kids: loose });
    return out;
  }, [asked]);

  const marks = useMemo(() => importanceMarks(asked, [...high], [...low]), [asked, high, low]);
  const affected = useQuery(() => importanceAffected(db, marks), [JSON.stringify([...marks])]);
  const folderRows = affected.filter((a) => groups.some((g) => g.folder?.id === a.row.id)).length;

  const offered = (kids: Category[]) => kids.filter((c) => (!onlyNew || seed.fresh.has(c.id)) && (step === 0 || !low.has(c.id)));
  const chosen = step === 0 ? low : high;
  const set = (ids: string[], on: boolean) => {
    const apply = (s: Set<string>, add: boolean) => { const n = new Set(s); for (const id of ids) { if (add) n.add(id); else n.delete(id); } return n; };
    if (step === 0) { setLow((s) => apply(s, on)); if (on) setHigh((s) => apply(s, false)); }
    else setHigh((s) => apply(s, on));
  };
  const toggle = (id: string) => set([id], !chosen.has(id));
  const toggleFolder = (kids: Category[]) => set(kids.map((k) => k.id), !kids.every((k) => chosen.has(k.id)));

  const commit = () => {
    mutate((d) => applyImportance(d, marks));
    router.back();
  };

  const Check = ({ state }: { state: "full" | "half" | "off" }) => (
    <SymbolView name={state === "full" ? "checkmark.circle.fill" : state === "half" ? "minus.circle.fill" : "circle"} size={22}
      tintColor={state === "full" ? C.tint : C.tertiary} />
  );

  const picking = (
    <View>
      {groups.map(({ folder, kids }) => {
        const rows = offered(kids);
        if (!rows.length) return null;
        const full = rows.every((k) => chosen.has(k.id));
        const half = !full && rows.some((k) => chosen.has(k.id));
        return (
          <Card key={folder?.id ?? "loose"} style={styles.group}>
            {folder ? (
              <Tap onPress={() => toggleFolder(rows)} style={[styles.row, styles.folderRow]} accessibilityRole="button"
                accessibilityLabel={t("category.importance.folderA11y", { name: catName(folder) })} accessibilityState={{ selected: full }}>
                <CategoryIcon name={catName(folder)} icon={folder.icon} color={folder.color} size={28} />
                <ButtonText style={[styles.name, { fontFamily: Fonts.rounded, fontWeight: "600" }]}>{catName(folder)} <Text style={styles.all}>{t("category.importance.all", { count: rows.length })}</Text></ButtonText>
                <Check state={full ? "full" : half ? "half" : "off"} />
              </Tap>
            ) : <Text style={styles.looseHead}>{t("category.importance.noFolder")}</Text>}
            {rows.map((c) => (
              <Tap key={c.id} onPress={() => toggle(c.id)} style={[styles.row, folder ? styles.child : null]} accessibilityRole="button"
                accessibilityLabel={catName(c)} accessibilityState={{ selected: chosen.has(c.id) }}>
                <CategoryIcon name={catName(c)} icon={c.icon} color={c.color} size={26} />
                <Text style={styles.name}>{catName(c)}</Text>
                <Check state={chosen.has(c.id) ? "full" : "off"} />
              </Tap>
            ))}
          </Card>
        );
      })}
      {step === 1 && groups.every(({ kids }) => !offered(kids).length) ? (
        <Text style={styles.none}>{t("category.importance.nothingLeft")}</Text>
      ) : null}
    </View>
  );

  const leaves = markableLeaves(asked);
  const summary = (
    <Text style={styles.foot}>
      {affected.length ? t("category.importance.changes", { count: affected.length }) : t("category.importance.noChanges")}
      {folderRows ? ` · ${t("category.importance.folders", { count: folderRows })}` : ""}
    </Text>
  );

  const last = step === 1;
  const nextLabel = !last ? t("common.next") : affected.length ? t("category.importance.mark", { count: affected.length }) : t("category.importance.nothingToChange");
  return (
    <View style={{ flex: 1, backgroundColor: C.bgGrouped }}>
      <ModalHeader title={steps()[step]!.header}
        left={step === 0 ? { label: t("common.cancel"), onPress: () => router.back() } : { label: t("common.back"), onPress: () => setStep((s) => s - 1) }} />
      {leaves.length ? (
        <FlatList
          ref={list}
          data={[0]}
          keyExtractor={() => "body"}
          contentContainerStyle={{ paddingBottom: 140 }}
          ListHeaderComponent={
            <View style={styles.head}>
              <Text style={styles.step}>{t("category.importance.step", { step: step + 1, total: 2 })}</Text>
              <Text style={styles.question}>{steps()[step]!.title}</Text>
              <Text style={styles.hint}>{steps()[step]!.hint}</Text>
              {seed.partial ? (
                <View style={styles.scope}>
                  <Text style={styles.scopeText}>{onlyNew ? t("category.importance.onlyNew", { count: seed.fresh.size }) : t("category.importance.allShown")}</Text>
                  <Tap onPress={() => setOnlyNew((v) => !v)} hitSlop={8} accessibilityRole="button" accessibilityLabel={onlyNew ? t("category.importance.showAll") : t("category.importance.showNew")}>
                    <ButtonText style={styles.scopeLink}>{onlyNew ? t("category.importance.showAll") : t("category.importance.showNew")}</ButtonText>
                  </Tap>
                </View>
              ) : null}
            </View>
          }
          renderItem={() => <>{picking}{last ? summary : null}</>}
        />
      ) : (
        <Empty title={t("category.importance.empty.title")} hint={t("category.importance.empty.hint")} />
      )}
      {leaves.length ? (
        <View style={styles.bar}>
          <BigButton label={nextLabel} onPress={() => (!last ? setStep(1) : commit())} disabled={last && !affected.length} />
        </View>
      ) : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  head: { paddingHorizontal: S.xl, paddingTop: S.md, paddingBottom: S.sm },
  step: { fontFamily: Fonts.rounded, fontSize: 13, color: C.tertiary, fontWeight: "600" },
  question: { fontFamily: Fonts.rounded, fontSize: 22, fontWeight: "700", color: C.label, paddingTop: 2 },
  hint: { fontSize: 15, color: C.secondary, paddingTop: 6, lineHeight: 19 },
  scope: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: S.md, marginTop: S.md, paddingVertical: S.sm, paddingHorizontal: S.md, borderRadius: R.card, backgroundColor: C.card },
  scopeText: { flex: 1, fontSize: 15, color: C.label, lineHeight: 19 },
  scopeLink: { fontFamily: Fonts.rounded, fontSize: 15, color: C.tint, fontWeight: "600" },
  group: { marginHorizontal: S.lg, marginBottom: S.sm, borderRadius: R.card, paddingVertical: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: S.md, paddingHorizontal: S.md, minHeight: 46 },
  folderRow: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.separator, paddingBottom: 6, marginBottom: 2 },
  child: { paddingLeft: S.md + 14 },
  name: { fontFamily: Fonts.rounded, flex: 1, fontSize: 17, color: C.label },
  all: { fontSize: 13, color: C.secondary, fontWeight: "400" },
  looseHead: { fontFamily: Fonts.rounded, fontSize: 13, color: C.tertiary, fontWeight: "600", paddingHorizontal: S.md, paddingTop: 4, paddingBottom: 2 },
  none: { color: C.tertiary, fontSize: 15, textAlign: "center", paddingHorizontal: S.xl, paddingVertical: S.xxl },
  foot: { fontSize: 13, color: C.secondary, paddingHorizontal: S.xl, paddingTop: S.lg, lineHeight: 18 },
  bar: { position: "absolute", left: 0, right: 0, bottom: 0, paddingBottom: S.xxl, paddingTop: S.sm, backgroundColor: C.bgGrouped },
}));
