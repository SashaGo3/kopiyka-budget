import { memo, useEffect } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Reanimated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import * as Haptics from "expo-haptics";
import { C, themed } from "@/constants/theme";
import { SWITCH } from "./press";

/**
 * The kit's switch, in place of UISwitch: a recessed track and a raised knob that slides across it,
 * casting the same extrusion as every other control. The track fills with the accent as it goes, so
 * on and off differ in colour *and* position (DESIGN.md rule 2: colour is never the only cue).
 *
 * Both layers of the track are drawn and only the top one's opacity moves: a native-named colour
 * cannot be interpolated, and opacity and transform are the two things that animate on the UI thread
 * without a re-layout.
 */
export const Switch = memo(function Switch({ value, onValueChange, accessibilityLabel, disabled }: {
  value: boolean; onValueChange?: (v: boolean) => void; accessibilityLabel?: string; disabled?: boolean;
}) {
  const reduced = useReducedMotion();
  const on = useSharedValue(value ? 1 : 0);
  useEffect(() => {
    on.value = reduced ? (value ? 1 : 0) : withTiming(value ? 1 : 0, { duration: SWITCH.ms, easing: Easing.out(Easing.quad) });
  }, [value, reduced, on]);
  const fillStyle = useAnimatedStyle(() => ({ opacity: on.value }));
  const knobStyle = useAnimatedStyle(() => ({ transform: [{ translateX: on.value * SWITCH.travel }] }));
  return (
    <Pressable disabled={disabled} hitSlop={8}
      onPress={() => { void Haptics.selectionAsync(); onValueChange?.(!value); }}
      accessibilityRole="switch" accessibilityLabel={accessibilityLabel} accessibilityState={{ checked: value, disabled: !!disabled }}
      style={[styles.track, disabled && styles.disabled]}>
      <Reanimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.fill, fillStyle]} />
      <Reanimated.View pointerEvents="none" style={[styles.knobWrap, knobStyle]}>
        <View style={styles.knobUnder} />
        <View style={styles.knob} />
      </Reanimated.View>
    </Pressable>
  );
});

const K = SWITCH.knob;
const styles = themed(() => StyleSheet.create({
  track: { width: SWITCH.width, height: SWITCH.height, borderRadius: SWITCH.height / 2, backgroundColor: C.fill2, justifyContent: "center", paddingHorizontal: SWITCH.pad },
  fill: { borderRadius: SWITCH.height / 2, backgroundColor: C.tint },
  knobWrap: { width: K, height: K },
  knobUnder: { position: "absolute", left: 1.5, top: 2, width: K, height: K, borderRadius: K / 2, backgroundColor: C.edge },
  knob: { width: K, height: K, borderRadius: K / 2, backgroundColor: C.card },
  disabled: { opacity: 0.4 },
}));
