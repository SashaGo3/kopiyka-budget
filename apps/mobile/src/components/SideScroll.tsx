import { useState, type ReactNode } from "react";
import { StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withDecay, withSpring } from "react-native-reanimated";

export function SideScroll({ children, style, contentStyle, accessibilityLabel }: { children: ReactNode; style?: StyleProp<ViewStyle>; contentStyle?: StyleProp<ViewStyle>; accessibilityLabel?: string }) {
  const [box, setBox] = useState(0);
  const [content, setContent] = useState(0);
  const x = useSharedValue(0);
  const start = useSharedValue(0);
  const min = Math.min(0, box - content);
  const pan = Gesture.Pan()
    .activeOffsetX([-8, 8])
    .failOffsetY([-12, 12])
    .onStart(() => { start.value = x.value; })
    .onUpdate((e) => {
      const next = start.value + e.translationX;
      x.value = next > 0 ? next / 3 : next < min ? min + (next - min) / 3 : next;
    })
    .onEnd((e) => {
      if (x.value > 0 || x.value < min) x.value = withSpring(x.value > 0 ? 0 : min, { damping: 20, stiffness: 200 });
      else x.value = withDecay({ velocity: e.velocityX, clamp: [min, 0] });
    });
  const moved = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  return (
    <GestureHandlerRootView style={[styles.clip, style]} onLayout={(e) => setBox(e.nativeEvent.layout.width)} accessibilityLabel={accessibilityLabel}>
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.row, contentStyle, moved]} onLayout={(e) => setContent(e.nativeEvent.layout.width)}>{children}</Animated.View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: "hidden", flexGrow: 0 },
  row: { flexDirection: "row", alignSelf: "flex-start" },
});
