import { useRef } from "react";
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollView } from "react-native";

const offsets = new Map<string, number>();
const SETTLE_MS = 800;

export function useKeptScroll(slot: string) {
  const ref = useRef<ScrollView>(null);
  const pending = useRef<number | null>(offsets.get(slot) ?? null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settle = () => { pending.current = null; if (timer.current) clearTimeout(timer.current); };
  return {
    ref,
    scrollEventThrottle: 32,
    onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => { if (pending.current === null) offsets.set(slot, e.nativeEvent.contentOffset.y); },
    onScrollBeginDrag: settle,
    onContentSizeChange: () => {
      const y = pending.current;
      if (y === null) return;
      ref.current?.scrollTo({ y, animated: false });
      timer.current ??= setTimeout(settle, SETTLE_MS);
    },
  };
}
