import { useCallback, useMemo, useReducer, useSyncExternalStore } from "react";
import { useFocusEffect } from "expo-router";
import { db } from "@/db";
import type { SqlDriver } from "@kopiyka/core";

let version = 0;
const listeners = new Set<() => void>();
const afterWrite = new Set<() => void>();

let uiScheduled = false, sideScheduled = false;
export const SIDE_EFFECT_DELAY_MS = 300;
export function notifyChange(): void {
  refreshQueries();
  if (!sideScheduled) { sideScheduled = true; setTimeout(() => { sideScheduled = false; for (const f of afterWrite) f(); }, SIDE_EFFECT_DELAY_MS); }
}

export function refreshQueries(): void {
  version++;
  if (!uiScheduled) { uiScheduled = true; setTimeout(() => { uiScheduled = false; for (const l of listeners) l(); }, 0); }
}

let writing = 0;
export function mutate<T>(fn: (db: SqlDriver) => T): T {
  writing++;
  try { return fn(db); } finally { writing--; if (writing === 0) notifyChange(); }
}

export function onAfterWrite(fn: () => void): () => void {
  afterWrite.add(fn);
  return () => { afterWrite.delete(fn); };
}

function subscribe(cb: () => void) { listeners.add(cb); return () => { listeners.delete(cb); }; }
function getVersion() { return version; }
export function dbVersion(): number { return version; }

export function useDbVersion(): number {
  return useSyncExternalStore(subscribe, getVersion, getVersion);
}

export function useQuery<T>(select: (db: SqlDriver) => T, deps: unknown[] = []): T {
  const v = useDbVersion();
  const key = JSON.stringify(deps);
  return useMemo(() => select(db), [v, key]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function useFreshOnFocus(): void {
  const seen = useDbVersion();
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useFocusEffect(useCallback(() => { if (version !== seen) refresh(); }, [seen]));
}
