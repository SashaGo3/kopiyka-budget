import { useEffect, useRef } from "react";

export type TabGesture = "double" | "long";

export const DOUBLE_TAP_MS = 450;
export const TAB_HOLD_MS = 420;

export interface LastTap { tab: string; at: number }

export function currentTabTap(down: boolean, last: LastTap | null, tab: string, now: number): { action: "expand" | "double" | "none"; last: LastTap | null } {
  if (down) return { action: "expand", last: null };
  if (last && last.tab === tab && now - last.at <= DOUBLE_TAP_MS) return { action: "double", last: null };
  return { action: "none", last: { tab, at: now } };
}

const handlers = new Map<string, () => void>();
const key = (tab: string, kind: TabGesture) => `${tab}:${kind}`;

export function hasTabGesture(tab: string, kind: TabGesture): boolean {
  return handlers.has(key(tab, kind));
}

export function fireTabGesture(tab: string, kind: TabGesture): boolean {
  const run = handlers.get(key(tab, kind));
  if (!run) return false;
  run();
  return true;
}

export function useTabGesture(tab: string, kind: TabGesture, run: (() => void) | null): void {
  const latest = useRef(run);
  useEffect(() => { latest.current = run; }, [run]);
  const on = !!run;
  useEffect(() => {
    if (!on) return;
    const k = key(tab, kind);
    const call = () => latest.current?.();
    handlers.set(k, call);
    return () => { if (handlers.get(k) === call) handlers.delete(k); };
  }, [tab, kind, on]);
}
