import { useMemo, useState } from "react";
import { StyleSheet, Text } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { shopName } from "@kopiyka/core";
import { Field } from "@/kit/Field";
import { useQuery } from "@/store";
import { resolvePick } from "@/store/pick";
import { PickCheck, PickerHeader, PickerList, Row } from "@/components/ui";
import { C, S, themed } from "@/constants/theme";
import { t } from "@/i18n";

type Kind = "payee" | "place";
interface Choice { label: string; raws: string[]; n: number }

export default function PickValues() {
  const { key, kind = "payee", selected } = useLocalSearchParams<{ key: string; kind?: Kind; selected?: string }>();
  const initial = useMemo(() => { try { return new Set<string>(selected ? JSON.parse(selected) : []); } catch { return new Set<string>(); } }, [selected]);
  const [chosen, setChosen] = useState<Set<string>>(initial);
  const [q, setQ] = useState("");
  const shop = kind === "payee";
  const choices = useQuery((db) => {
    const col = shop ? "payee" : "place";
    const rows = db.all<{ v: string; n: number }>(
      `SELECT trim(${col}) AS v, COUNT(*) AS n FROM transactions WHERE deleted=0 AND ${col} IS NOT NULL AND trim(${col})<>'' GROUP BY trim(${col})`);
    const byLabel = new Map<string, Choice>();
    for (const r of rows) {
      const label = shop ? shopName(r.v) : r.v;
      const c = byLabel.get(label) ?? { label, raws: [], n: 0 };
      c.raws.push(r.v); c.n += r.n;
      byLabel.set(label, c);
    }
    return [...byLabel.values()].sort((a, b) => Number(a.raws.some((r) => initial.has(r)) ? 0 : 1) - Number(b.raws.some((r) => initial.has(r)) ? 0 : 1) || b.n - a.n || a.label.localeCompare(b.label));
  }, [shop, initial]);
  const needle = q.trim().toLocaleLowerCase();
  const shown = needle ? choices.filter((c) => c.label.toLocaleLowerCase().includes(needle) || c.raws.some((r) => r.toLocaleLowerCase().includes(needle))) : choices;
  const on = (c: Choice) => c.raws.some((r) => chosen.has(r));
  const toggle = (c: Choice) => setChosen((was) => {
    const next = new Set(was);
    if (on(c)) for (const r of c.raws) next.delete(r); else for (const r of c.raws) next.add(r);
    return next;
  });
  const count = choices.filter(on).length;
  const done = () => { resolvePick(key, [...chosen]); router.back(); };
  return (
    <PickerList data={shown} keyExtractor={(c) => c.label} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets
      header={
        <PickerHeader title={shop ? t("pick.values.shops") : t("pick.values.places")}
          clear={{ label: t("pick.any"), onPress: () => setChosen(new Set()), active: !chosen.size }} done={{ onPress: done, count }}>
          <Field icon="magnifyingglass" wrapStyle={styles.search} value={q} onChangeText={setQ} placeholder={shop ? t("pick.values.searchShops") : t("pick.values.searchPlaces")}
            autoCorrect={false} returnKeyType="done" onSubmitEditing={done} accessibilityLabel={shop ? t("pick.values.searchShops") : t("pick.values.searchPlaces")} />
        </PickerHeader>
      }
      renderItem={({ item: c }) => (
        <Row title={c.label} subtitle={t("pick.values.count", { count: c.n })} icon={shop ? "storefront" : "mappin.and.ellipse"} style={styles.row}
          onPress={() => toggle(c)} right={<PickCheck state={on(c)} />} />
      )}
      ListEmptyComponent={<Text style={styles.empty}>{needle ? t("pick.values.noMatch", { q: q.trim() }) : shop ? t("pick.values.noShops") : t("pick.values.noPlaces")}</Text>}
    />
  );
}

const styles = themed(() => StyleSheet.create({
  search: { marginHorizontal: S.lg, marginTop: S.sm, marginBottom: S.xs },
  row: { backgroundColor: "transparent", paddingLeft: S.lg + S.md },
  empty: { color: C.tertiary, textAlign: "center", padding: S.xl },
}));
