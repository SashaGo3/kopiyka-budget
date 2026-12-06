import { useState } from "react";
import { KEY_HEIGHT } from "@/components/Keypad";
import { useSheetRoom } from "@/constants/layout";

const KEY_MIN = 32;
const KEY_ROWS = 4.72;
const SHEET_CUSHION = 16;

export function useSheetFit(extra = 0, paused = false): { onHeight: (height: number) => void; squeeze: number; keyHeight: number; tight: boolean } {
  const room = useSheetRoom();
  const [squeeze, setSqueeze] = useState(0);
  const max = extra + Math.ceil((KEY_HEIGHT - KEY_MIN) * KEY_ROWS);
  const onHeight = (height: number) => {
    if (paused) return;
    const over = height - (room - SHEET_CUSHION);
    const next = Math.min(max, Math.max(0, squeeze + over));
    if (over > 0 ? next > squeeze : next < squeeze - 8) setSqueeze(next);
  };
  const keyHeight = Math.max(KEY_MIN, KEY_HEIGHT - Math.ceil(Math.max(0, squeeze - extra) / KEY_ROWS));
  return { onHeight, squeeze, keyHeight, tight: squeeze > 0 };
}
