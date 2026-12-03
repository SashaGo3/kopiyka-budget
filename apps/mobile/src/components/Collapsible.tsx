import { useEffect, useState, type ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";

const DURATION = 260;

export function Collapsible({ open, children, lazy, style }: { open: boolean; children: ReactNode; lazy?: boolean; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const [seen, setSeen] = useState(open);
  const height = useSharedValue(0);
  const progress = useSharedValue(open ? 1 : 0);
  useEffect(() => {
    if (open) setSeen(true); // eslint-disable-line react-hooks/set-state-in-effect
    const to = open ? 1 : 0;
    progress.value = reduced ? to : withTiming(to, { duration: DURATION, easing: Easing.out(Easing.cubic) });
  }, [open, reduced, progress]);
  const animated = useAnimatedStyle(() => ({ height: height.value * progress.value, opacity: 0.25 + 0.75 * progress.value }));
  if (lazy && !seen) return null;
  return (
    <Animated.View style={[styles.clip, animated, style]} pointerEvents={open ? "auto" : "none"}>
      <View style={styles.measure} onLayout={(e) => { height.value = e.nativeEvent.layout.height; }}
        accessibilityElementsHidden={!open} importantForAccessibility={open ? "auto" : "no-hide-descendants"}>
        {children}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: "hidden" },
  measure: { position: "absolute", left: 0, right: 0, top: 0 },
});
