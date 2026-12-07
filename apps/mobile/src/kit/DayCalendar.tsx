import { memo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Reanimated, { FadeIn } from "react-native-reanimated";
import * as Haptics from "expo-haptics";
import { C, Extrude, Fonts, R, S, themed } from "@/constants/theme";
import { monthWeeks, weekdays } from "@/components/RangeCalendar";
import { humanDayTime, monthBounds, shiftMonth, todayLocal } from "@/lib/dates";
import { t } from "@/i18n";
import { IconButton } from "./IconButton";
import { MonthJump } from "./MonthJump";
import { MonthTitle } from "./MonthTitle";
import { Raised } from "./Raised";
import { Surface } from "./Surface";
import { SwipeStep } from "./SwipeStep";

export const DayCalendar = memo(function DayCalendar({ value, onChange, max }: { value: string; onChange: (day: string) => void; max?: string }) {
  const [shown, setShown] = useState({ for: value, month: monthBounds(value).start });
  const month = shown.for === value ? shown.month : monthBounds(value).start;
  const go = (dir: 1 | -1) => setShown({ for: value, month: shiftMonth(month, dir) });
  const [jump, setJump] = useState(false);
  const today = todayLocal();
  return (
    <Surface style={styles.card}>
      <View style={styles.head}>
        <View style={jump && styles.hidden} pointerEvents={jump ? "none" : "auto"}><IconButton icon="chevron.left" size={36} label={t("period.calendar.previous")} onPress={() => go(-1)} /></View>
        <MonthTitle label={monthBounds(month).label} open={jump} onPress={() => setJump((j) => !j)} />
        <View style={jump && styles.hidden} pointerEvents={jump ? "none" : "auto"}><IconButton icon="chevron.right" size={36} label={t("period.calendar.next")} onPress={() => go(1)} /></View>
      </View>
      {jump ? <Reanimated.View entering={FadeIn.duration(160)}><MonthJump month={month} onPick={(m) => { setShown({ for: value, month: m }); setJump(false); }} /></Reanimated.View> : <>
      <View style={styles.week}>{weekdays().map((w, i) => <Text key={i} style={styles.weekday}>{w}</Text>)}</View>
      <SwipeStep onStep={go}>
      <Reanimated.View key={month} entering={FadeIn.duration(160)}>
        {monthWeeks(month).map((w, i) => (
          <View key={i} style={styles.week}>
            {w.map((d, j) => {
              if (!d) return <View key={j} style={styles.cell} />;
              const on = d === value;
              const off = !!max && d > max;
              return (
                <View key={j} style={styles.cell}>
                  {on ? (
                    <Raised flat tone="accent" radius={R.pill} onPress={() => onChange(d)} style={styles.disc}
                      accessibilityRole="button" accessibilityLabel={humanDayTime(d)} accessibilityState={{ selected: true }}>
                      <Text style={[styles.day, styles.dayOn]}>{Number(d.slice(8, 10))}</Text>
                    </Raised>
                  ) : (
                    <Pressable disabled={off} style={({ pressed }) => [styles.disc, d === today && styles.today, pressed && styles.pressed, off && styles.off]}
                      onPress={() => { void Haptics.selectionAsync(); onChange(d); }}
                      accessibilityRole="button" accessibilityLabel={humanDayTime(d)} accessibilityState={{ selected: false, disabled: off }}>
                      <Text style={[styles.day, d === today && styles.dayToday]}>{Number(d.slice(8, 10))}</Text>
                    </Pressable>
                  )}
                </View>
              );
            })}
          </View>
        ))}
      </Reanimated.View>
      </SwipeStep>
      </>}
    </Surface>
  );
});

const styles = themed(() => StyleSheet.create({
  card: { marginHorizontal: S.lg, paddingHorizontal: S.sm, paddingVertical: S.md, gap: 2 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: S.xs, paddingBottom: S.sm, paddingRight: Extrude.control.x + S.xs },
  hidden: { opacity: 0 },
  week: { flexDirection: "row" },
  weekday: { fontFamily: Fonts.rounded, flex: 1, textAlign: "center", fontSize: 12, fontWeight: "600", color: C.tertiary, paddingBottom: 4 },
  cell: { flex: 1, height: 46, alignItems: "center", justifyContent: "center" },
  disc: { width: 38, height: 38, alignItems: "center", justifyContent: "center" },
  today: { borderWidth: 2, borderColor: C.tint, borderRadius: R.pill },
  pressed: { opacity: 0.45 },
  off: { opacity: 0.3 },
  day: { fontFamily: Fonts.rounded, fontSize: 17, color: C.label, fontVariant: ["tabular-nums"] },
  dayOn: { color: C.onTint, fontFamily: Fonts.rounded, fontWeight: "800" },
  dayToday: { fontFamily: Fonts.rounded, color: C.tint, fontWeight: "700" },
}));
