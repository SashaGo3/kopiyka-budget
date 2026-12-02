/**
 * Timing marks for profiling a Release build on a simulator: from a tab's press to the first frame
 * after its screen is focused, appended to `Documents/perf.log`. Only a build made with
 * EXPO_PUBLIC_PERF=1 records anything (Expo inlines the flag, so every other build drops it all).
 */
import { useCallback } from "react";
import { useFocusEffect } from "expo-router";
import { File, Paths } from "expo-file-system";

export const PERF = process.env.EXPO_PUBLIC_PERF === "1";

const g = globalThis as { __kpPerfTap?: { label: string; at: number } };
const lines: string[] = [];

/** A tap that is about to show a screen. */
export function perfStart(label: string) {
  if (PERF) { g.__kpPerfTap = { label, at: performance.now() }; write(`tap\t${label}\t@${g.__kpPerfTap.at.toFixed(0)}`); }
}

function write(line: string) {
  lines.push(line);
  try { new File(Paths.document, "perf.log").write(lines.join("\n") + "\n"); } catch { /* best effort */ }
}

/** On the screen: logs how long it took from the tap to the frame after it came into focus. */
export function usePerfScreen(name: string) {
  useFocusEffect(useCallback(() => {
    if (!PERF) return;
    const s = g.__kpPerfTap; g.__kpPerfTap = undefined;
    const at = performance.now();
    requestAnimationFrame(() => {
      const painted = performance.now();
      write(`${name}\t@${at.toFixed(0)}\tpaint@${painted.toFixed(0)}\t${s ? (painted - s.at).toFixed(0) : "-"}\tcommit:${s ? (at - s.at).toFixed(0) : "-"}\t${s?.label ?? "focus"}`);
    });
  }, [name]));
}

/**
 * Slow JS frames while a screen is focused: every gap between animation frames over 34 ms (two
 * frames missed at 60 Hz), written when the screen loses focus as `jank <screen> <count> <worst>`.
 */
export function usePerfJank(name: string) {
  useFocusEffect(useCallback(() => {
    if (!PERF) return;
    let last = performance.now(), slow = 0, worst = 0, frames = 0, id = 0;
    const tick = () => {
      const now = performance.now(), gap = now - last; last = now; frames++;
      if (gap > 34) { slow++; worst = Math.max(worst, gap); }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(id); write(`jank\t${name}\tslow:${slow}\tworst:${worst.toFixed(0)}\tframes:${frames}`); };
  }, [name]));
}
