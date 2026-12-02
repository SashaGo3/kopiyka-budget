import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { ButtonText } from "@/components/ui";
import { IconButton } from "@/kit/IconButton";
import { Raised } from "@/kit/Raised";
import { router, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { resolvePick } from "@/store/pick";
import { C, Fonts, R, S, themed } from "@/constants/theme";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { monthLong, monthShort } from "@/lib/dates";
import { t } from "@/i18n";

/**
 * Year row with arrows and a 4×3 grid of months; tapping a month picks it. Resolves "YYYY-MM-01".
 * "This month" under the grid is the way back for anyone who has browsed off into another year and
 * lost track of where now is — the current month is highlighted in the grid too, but only while its
 * own year is on screen. `now` is the caller's idea of the month it is in (Budgets and Transactions
 * pass the current *period*, which with a mid-month start day is named after the month before);
 * without it, today's calendar month.
 */
export default function PickMonth() {
  const { key, selected, now } = useLocalSearchParams<{ key: string; selected?: string; now?: string }>();
  const sel = selected ?? new Date().toISOString().slice(0, 10);
  const [year, setYear] = useState(Number(sel.slice(0, 4)));
  const insets = useSafeAreaInsets();
  const cur = new Date();
  const nowMonth = (now || `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, "0")}-01`).slice(0, 7);
  return (
    <View style={{ backgroundColor: C.bgGrouped, paddingTop: S.xl, paddingBottom: Math.max(insets.bottom, S.md), gap: S.md }}>
      <View style={styles.yearRow}>
        <IconButton icon="chevron.left" label={t("pick.month.previousYear")} onPress={() => setYear((y) => y - 1)} />
        <Text style={styles.year}>{year}</Text>
        <IconButton icon="chevron.right" label={t("pick.month.nextYear")} onPress={() => setYear((y) => y + 1)} />
      </View>
      <View style={styles.grid}>
        {Array.from({ length: 12 }, (_, i) => monthShort(i + 1)).map((m, i) => {
          const v = `${year}-${String(i + 1).padStart(2, "0")}-01`;
          const on = v.slice(0, 7) === sel.slice(0, 7);
          const isNow = v.slice(0, 7) === nowMonth;
          return (
            <Raised flat key={m} onPress={() => { resolvePick(key, v); router.back(); }} tone={on ? "accent" : "plain"} radius={R.card} haptic="selection"
              accessibilityRole="button" accessibilityLabel={t("dates.monthYear", { month: monthLong(i + 1), year })} accessibilityState={{ selected: on }} style={styles.cell}>
              <Text style={[styles.cellText, on && { color: C.onTint }, isNow && !on && { fontFamily: Fonts.rounded, color: C.tint, fontWeight: "700" }]}>{m}</Text>
            </Raised>
          );
        })}
      </View>
      <Raised flat onPress={() => { resolvePick(key, `${nowMonth}-01`); router.back(); }} radius={R.pill} haptic="light" accessibilityRole="button" accessibilityLabel={t("pick.month.thisMonth")} style={styles.now}>
        <SymbolView name="calendar" size={16} tintColor={C.tint} />
        <ButtonText style={styles.nowText}>{t("pick.month.thisMonth")}</ButtonText>
      </Raised>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  yearRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: S.xl },
  year: { fontSize: 22, fontFamily: Fonts.rounded, fontWeight: "800", color: C.label, minWidth: 80, textAlign: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", columnGap: S.sm, rowGap: S.md, paddingHorizontal: S.lg },
  cell: { width: "22%", flexGrow: 1, minHeight: 52, paddingVertical: 8, alignItems: "center", justifyContent: "center" },
  cellText: { fontFamily: Fonts.rounded, fontSize: 17, fontWeight: "600", color: C.label },
  now: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginHorizontal: S.lg, minHeight: 48 },
  nowText: { fontFamily: Fonts.rounded, fontSize: 17, fontWeight: "600", color: C.tint },
}));
