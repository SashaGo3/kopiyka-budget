import { router, type Href } from "expo-router";

export const DISMISS_MS = 450;

export function closeThenPush(href: Href): void {
  router.back();
  setTimeout(() => router.push(href), DISMISS_MS);
}

export function dismissTo(href: Href): void {
  if (router.canDismiss()) { router.dismissTo(href); return; }
  router.back();
  setTimeout(() => router.push(href), DISMISS_MS);
}

const opened = new Map<string, number>();

export function openOnce(id: string, open: () => void, windowMs = 1500): boolean {
  const now = Date.now();
  const last = opened.get(id);
  if (last !== undefined && now - last < windowMs) return false;
  opened.set(id, now);
  open();
  return true;
}

export function freshNonce(): string { return String(Date.now()); }
