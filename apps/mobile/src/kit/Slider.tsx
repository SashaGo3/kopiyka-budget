import { memo, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import Reanimated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import * as Haptics from "expo-haptics";
import { C, Extrude, R, themed } from "@/constants/theme";
import { offsetOf, snapValue, valueAt } from "./controlsModel";

const THUMB = 28;
const TRACK = 8;

/**
 * The kit's slider, in place of SwiftUI's: a recessed track filling with the accent, and a raised
 * round thumb like every other control. The thumb follows the finger on the UI thread (a pan gesture
 * and a transform); only a value that changed crosses to JS, with a tick. A tap on the track jumps
 * there. VoiceOver adjusts it a step at a time (`adjustable`, swipe up and down).
 */
export const Slider = memo(function Slider({ value, min, max, step, onChange, onCommit, accessibilityLabel, accessibilityValueText }: {
  value: number; min: number; max: number; step: number;
  /** Every step the thumb lands on while moving. */
  onChange: (v: number) => void;
  /** Once, when the finger lifts on a value different from where it started. */
  onCommit?: (v: number) => void;
  accessibilityLabel: string; accessibilityValueText?: string;
}) {
  const [width, setWidth] = useState(0);
  const w = useSharedValue(0);
  const x = useSharedValue(0);
  const dragging = useSharedValue(false);
  const last = useRef(value);
  const start = useRef(value);
  useEffect(() => { if (!dragging.value) { x.value = offsetOf(value, width, min, max); last.current = value; } }, [value, width, min, max, x, dragging]);

  const land = (v: number) => { if (v !== last.current) { last.current = v; void Haptics.selectionAsync(); onChange(v); } };
  const begin = () => { start.current = last.current; };
  const end = () => { if (last.current !== start.current) onCommit?.(last.current); };

  // Horizontal drags only: a vertical one is the screen scrolling past, and is let go to it.
  const pan = Gesture.Pan().activeOffsetX([-4, 4]).failOffsetY([-10, 10])
    .onStart((e) => {
      dragging.value = true; x.value = Math.min(w.value, Math.max(0, e.x - THUMB / 2));
      scheduleOnRN(begin);
      scheduleOnRN(land, valueAt(x.value, w.value, min, max, step));
    })
    .onUpdate((e) => {
      x.value = Math.min(w.value, Math.max(0, e.x - THUMB / 2));
      scheduleOnRN(land, valueAt(x.value, w.value, min, max, step));
    })
    .onFinalize((_e, ok) => {
      if (!ok) return;
      x.value = offsetOf(valueAt(x.value, w.value, min, max, step), w.value, min, max);   // settle on the step
      dragging.value = false;
      scheduleOnRN(end);
    });
  // A tap on the track jumps there.
  const tap = Gesture.Tap().onEnd((e) => {
    const v = valueAt(Math.min(w.value, Math.max(0, e.x - THUMB / 2)), w.value, min, max, step);
    x.value = offsetOf(v, w.value, min, max);
    scheduleOnRN(begin);
    scheduleOnRN(land, v);
    scheduleOnRN(end);
  });
  const gesture = Gesture.Race(pan, tap);

  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  // A full-length fill slid in from the left (a transform), never a width that re-lays out the track every frame.
  const fill = useAnimatedStyle(() => ({ width: w.value + TRACK, transform: [{ translateX: x.value - w.value }] }));
  const adjust = (dir: 1 | -1) => { const v = snapValue(value + dir * step, min, max, step); if (v !== value) { onChange(v); onCommit?.(v); } };

  return (
    <GestureHandlerRootView style={styles.root}>
      <GestureDetector gesture={gesture}>
        <View style={styles.hit} onLayout={(e) => { const tw = Math.max(0, e.nativeEvent.layout.width - THUMB); setWidth(tw); w.value = tw; }}
          accessible accessibilityRole="adjustable" accessibilityLabel={accessibilityLabel}
          accessibilityValue={{ min, max, now: value, text: accessibilityValueText }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={(e) => adjust(e.nativeEvent.actionName === "increment" ? 1 : -1)}>
          <View style={styles.track}>
            <Reanimated.View style={[styles.fill, fill]} />
          </View>
          <Reanimated.View style={[styles.thumbWrap, thumb]} pointerEvents="none">
            <View style={styles.thumbUnder} />
            <View style={styles.thumb} />
          </Reanimated.View>
        </View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
});

const E = Extrude.control;
const styles = themed(() => StyleSheet.create({
  root: { alignSelf: "stretch" },
  hit: { height: 44, justifyContent: "center" },
  track: { marginHorizontal: THUMB / 2 - TRACK / 2, height: TRACK, borderRadius: R.pill, backgroundColor: C.fill2, overflow: "hidden" },
  fill: { height: TRACK, borderRadius: R.pill, backgroundColor: C.tint },
  thumbWrap: { position: "absolute", left: 0, width: THUMB, height: THUMB },
  thumbUnder: { position: "absolute", left: E.x / 2, top: E.y / 2, width: THUMB, height: THUMB, borderRadius: THUMB / 2, backgroundColor: C.edge },
  thumb: { width: THUMB, height: THUMB, borderRadius: THUMB / 2, backgroundColor: C.card, borderWidth: StyleSheet.hairlineWidth, borderColor: C.line },
}));
