import { useCallback, useRef } from "react";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import { makeMutable, withTiming } from "react-native-reanimated";
import { reduceMotion } from "@/lib/motion";

export const TAB_SWITCH_MS = 220;
export const TAB_SHIFT = 16;

export const tabBarDown = makeMutable(0);

let down = false;

export function isTabBarDown(): boolean {
  return down;
}

export function setTabBarDown(next: boolean, reduced: boolean = reduceMotion()): void {
  if (next === down) return;
  down = next;
  tabBarDown.value = reduced ? (next ? 1 : 0) : withTiming(next ? 1 : 0, { duration: 220 });
}

export function scrollDirection(y: number, last: number, max: number): boolean | null {
  if (y <= 0) return false;
  if (y > max) return null;
  if (y - last > 6) return true;
  if (y - last < -6) return false;
  return null;
}

export function useTabBarScroll(): (e: NativeSyntheticEvent<NativeScrollEvent>) => void {
  const last = useRef(0);
  return useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    const max = Math.max(0, e.nativeEvent.contentSize.height - e.nativeEvent.layoutMeasurement.height);
    const dir = scrollDirection(y, last.current, max);
    last.current = y;
    if (dir !== null) setTabBarDown(dir);
  }, []);
}
