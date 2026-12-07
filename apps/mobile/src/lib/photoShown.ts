import { useSyncExternalStore } from "react";
import { router } from "expo-router";

export const READ_SHEET_LOW = 0.22;
export const READ_SHEET_DETENTS = [READ_SHEET_LOW, 0.5, 0.92];

let uri: string | null = null;
let sheetUp = false;
const listeners = new Set<() => void>();

export function openPhoto(first: string): void { uri = first; sheetUp = false; }

export function showPhoto(next: string): void {
  if (next === uri) return;
  uri = next;
  for (const l of listeners) l();
}

export function useShownPhoto(fallback: string): string {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => uri ?? fallback);
}

export function setReadSheetUp(up: boolean): void { sheetUp = up; }

export function closePhotoViewer(): void {
  const up = sheetUp;
  sheetUp = false;
  uri = null;
  if (up) router.dismiss(2); else router.back();
}
