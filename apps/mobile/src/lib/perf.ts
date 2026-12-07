import { useCallback } from "react";
import { useFocusEffect } from "expo-router";
import { File, Paths } from "expo-file-system";

export const PERF = process.env.EXPO_PUBLIC_PERF === "1";

const g = globalThis as { __kpPerfTap?: { label: string; at: number } };
const lines: string[] = [];

export function perfStart(label: string) {
  if (PERF) { g.__kpPerfTap = { label, at: performance.now() }; write(`tap\t${label}\t@${g.__kpPerfTap.at.toFixed(0)}`); }
}

function write(line: string) {
  lines.push(line);
  try { new File(Paths.document, "perf.log").write(lines.join("\n") + "\n"); } catch { }
}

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
