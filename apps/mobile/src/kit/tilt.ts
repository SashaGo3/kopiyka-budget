import { useEffect } from "react";
import type { ViewStyle } from "react-native";
import { makeMutable, SensorType, useAnimatedReaction, useAnimatedSensor, useAnimatedStyle, useSharedValue } from "react-native-reanimated";

/** How far, in points, an extrusion leans at most when the phone is tilted. */
const LEAN = 2.5;
/** How fast the rest position follows the phone: a held tilt eases back to the usual shadow. */
const SETTLE = 0.03;
/** A tilt of this much gravity (in g) leans the whole way. */
const FULL = 0.25;

/** The lean every tilting extrusion reads. Written only while a `TiltSource` is mounted. */
const lean = makeMutable({ x: 0, y: 0 });

/**
 * The one gravity sensor behind the tilt effect. The tab bar mounts it while it is on screen and
 * Reduce Motion is off; unmounted, the sensor stops and everything stands at rest.
 */
export function TiltSource(): null {
  const { sensor } = useAnimatedSensor(SensorType.GRAVITY, { interval: 33 });
  const base = useSharedValue<{ x: number; y: number } | null>(null);
  // Marked by hand: in a .ts file outside a component body the plugin did not make these worklets,
  // and the UI thread calling back into JS aborted the app at launch (2026-12-03).
  useAnimatedReaction(() => {
    "worklet";
    return sensor.value;
  }, (g) => {
    "worklet";
    // Gravity in g whatever the platform reports it in.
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

/**
 * A small stereo effect for the few raised things that float over everything (the tab bar, Log):
 * tilting the phone leans their extrusion a couple of points, and holding it still lets it ease back
 * (2026-12-03). A transform on the UI thread, so nothing re-renders.
 */
export function useTiltLean() {
  return useAnimatedStyle<ViewStyle>(() => {
    "worklet";
    return { transform: [{ translateX: lean.value.x }, { translateY: lean.value.y }] };
  });
}
