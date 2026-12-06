import { useMemo, useState, type ReactNode } from "react";
import { type LayoutChangeEvent } from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import * as Haptics from "expo-haptics";
import { pageAfterSwipe } from "@/kit/pageSwipe";

export function SwipeStep({ onStep, children }: { onStep: (dir: 1 | -1) => void; children: ReactNode }) {
  const [width, setWidth] = useState(0);
  const pan = useMemo(() => {
    const step = (dir: number) => { if (dir) { void Haptics.selectionAsync(); onStep(dir > 0 ? 1 : -1); } };
    return Gesture.Pan().activeOffsetX([-16, 16]).failOffsetY([-14, 14])
      .onEnd((e) => { scheduleOnRN(step, pageAfterSwipe(1, 3, e.translationX, e.velocityX, width) - 1); });
  }, [width, onStep]);
  return (
    <GestureHandlerRootView onLayout={(e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width))}>
      <GestureDetector gesture={pan}>{children}</GestureDetector>
    </GestureHandlerRootView>
  );
}
