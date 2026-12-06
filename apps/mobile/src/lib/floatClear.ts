import { useEffect, useState } from "react";

const GAP = 8;
const held = new Map<number, number>();
const listeners = new Set<() => void>();
let seq = 0;
const emit = () => { for (const l of listeners) l(); };

export function toastBottom(base: number, holds: number[]): number {
  return Math.max(base, ...holds.map((h) => h + GAP));
}

export function clearances(): number[] {
  return [...held.values()];
}

export function holdClearance(px: number): () => void {
  const id = ++seq;
  held.set(id, px);
  emit();
  return () => { if (held.delete(id)) emit(); };
}

export function useHoldClearance(px: number | null): void {
  useEffect(() => (px == null ? undefined : holdClearance(px)), [px]);
}

export function useClearances(): number[] {
  const [list, setList] = useState(clearances);
  useEffect(() => {
    const l = () => setList(clearances());
    listeners.add(l);
    l();
    return () => { listeners.delete(l); };
  }, []);
  return list;
}
