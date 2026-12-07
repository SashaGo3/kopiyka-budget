import { useEffect, useState, type ReactNode } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { pageAfterSwipe } from "@/kit/pageSwipe";

export function Pager({ page, count, onPage, children }: { page: number; count: number; onPage: (i: number) => void; children: (width: number) => ReactNode }) {
  const [width, setWidth] = useState(0);
  const x = useSharedValue(0);
  const at = useSharedValue(page);
  const w = useSharedValue(0);
  const onLayout = (e: LayoutChangeEvent) => { const v = Math.round(e.nativeEvent.layout.width); if (v && v !== width) setWidth(v); };
  const pan = Gesture.Pan().activeOffsetX([-12, 12]).failOffsetY([-14, 14])
    .onUpdate((e) => {
      const edge = (at.value === 0 && e.translationX > 0) || (at.value === count - 1 && e.translationX < 0);
      x.value = -at.value * w.value + e.translationX * (edge ? 0.3 : 1);
    })
    .onEnd((e) => {
      const next = pageAfterSwipe(at.value, count, e.translationX, e.velocityX, w.value);
      at.value = next;
      x.value = withTiming(-next * w.value, { duration: 260, easing: Easing.out(Easing.cubic) });
      scheduleOnRN(onPage, next);
    });
  useEffect(() => {
    at.value = page;
    w.value = width;
    x.value = withTiming(-page * width, { duration: 260, easing: Easing.out(Easing.cubic) });
  }, [page, width, at, w, x]);
  const row = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  return (
    <GestureHandlerRootView style={styles.clip} onLayout={onLayout}>
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.row, { width: width * count }, row]}>
          {width ? children(width) : <View />}
        </Animated.View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: "hidden", flexShrink: 1 },
  row: { flexDirection: "row", flexShrink: 1 },
});
