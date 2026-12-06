import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { MonthTitle } from "@/kit/MonthTitle";
import { ButtonText } from "@/components/ui";
import { IconButton } from "@/kit/IconButton";
import { Raised } from "@/kit/Raised";
import { SwipeStep } from "@/kit/SwipeStep";
import { router, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { resolvePick } from "@/store/pick";
import { C, Fonts, R, S, themed } from "@/constants/theme";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { monthLong, monthShort } from "@/lib/dates";
import { t } from "@/i18n";

export default function PickMonth() {
  const { key, selected, now } = useLocalSearchParams<{ key: string; selected?: string; now?: string }>();
  const sel = selected ?? new Date().toISOString().slice(0, 10);
  const [year, setYear] = useState(Number(sel.slice(0, 4)));
  const [years, setYears] = useState<number | null>(null);
  const insets = useSafeAreaInsets();
  const cur = new Date();
  const nowMonth = (now || `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, "0")}-01`).slice(0, 7);
  return (
    <View style={{ backgroundColor: C.bgGrouped, paddingTop: S.xl, paddingBottom: Math.max(insets.bottom, S.md), gap: S.md }}>
      <View style={styles.yearRow}>
        <IconButton icon="chevron.left" label={years === null ? t("pick.month.previousYear") : t("pick.month.earlierYears")} onPress={() => (years === null ? setYear((y) => y - 1) : setYears((y) => y! - 12))} />
        <View style={styles.yearSlot}>
          <MonthTitle label={years === null ? String(year) : `${years} – ${years + 11}`} open={years !== null} onPress={() => setYears((y) => (y === null ? year - 7 : null))} />
        </View>
        <IconButton icon="chevron.right" label={years === null ? t("pick.month.nextYear") : t("pick.month.laterYears")} onPress={() => (years === null ? setYear((y) => y + 1) : setYears((y) => y! + 12))} />
      </View>
      <SwipeStep onStep={(dir) => (years === null ? setYear((y) => y + dir) : setYears((y) => y! + 12 * dir))}>
      <View style={{ gap: S.md }}>
      {years !== null ? (
        <View style={styles.grid}>
          {Array.from({ length: 12 }, (_, i) => years + i).map((y) => {
            const on = y === year;
            const isNow = y === Number(nowMonth.slice(0, 4));
            return (
              <Raised flat key={y} onPress={() => { setYear(y); setYears(null); }} tone={on ? "accent" : "plain"} radius={R.card} haptic="selection"
                accessibilityRole="button" accessibilityLabel={String(y)} accessibilityState={{ selected: on }} style={styles.cell}>
                <Text style={[styles.cellText, on && { color: C.onTint }, isNow && !on && { color: C.tint, fontWeight: "700" }]}>{y}</Text>
              </Raised>
            );
          })}
        </View>
      ) : null}
      <View style={[styles.grid, years !== null && styles.gone]}>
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
      </View>
      </SwipeStep>
      <Raised flat onPress={() => { resolvePick(key, `${nowMonth}-01`); router.back(); }} radius={R.pill} haptic="light" accessibilityRole="button" accessibilityLabel={t("pick.month.thisMonth")} style={styles.now}>
        <SymbolView name="calendar" size={16} tintColor={C.tint} />
        <ButtonText style={styles.nowText}>{t("pick.month.thisMonth")}</ButtonText>
      </Raised>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  yearRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: S.xl },
  yearSlot: { minWidth: 120, alignItems: "center" },
  gone: { display: "none" },
  grid: { flexDirection: "row", flexWrap: "wrap", columnGap: S.sm, rowGap: S.md, paddingHorizontal: S.lg },
  cell: { width: "22%", flexGrow: 1, minHeight: 52, paddingVertical: 8, alignItems: "center", justifyContent: "center" },
  cellText: { fontFamily: Fonts.rounded, fontSize: 17, fontWeight: "600", color: C.label },
  now: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginHorizontal: S.lg, minHeight: 48 },
  nowText: { fontFamily: Fonts.rounded, fontSize: 17, fontWeight: "600", color: C.tint },
}));
