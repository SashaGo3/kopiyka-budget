import { memo, useEffect, useMemo, useRef } from "react";
import { ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import * as Haptics from "expo-haptics";
import { C, Extrude, Fonts, R, S, themed } from "@/constants/theme";
import { t } from "@/i18n";
import { Surface } from "./Surface";
import { hhmm, nearestIndex, wheelIndex, wheelValues } from "./controlsModel";

const ROW = 44;
const VISIBLE = 5;

export const TimeWheel = memo(function TimeWheel({ value, onChange, minuteStep = 1 }: { value: string; onChange: (v: string) => void; minuteStep?: number }) {
  const h = Number(value.slice(0, 2)), m = Number(value.slice(3, 5));
  return (
    <Surface style={styles.wrap}>
      <View pointerEvents="none" style={styles.bandUnder} />
      <View pointerEvents="none" style={styles.band} />
      <Wheel values={wheelValues("hour")} value={h} label={t("pick.time.hours")} onChange={(v) => onChange(hhmm(v, m))} />
      <Text style={styles.colon}>:</Text>
      <Wheel values={wheelValues("minute", minuteStep)} value={m} label={t("pick.time.minutes")} onChange={(v) => onChange(hhmm(h, v))} />
    </Surface>
  );
});

const COPIES = 5;
const MID = Math.floor(COPIES / 2);

function Wheel({ values, value, label, onChange }: { values: number[]; value: number; label: string; onChange: (v: number) => void }) {
  const ref = useRef<ScrollView>(null);
  const n = values.length;
  const index = nearestIndex(values, value);
  const passing = useRef(index);
  const centre = (i: number) => (MID * n + i) * ROW;
  useEffect(() => { ref.current?.scrollTo({ y: centre(index), animated: false }); }, [index]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = useMemo(() => values.map((v) => String(v).padStart(2, "0")), [values]);
  const loop = useMemo(() => Array.from({ length: n * COPIES }, (_, k) => rows[k % n]!), [rows, n]);
  const at = (y: number) => wheelIndex(y, ROW, n * COPIES);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = at(e.nativeEvent.contentOffset.y) % n;
    if (i !== passing.current) { passing.current = i; void Haptics.selectionAsync(); }
  };
  const rest = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const raw = at(e.nativeEvent.contentOffset.y), i = raw % n;
    if (Math.floor(raw / n) !== MID) ref.current?.scrollTo({ y: centre(i), animated: false });
    if (values[i] !== value) onChange(values[i]!);
  };
  const step = (dir: 1 | -1) => onChange(values[(index + dir + n) % n]!);
  return (
    <View style={styles.wheel} accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: rows[index] }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]} onAccessibilityAction={(e) => step(e.nativeEvent.actionName === "increment" ? 1 : -1)}>
      <ScrollView ref={ref} showsVerticalScrollIndicator={false} snapToInterval={ROW} decelerationRate="fast"
        contentContainerStyle={{ paddingVertical: ROW * ((VISIBLE - 1) / 2) }} contentOffset={{ x: 0, y: centre(index) }}
        onScroll={onScroll} scrollEventThrottle={16} onMomentumScrollEnd={rest} onScrollEndDrag={(e) => { if (!e.nativeEvent.velocity?.y) rest(e); }}>
        {loop.map((r, k) => <Text key={k} style={[styles.row, k % n === index && styles.rowOn]}>{r}</Text>)}
      </ScrollView>
    </View>
  );
}

const E = Extrude.control;
const styles = themed(() => StyleSheet.create({
  wrap: { flexDirection: "row", alignItems: "center", justifyContent: "center", height: ROW * VISIBLE, marginHorizontal: S.lg, overflow: "hidden" },
  band: { position: "absolute", left: S.md, right: S.md, top: ROW * ((VISIBLE - 1) / 2), height: ROW, borderRadius: R.md, backgroundColor: C.fill },
  bandUnder: { position: "absolute", left: S.md + E.x, right: S.md - E.x, top: ROW * ((VISIBLE - 1) / 2) + E.y, height: ROW, borderRadius: R.md, backgroundColor: C.fill2 },
  wheel: { width: 72, height: ROW * VISIBLE },
  row: { height: ROW, lineHeight: ROW, textAlign: "center", fontSize: 24, fontFamily: Fonts.rounded, fontWeight: "600", color: C.tertiary, fontVariant: ["tabular-nums"] },
  rowOn: { fontFamily: Fonts.rounded, color: C.label, fontWeight: "800" },
  colon: { fontSize: 24, fontFamily: Fonts.rounded, fontWeight: "800", color: C.label, marginHorizontal: S.xs },
}));
