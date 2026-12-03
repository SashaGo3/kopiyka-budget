import { useState } from "react";
import { useWindowDimensions, type LayoutChangeEvent } from "react-native";
import { KEY_HEIGHT } from "@/components/Keypad";
import { useWindowInsets } from "@/constants/layout";

const KEY_MIN = 32;
const KEY_ROWS = 4.72;
const SHEET_GAP = 12;
const SHEET_CUSHION = 16;

export function useSheetFit(extra = 0, paused = false): { onLayout: (e: LayoutChangeEvent) => void; squeeze: number; keyHeight: number; tight: boolean } {
  const { height: windowHeight } = useWindowDimensions();
  const windowTop = useWindowInsets().top;
  const [squeeze, setSqueeze] = useState(0);
  const max = extra + Math.ceil((KEY_HEIGHT - KEY_MIN) * KEY_ROWS);
  const onLayout = (e: LayoutChangeEvent) => {
    if (paused) return;
    const over = e.nativeEvent.layout.height - (windowHeight - windowTop - SHEET_GAP - SHEET_CUSHION);
    const next = Math.min(max, Math.max(0, squeeze + over));
    if (over > 0 ? next > squeeze : next < squeeze - 8) setSqueeze(next);
  };
  const keyHeight = Math.max(KEY_MIN, KEY_HEIGHT - Math.ceil(Math.max(0, squeeze - extra) / KEY_ROWS));
  return { onLayout, squeeze, keyHeight, tight: squeeze > 0 };
}
