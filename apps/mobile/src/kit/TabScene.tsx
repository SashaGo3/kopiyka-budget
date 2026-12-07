import { useEffect, type ReactNode } from "react";
import { StyleSheet } from "react-native";
import { useIsFocused } from "expo-router";
import Reanimated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { TAB_SHIFT, TAB_SWITCH_MS } from "./tabBarMotion";

let lastTab: number | null = null;

export function tabEntry(from: number | null, to: number): number {
  if (from === null || from === to) return 0;
  return to > from ? 1 : -1;
}

export function TabScene({ index, children }: { index: number; children: ReactNode }) {
  const focused = useIsFocused();
  const reduced = useReducedMotion();
  const fade = useSharedValue(1);
  const shift = useSharedValue(0);
  useEffect(() => {
    if (!focused) return;
    const dir = tabEntry(lastTab, index);
    lastTab = index;
    if (!dir) return;
    const timing = { duration: TAB_SWITCH_MS, easing: Easing.out(Easing.cubic) };
    fade.value = 0.25;
    fade.value = withTiming(1, timing);
    shift.value = reduced ? 0 : dir * TAB_SHIFT;
    shift.value = withTiming(0, timing);
  }, [focused, index, reduced, fade, shift]);
  const style = useAnimatedStyle(() => ({ opacity: fade.value, transform: [{ translateX: shift.value }] }));
  return <Reanimated.View style={[styles.fill, style]}>{children}</Reanimated.View>;
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
