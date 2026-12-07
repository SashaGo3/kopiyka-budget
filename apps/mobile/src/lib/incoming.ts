import { useSyncExternalStore } from "react";
import { animateNextLayout } from "./motion";

const SHOW_AFTER_MS = 250;
const MIN_SHOWN_MS = 600;
const GIVE_UP_MS = 30_000;

const active = new Map<string, ReturnType<typeof setTimeout>>();
let shown = false;
let shownAt = 0;
let showTimer: ReturnType<typeof setTimeout> | null = null;
let hideTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function emit(): void { for (const l of listeners) l(); }

function setShown(v: boolean): void {
  if (shown === v) return;
  animateNextLayout();
  shown = v;
  shownAt = v ? Date.now() : 0;
  emit();
}

function settle(immediately: boolean): void {
  if (active.size) return;
  if (showTimer) { clearTimeout(showTimer); showTimer = null; }
  if (!shown) return;
  if (hideTimer) clearTimeout(hideTimer);
  const left = immediately ? 0 : MIN_SHOWN_MS - (Date.now() - shownAt);
  if (left <= 0) { hideTimer = null; setShown(false); return; }
  hideTimer = setTimeout(() => { hideTimer = null; if (!active.size) setShown(false); }, left);
}

export function incomingStarted(token: string, startedAt = Date.now()): void {
  if (active.has(token)) return;
  const age = Math.max(0, Date.now() - startedAt);
  if (age >= GIVE_UP_MS) return;
  active.set(token, setTimeout(() => incomingEnded(token), GIVE_UP_MS - age));
  if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
  if (shown || showTimer) return;
  const wait = SHOW_AFTER_MS - age;
  if (wait <= 0) setShown(true);
  else showTimer = setTimeout(() => { showTimer = null; if (active.size) setShown(true); }, wait);
}

export function syncIncoming(readings: Record<string, number>): void {
  for (const token of [...active.keys()]) if (!(token in readings)) incomingEnded(token);
  for (const [token, startedAt] of Object.entries(readings)) incomingStarted(token, startedAt);
}

export function incomingEnded(token: string): void {
  const t = active.get(token);
  if (!t) return;
  clearTimeout(t);
  active.delete(token);
  settle(false);
}

export function incomingLanded(token: string | null): void {
  if (!token) return;
  const t = active.get(token);
  if (t) { clearTimeout(t); active.delete(token); }
  if (active.size) return;
  if (showTimer) { clearTimeout(showTimer); showTimer = null; }
  if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
  if (shown) { shown = false; shownAt = 0; emit(); }
  animateNextLayout();
}

function subscribe(cb: () => void): () => void { listeners.add(cb); return () => { listeners.delete(cb); }; }

export function useIncoming(): boolean {
  return useSyncExternalStore(subscribe, () => shown, () => false);
}
