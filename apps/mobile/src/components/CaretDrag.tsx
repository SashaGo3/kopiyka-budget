import type { ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import * as Haptics from "expo-haptics";
import { applyKey } from "@kopiyka/core";
import { caretSide } from "@/lib/typedAmount";

const STEP = 28;
const SWALLOW_MS = 400;
let draggedAt = 0;

function markDrag(): void {
  draggedAt = Date.now();
}

export function justDragged(): boolean {
  return Date.now() - draggedAt < SWALLOW_MS;
}

export function CaretDrag({ expr, onExpr, whole, onWhole, style, children }: { expr: string; onExpr: (next: string) => void; whole: boolean; onWhole: (whole: boolean) => void; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const move = (dx: number) => {
    const next = caretSide(expr, whole, dx, STEP);
    if (!next) return;
    if (next.addPoint) onExpr(applyKey(expr, "."));
    onWhole(next.whole);
    void Haptics.selectionAsync();
  };
  const pan = Gesture.Pan().runOnJS(true).activeOffsetX([-10, 10]).failOffsetY([-14, 14])
    .onUpdate((e) => { markDrag(); move(e.translationX); })
    .onEnd(markDrag);
  return <GestureHandlerRootView style={styles.root}><GestureDetector gesture={pan}><View collapsable={false} style={style}>{children}</View></GestureDetector></GestureHandlerRootView>;
}

const styles = StyleSheet.create({ root: { flex: 0, maxWidth: "100%" } });
