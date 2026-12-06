import { useEffect } from "react";
import Animated, { Easing, ReduceMotion, cancelAnimation, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from "react-native-reanimated";
import { C, R } from "@/constants/theme";

export function Caret({ height }: { height: number }) {
  const shown = useSharedValue(1);
  useEffect(() => {
    const ease = { duration: 150, easing: Easing.inOut(Easing.quad), reduceMotion: ReduceMotion.Never };
    shown.value = withRepeat(withSequence(withDelay(450, withTiming(0, ease)), withDelay(300, withTiming(1, ease))), -1, false);
    return () => cancelAnimation(shown);
  }, [shown]);
  const blink = useAnimatedStyle(() => ({ opacity: shown.value }));
  return <Animated.View importantForAccessibility="no" accessibilityElementsHidden style={[{ width: 3, height, borderRadius: R.pill, backgroundColor: C.tint, marginHorizontal: 2 }, blink]} />;
}
