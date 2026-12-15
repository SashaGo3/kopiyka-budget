import { useEffect, type ReactNode } from "react";
import { StyleSheet } from "react-native";
import { useIsFocused } from "expo-router";
import Reanimated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { TAB_SWITCH_MS } from "./tabBarMotion";

let lastTab: number | null = null;

export function tabEntry(from: number | null, to: number): number {
  if (from === null || from === to) return 0;
  return to > from ? 1 : -1;
}

export function TabScene({ index, children }: { index: number; children: ReactNode }) {
  const focused = useIsFocused();
  const fade = useSharedValue(1);
  useEffect(() => {
    if (!focused) return;
    const dir = tabEntry(lastTab, index);
    lastTab = index;
    if (!dir) return;
    const timing = { duration: TAB_SWITCH_MS, easing: Easing.out(Easing.cubic) };
    fade.value = 0.25;
    fade.value = withTiming(1, timing);
  }, [focused, index, fade]);
  const style = useAnimatedStyle(() => ({ opacity: fade.value }));
  return <Reanimated.View style={[styles.fill, style]}>{children}</Reanimated.View>;
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
