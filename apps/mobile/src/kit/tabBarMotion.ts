import { useCallback, useRef } from "react";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import { makeMutable, withTiming } from "react-native-reanimated";
import { reduceMotion } from "@/lib/motion";

/**
 * How far the tab bar has shrunk out of the way: 0 full, 1 minimised. One value for the whole app,
 * written as a list scrolls (`useTabBarScroll`, and `useScrollHide` in components/BottomBar.tsx) and
 * read on the UI thread by `TabBar`, so a scroll that minimises it re-renders nothing in React — the
 * native tab bar's `minimizeBehavior="onScrollDown"`, drawn by us.
 */
export const tabBarDown = makeMutable(0);

// The last answer given, so a scroll that keeps going one way does not restart the animation on
// every frame (which held it at its start for as long as the finger moved).
let down = false;

export function setTabBarDown(next: boolean, reduced: boolean = reduceMotion()): void {
  if (next === down) return;
  down = next;
  tabBarDown.value = reduced ? (next ? 1 : 0) : withTiming(next ? 1 : 0, { duration: 220 });
}

/** Which way a scroll went, past a few points of jitter: down to shrink, up (or the top) to restore, null for no change. */
export function scrollDirection(y: number, last: number, max: number): boolean | null {
  if (y <= 0) return false;
  if (y > max) return null;            // bouncing at the bottom changes nothing
  if (y - last > 6) return true;
  if (y - last < -6) return false;
  return null;
}

/**
 * For a tab's list that has no floating buttons of its own: shrink the tab bar while scrolling down
 * and bring it back on the way up. Attach `onScroll` (scrollEventThrottle 16).
 */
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
