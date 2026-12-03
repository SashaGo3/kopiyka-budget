import { AccessibilityInfo, LayoutAnimation } from "react-native";

let reduced = false;
void AccessibilityInfo.isReduceMotionEnabled().then((v) => { reduced = v; }).catch(() => {});
AccessibilityInfo.addEventListener("reduceMotionChanged", (v) => { reduced = v; });

export function reduceMotion(): boolean { return reduced; }

export function animateNextLayout(): void {
  if (!reduced) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
}
