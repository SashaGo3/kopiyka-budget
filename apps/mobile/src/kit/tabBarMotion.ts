import { makeMutable, withTiming } from "react-native-reanimated";

/**
 * How far the tab bar has shrunk out of the way: 0 full, 1 minimised. One value for the whole app,
 * written by `useScrollHide` (components/BottomBar.tsx) as a list scrolls and read on the UI thread by
 * `TabBar`, so a scroll that minimises it re-renders nothing in React — the native tab bar's
 * `minimizeBehavior="onScrollDown"`, drawn by us.
 */
export const tabBarDown = makeMutable(0);

export function setTabBarDown(down: boolean, reduced: boolean): void {
  tabBarDown.value = reduced ? (down ? 1 : 0) : withTiming(down ? 1 : 0, { duration: 220 });
}
