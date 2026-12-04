import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { C, Fonts, R, S, themed } from "@/constants/theme";
import { monthLong, monthShort } from "@/lib/dates";
import { t } from "@/i18n";
import { IconButton } from "./IconButton";
import { Raised } from "./Raised";

export function MonthJump({ month, onPick }: { month: string; onPick: (month: string) => void }) {
  const [year, setYear] = useState(Number(month.slice(0, 4)));
  return (
    <View style={styles.wrap}>
      <View style={styles.yearRow}>
        <IconButton icon="chevron.left" size={36} label={t("pick.month.previousYear")} onPress={() => setYear((y) => y - 1)} />
        <Text style={styles.year} accessibilityRole="header">{year}</Text>
        <IconButton icon="chevron.right" size={36} label={t("pick.month.nextYear")} onPress={() => setYear((y) => y + 1)} />
      </View>
      <View style={styles.grid}>
        {Array.from({ length: 12 }, (_, i) => {
          const v = `${year}-${String(i + 1).padStart(2, "0")}-01`;
          const on = v.slice(0, 7) === month.slice(0, 7);
          return (
            <Raised flat key={v} onPress={() => onPick(v)} tone={on ? "accent" : "plain"} radius={R.md} haptic="selection" style={styles.cell}
              accessibilityRole="button" accessibilityLabel={t("dates.monthYear", { month: monthLong(i + 1), year })} accessibilityState={{ selected: on }}>
              <Text style={[styles.cellText, on && { color: C.onTint }]}>{monthShort(i + 1)}</Text>
            </Raised>
          );
        })}
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { gap: S.sm, paddingBottom: S.xs },
  yearRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: S.xl },
  year: { fontSize: 20, fontFamily: Fonts.rounded, fontWeight: "800", color: C.label, minWidth: 72, textAlign: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", columnGap: S.sm, rowGap: S.sm, paddingHorizontal: S.xs },
  cell: { width: "30%", flexGrow: 1, minHeight: 46, alignItems: "center", justifyContent: "center" },
  cellText: { fontFamily: Fonts.rounded, fontSize: 17, fontWeight: "600", color: C.label },
}));
