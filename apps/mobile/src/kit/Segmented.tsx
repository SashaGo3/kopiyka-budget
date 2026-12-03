import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, View, type ColorValue } from "react-native";
import Reanimated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming } from "react-native-reanimated";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import { SymbolView, type SFSymbol } from "expo-symbols";
import * as Haptics from "expo-haptics";
import { C, Extrude, Fonts, R, S, Type, themed } from "@/constants/theme";
import { ButtonText } from "./ButtonText";
import { FLAT_PRESSED_OPACITY } from "./press";

export type SegmentOption<T extends string> = { value: T; label: string; color?: string; icon?: SFSymbol; iconColor?: ColorValue };

const PAD = 4;
const MOVE = { duration: 240, easing: Easing.out(Easing.cubic) };
const E = Extrude.control;

/**
 * Two to four modes side by side, drawn like the tab bar (DESIGN.md rule 11): a recessed track and
 * the chosen one marked by a raised accent pill that slides between places on the UI thread. The
 * pill can be held and dragged to another segment, ticking at each one it passes, and lands where
 * the finger lifts — the tab bar's own gesture. A tap picks a segment at once.
 *
 * The pill and its extrusion fit inside the track's padding together, so the extrusion never pokes
 * past the track's rounded ends.
 */
export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: SegmentOption<T>[]; onChange: (v: T) => void }) {
  const reduced = useReducedMotion();
  const n = options.length;
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  const [width, setWidth] = useState(0);
  const slot = width ? (width - PAD * 2) / n : 0;

  const x = useSharedValue(0);
  const lift = useSharedValue(0);
  const dragging = useSharedValue(false);
  const hover = useSharedValue(index);
  const slotW = useSharedValue(0);
  // The segment under the finger while dragging, drawn as the chosen one; null otherwise.
  const [over, setOver] = useState<number | null>(null);
  const shown = over ?? index;

  useEffect(() => {
    slotW.set(slot);
    if (!slot || dragging.get()) return;
    hover.set(index);
    const to = index * slot;
    if (reduced || x.get() === to) { x.set(to); return; }
    x.set(withTiming(to, MOVE));
    lift.set(withSequence(withTiming(1, { duration: 100 }), withTiming(0, { duration: 200, easing: Easing.out(Easing.quad) })));
  }, [index, slot, reduced]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = useCallback((i: number) => { const o = options[i]; if (o && o.value !== value) onChange(o.value); }, [options, value, onChange]);
  const hoverTo = useCallback((i: number) => { setOver(i); void Haptics.selectionAsync(); }, []);
  const land = useCallback((i: number) => { setOver(null); pick(i); }, [pick]);

  const at = (px: number) => {
    "worklet";
    const s = slotW.get();
    return s ? Math.min(n - 1, Math.max(0, Math.floor((px - PAD) / s))) : 0;
  };
  const pan = Gesture.Pan().activeOffsetX([-8, 8]).failOffsetY([-20, 20])
    .onStart((e) => {
      dragging.set(true);
      lift.set(reduced ? 0 : withTiming(1, { duration: 110 }));
      const i = at(e.x);
      if (i !== hover.get()) { hover.set(i); scheduleOnRN(hoverTo, i); }
    })
    .onUpdate((e) => {
      const s = slotW.get();
      const i = at(e.x);
      if (i !== hover.get()) { hover.set(i); scheduleOnRN(hoverTo, i); }
      x.set(Math.min(s * (n - 1), Math.max(0, e.x - PAD - s / 2)));
    })
    .onFinalize(() => {
      if (!dragging.get()) return;
      dragging.set(false);
      const i = hover.get();
      x.set(withTiming(i * slotW.get(), MOVE));
      lift.set(withTiming(0, { duration: 180 }));
      scheduleOnRN(land, i);
    });

  const pill = useAnimatedStyle(() => ({ width: slotW.get(), transform: [{ translateX: x.get() }, { scale: 1 + 0.03 * lift.get() }] }));
  // Lifted, the face rises off its extrusion; at rest it stands on it.
  const face = useAnimatedStyle(() => ({ transform: [{ translateX: -E.x * 0.6 * lift.get() }, { translateY: -E.y * 0.6 * lift.get() }] }));

  return (
    <GestureHandlerRootView style={styles.root}>
      <GestureDetector gesture={pan}>
        <View style={styles.track} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} accessibilityRole="tablist">
          {slot ? (
            <Reanimated.View pointerEvents="none" style={[styles.pill, pill]}>
              <View style={styles.under} />
              <Reanimated.View style={[styles.face, face]} />
            </Reanimated.View>
          ) : null}
          {options.map((o, i) => {
            const on = i === shown;
            return (
              <Pressable key={o.value} onPress={() => { void Haptics.selectionAsync(); pick(i); }} accessibilityRole="button" accessibilityLabel={o.label}
                accessibilityState={{ selected: o.value === value }} style={({ pressed }) => [styles.item, pressed && !on && styles.pressed]}>
                {/* One line, shrinking to fit: a segment is a third of a row, and "Автоматично" broke mid-word. */}
                <View style={styles.row}>
                  {o.icon ? <SymbolView name={o.icon} size={14} weight="semibold" tintColor={(on ? C.onTint : o.iconColor ?? C.secondary) as string} /> : null}
                  <ButtonText fit={1} style={[styles.text, on && styles.textOn]}>{o.label}</ButtonText>
                </View>
              </Pressable>
            );
          })}
        </View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

const styles = themed(() => StyleSheet.create({
  root: { alignSelf: "stretch" },
  track: { flexDirection: "row", padding: PAD, alignSelf: "stretch", borderRadius: R.pill, backgroundColor: C.fill },
  // The pill's box is the slot; its face and extrusion share it, so both stay inside the track.
  pill: { position: "absolute", top: PAD, bottom: PAD, left: PAD },
  under: { position: "absolute", left: E.x, top: E.y, right: 0, bottom: 0, borderRadius: R.pill, backgroundColor: C.deep },
  face: { position: "absolute", left: 0, top: 0, right: E.x, bottom: E.y, borderRadius: R.pill, backgroundColor: C.tint },
  // The extrusion takes E.y off the face's foot; the words sit on the face, not on the slot.
  item: { flex: 1, minHeight: 40, paddingTop: 4, paddingBottom: 4 + E.y, paddingRight: S.sm + E.x, paddingLeft: S.sm, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: FLAT_PRESSED_OPACITY },
  row: { flexDirection: "row", alignItems: "center", gap: S.xs, flexShrink: 1 },
  text: { color: C.label, ...Type.callout },
  textOn: { fontFamily: Fonts.rounded, color: C.onTint, fontWeight: "700" },
}));
