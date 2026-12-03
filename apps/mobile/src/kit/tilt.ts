import { useEffect } from "react";
import type { ViewStyle } from "react-native";
import { makeMutable, SensorType, useAnimatedReaction, useAnimatedSensor, useAnimatedStyle, useSharedValue } from "react-native-reanimated";

const LEAN = 2.5;
const SETTLE = 0.03;
const FULL = 0.25;

const lean = makeMutable({ x: 0, y: 0 });

export function TiltSource(): null {
  const { sensor } = useAnimatedSensor(SensorType.GRAVITY, { interval: 33 });
  const base = useSharedValue<{ x: number; y: number } | null>(null);
  useAnimatedReaction(() => {
    "worklet";
    return sensor.value;
  }, (g) => {
    "worklet";
    const scale = Math.abs(g.z) > 2 || Math.abs(g.y) > 2 || Math.abs(g.x) > 2 ? 9.81 : 1;
    const x = g.x / scale, y = g.y / scale;
    const b = base.value ?? { x, y };
    const nb = { x: b.x + (x - b.x) * SETTLE, y: b.y + (y - b.y) * SETTLE };
    base.value = nb;
    const clamp = (v: number) => {
      "worklet";
      return Math.max(-1, Math.min(1, v / FULL));
    };
    lean.value = { x: clamp(x - nb.x) * LEAN, y: -clamp(y - nb.y) * LEAN };
  });
  useEffect(() => () => { lean.value = { x: 0, y: 0 }; }, []);
  return null;
}

export function useTiltLean() {
  return useAnimatedStyle<ViewStyle>(() => {
    "worklet";
    return { transform: [{ translateX: lean.value.x }, { translateY: lean.value.y }] };
  });
}
