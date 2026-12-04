import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Tap } from "@/components/ui";
import * as Haptics from "expo-haptics";
import { IconButton } from "@/kit/IconButton";
import { MonthJump } from "@/kit/MonthJump";
import { MonthTitle } from "@/kit/MonthTitle";
import { Surface } from "@/kit/Surface";
import { C, Fonts, R, S, themed } from "@/constants/theme";
import { humanDayTime, monthBounds, shiftMonth } from "@/lib/dates";
import { getLocale, t } from "@/i18n";

export function weekdays(): string[] {
  const locale = getLocale();
  return Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(locale, { weekday: "narrow" }));
}

function day(y: number, m: number, d: number): string {
  const x = new Date(y, m - 1, d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
}

export function monthWeeks(month: string): (string | null)[][] {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7;
  const count = new Date(y, m, 0).getDate();
  const cells: (string | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: count }, (_, i) => day(y, m, i + 1))];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}

export function RangeCalendar({ start, end, onChange, maxStart, maxEnd }: {
  start: string; end: string | null; onChange: (start: string, end: string | null) => void; maxStart?: string; maxEnd?: string;
}) {
  const [month, setMonth] = useState(() => monthBounds(end ?? start).start);
  const weeks = monthWeeks(month);
  const [jump, setJump] = useState(false);

  const tap = (d: string) => {
    void Haptics.selectionAsync();
    if (end === null && d >= start) { onChange(start, d); return; }
    if (maxStart && d > maxStart) { onChange(start, d < start ? start : d); return; }
    onChange(d, null);
  };

  return (
    <Surface style={styles.wrap}>
      <View style={styles.head}>
        <View style={jump && styles.hidden} pointerEvents={jump ? "none" : "auto"}><IconButton icon="chevron.left" size={36} label={t("period.calendar.previous")} onPress={() => setMonth(shiftMonth(month, -1))} /></View>
        <MonthTitle label={monthBounds(month).label} open={jump} onPress={() => setJump((j) => !j)} />
        <View style={jump && styles.hidden} pointerEvents={jump ? "none" : "auto"}><IconButton icon="chevron.right" size={36} label={t("period.calendar.next")} onPress={() => setMonth(shiftMonth(month, 1))} /></View>
      </View>
      {jump ? <MonthJump month={month} onPick={(m) => { setMonth(m); setJump(false); }} /> : <>
      <View style={styles.week}>
        {weekdays().map((w, i) => <Text key={i} style={styles.weekday}>{w}</Text>)}
      </View>
      {weeks.map((w, i) => (
        <View key={i} style={styles.week}>
          {w.map((d, j) => {
            if (!d) return <View key={j} style={styles.cell} />;
            const last = end ?? start;
            const inside = d > start && d < last;
            const edge = d === start || d === last;
            const bandLeft = inside || (d === last && end !== null && end !== start);
            const bandRight = inside || (d === start && end !== null && end !== start);
            const off = !!maxEnd && d > maxEnd;
            return (
              <Tap key={j} onPress={() => tap(d)} disabled={off} style={[styles.cell, off && { opacity: 0.3 }]} accessibilityRole="button"
                accessibilityLabel={humanDayTime(d)} accessibilityState={{ selected: edge || inside, disabled: off }}>
                {bandLeft ? <View style={[styles.band, { left: 0, right: "50%" }]} /> : null}
                {bandRight ? <View style={[styles.band, { left: "50%", right: 0 }]} /> : null}
                <View style={[styles.dot, edge && styles.dotOn]}>
                  <Text style={[styles.dayText, inside && styles.dayInside, edge && styles.dayOn]}>{Number(d.slice(8, 10))}</Text>
                </View>
              </Tap>
            );
          })}
        </View>
      ))}
      </>}
    </Surface>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { marginHorizontal: S.lg, paddingHorizontal: S.sm, paddingVertical: S.md, gap: 2 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: S.xs, paddingBottom: S.sm },
  hidden: { opacity: 0 },
  week: { flexDirection: "row" },
  weekday: { fontFamily: Fonts.rounded, flex: 1, textAlign: "center", fontSize: 12, fontWeight: "600", color: C.tertiary, paddingBottom: 4 },
  cell: { flex: 1, height: 44, alignItems: "center", justifyContent: "center" },
  band: { position: "absolute", top: 4, bottom: 4, backgroundColor: C.tint, opacity: 0.18 },
  dot: { width: 36, height: 36, borderRadius: R.pill, alignItems: "center", justifyContent: "center" },
  dotOn: { backgroundColor: C.tint },
  dayText: { fontFamily: Fonts.rounded, fontSize: 17, color: C.label, fontVariant: ["tabular-nums"] },
  dayInside: { fontFamily: Fonts.rounded, color: C.tint, fontWeight: "600" },
  dayOn: { fontFamily: Fonts.rounded, color: C.onTint, fontWeight: "700" },
}));
