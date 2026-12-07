import { useSyncExternalStore } from "react";
import { Directory, File, Paths } from "expo-file-system";
import { KPBridge, type ReceiptParse } from "@/lib/bridge";

export type PhotoReading = {
  status: "reading" | "text" | "items" | "done" | "failed";
  lines: string[];
  parse: ReceiptParse | null;
  cats: (string | null)[];
};

const VERSION = 6;
const IDLE: PhotoReading = { status: "reading", lines: [], parse: null, cats: [] };
const state = new Map<string, PhotoReading>();
const listeners = new Map<string, Set<() => void>>();
const running = new Set<string>();

const keyOf = (uri: string) => decodeURIComponent(uri.split("?")[0]!.split("/").pop() ?? uri);
const cacheDir = () => new Directory(Paths.cache, "photo-text");
const cacheFile = (key: string) => new File(cacheDir(), `${key}.json`);

function publish(key: string, next: PhotoReading) {
  state.set(key, next);
  listeners.get(key)?.forEach((l) => l());
}

function fromDisk(key: string): PhotoReading | null {
  try {
    const f = cacheFile(key);
    if (!f.exists) return null;
    const v = JSON.parse(f.textSync()) as PhotoReading & { v?: number };
    return v.v === VERSION && v.status === "done" ? { status: "done", lines: v.lines, parse: v.parse, cats: v.cats } : null;
  } catch { return null; }
}

function toDisk(key: string, r: PhotoReading) {
  try {
    const d = cacheDir();
    if (!d.exists) d.create();
    cacheFile(key).write(JSON.stringify({ v: VERSION, ...r }));
  } catch { }
}

export function readPhoto(uri: string | null | undefined): void {
  if (!uri) return;
  const key = keyOf(uri);
  const known = state.get(key);
  if (running.has(key) || known?.status === "done" || known?.status === "failed") return;
  const cached = fromDisk(key);
  if (cached) { publish(key, cached); return; }
  running.add(key);
  void (async () => {
    let r: PhotoReading = { ...IDLE };
    try {
      const lines = (await KPBridge.readPhotoText(uri)).filter((l) => l.trim());
      r = { ...r, status: lines.length ? "text" : "done", lines };
      publish(key, r);
      if (!lines.length) { toDisk(key, r); return; }
      const parse = await KPBridge.understandReceipt(lines).catch(() => null);
      const items = parse?.items.filter((i) => i.name && i.price > 0) ?? [];
      r = { ...r, status: items.length ? "items" : "done", parse: parse ? { ...parse, items } : null };
      publish(key, r);
      if (items.length) {
        const ids = await KPBridge.sortReceiptItems(items.map((i) => i.name), items.map((i) => i.price), parse?.merchant ?? "").catch(() => []);
        r = { ...r, status: "done", cats: items.map((_, i) => ids[i] || null) };
        publish(key, r);
      }
      toDisk(key, r);
    } catch {
      publish(key, r.lines.length ? { ...r, status: "done" } : { ...r, status: "failed" });
    } finally { running.delete(key); }
  })();
}

export function rereadPhoto(uri: string | null | undefined): void {
  if (!uri) return;
  const key = keyOf(uri);
  if (running.has(key)) return;
  try { const f = cacheFile(key); if (f.exists) f.delete(); } catch { }
  publish(key, { ...IDLE });
  readPhoto(uri);
}

export function usePhotoReading(uri: string | null | undefined): PhotoReading {
  const key = uri ? keyOf(uri) : "";
  return useSyncExternalStore(
    (cb) => {
      if (!key) return () => {};
      let set = listeners.get(key);
      if (!set) listeners.set(key, (set = new Set()));
      set.add(cb);
      readPhoto(uri);
      return () => { set.delete(cb); };
    },
    () => (key ? state.get(key) ?? IDLE : IDLE),
  );
}
