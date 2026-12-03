import { FlatList, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import * as Haptics from "expo-haptics";
import { resolvePick } from "@/store/pick";
import { CategoryIcon, PickCheck, Row } from "@/components/ui";
import { C, R, S, Type, textDepth, themed } from "@/constants/theme";
import { t } from "@/i18n";

export interface Option {
  value: string; label: string; subtitle?: string;
  /** Nested under the row above (e.g. an account inside its group). */ indent?: boolean;
  /** Drawn as a category tile on the left, so a list of folders looks like the folders do elsewhere. */
  icon?: string | null; color?: string | null;
  /** An emoji drawn on the left instead (a language's flag). */
  emoji?: string;
}

/**
 * Generic single-choice sheet: `options` is a JSON array of { value, label, subtitle? }. The rows sit
 * on one card like every other group of rows, each ending in the picker's tick, so the choice reads
 * at a glance; a tap ticks, knocks once and closes.
 */
export default function PickOption() {
  const { key, title, options, selected } = useLocalSearchParams<{ key: string; title?: string; options: string; selected?: string }>();
  let list: Option[] = [];
  try { list = JSON.parse(options ?? "[]"); } catch { list = []; }
  const last = list.length - 1;
  return (
    <FlatList style={{ backgroundColor: C.bgGrouped }} data={list} keyExtractor={(o) => o.value} contentContainerStyle={{ paddingTop: S.sm, paddingBottom: 40 }}
      ListHeaderComponent={<Text style={styles.title} accessibilityRole="header">{title ?? t("pick.option.title")}</Text>}
      renderItem={({ item: o, index: i }) => (
        <View style={[styles.cell, i === 0 && styles.first, i === last && styles.last]}>
          {i > 0 ? <View style={styles.sep} /> : null}
          <Row title={o.label} subtitle={o.subtitle} style={[styles.row, o.indent && styles.indent]}
            onPress={() => { void Haptics.selectionAsync(); resolvePick(key, o.value); router.back(); }}
            left={o.emoji ? <Text style={styles.emoji} allowFontScaling={false} accessible={false}>{o.emoji}</Text>
              : o.icon !== undefined || o.color !== undefined ? <CategoryIcon name={o.label} icon={o.icon} color={o.color} size={28} /> : undefined}
            right={<PickCheck state={selected === o.value} />} />
        </View>
      )} />
  );
}
const styles = themed(() => StyleSheet.create({
  title: { ...Type.title3, color: C.label, textAlign: "center", paddingTop: S.md, paddingBottom: S.lg, ...textDepth() },
  cell: { marginHorizontal: S.lg, backgroundColor: C.card, overflow: "hidden" },
  first: { borderTopLeftRadius: R.card, borderTopRightRadius: R.card },
  last: { borderBottomLeftRadius: R.card, borderBottomRightRadius: R.card },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: C.separator, marginLeft: S.lg },
  row: { backgroundColor: "transparent", minHeight: 56 },
  indent: { paddingLeft: S.lg + S.xl },
  emoji: { fontSize: 26, width: 34, textAlign: "center" },
}));
