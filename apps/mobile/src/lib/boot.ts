import { requireOptionalNativeModule } from "expo-modules-core";
import * as SplashScreen from "expo-splash-screen";

void SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({ fade: true, duration: 200 });
let splashUp = true;
export function coverPainted() {
  if (!splashUp) return;
  splashUp = false;
  requestAnimationFrame(() => SplashScreen.hide());
}

let revealed = false;
const revealListeners = new Set<() => void>();
function reveal() {
  coverPainted();
  if (revealed) return;
  revealed = true;
  for (const l of revealListeners) l();
  revealListeners.clear();
}
export function onReveal(l: () => void): () => void {
  if (revealed) { l(); return () => {}; }
  revealListeners.add(l);
  return () => { revealListeners.delete(l); };
}

let booted = false;
const listeners = new Set<() => void>();

export const isBooted = () => booted;

export function markBooted() {
  if (booted) return;
  booted = true;
  reveal();
  for (const l of listeners) l();
  listeners.clear();
  marks.budgetsPainted = Date.now();
  printTraceOnce();
}

let launchTarget = false;
export const markLaunchTarget = () => { launchTarget = true; };
export const launchHadTarget = () => launchTarget;

export function onBooted(l: () => void): () => void {
  if (booted) { l(); return () => {}; }
  listeners.add(l);
  return () => { listeners.delete(l); };
}

type Marks = { appCodeStart?: number; rootLayoutRender?: number; sheetPainted?: number; budgetsPainted?: number };
const marks: Marks = {};

function once(key: keyof Marks) {
  if (marks[key] === undefined) marks[key] = Date.now();
}

export const markAppCodeStart = () => once("appCodeStart");
export const markRootLayoutRender = () => once("rootLayoutRender");
export function markSheetPainted() {
  once("sheetPainted");
  reveal();
  printTraceOnce();
}

type NativeLaunch = { processStart: number; didFinishLaunching: number; jsStart: number };
let nativeLaunch: NativeLaunch | null | undefined;

function readNativeLaunch(): NativeLaunch | null {
  if (nativeLaunch !== undefined) return nativeLaunch;
  try {
    const m = requireOptionalNativeModule<{ launchTimestamps?: () => NativeLaunch }>("KPBridge");
    nativeLaunch = m?.launchTimestamps ? m.launchTimestamps() : null;
  } catch {
    nativeLaunch = null;
  }
  return nativeLaunch;
}

export type BootTraceRow = { label: string; atMs: number | null; deltaMs: number | null };

export function bootTrace(): BootTraceRow[] {
  const native = readNativeLaunch();
  const processStart = native?.processStart ?? null;
  const row = (label: string, atMs: number | null | undefined): BootTraceRow => ({
    label, atMs: atMs ?? null,
    deltaMs: processStart != null && atMs != null ? Math.round(atMs - processStart) : null,
  });
  return [
    row("Process start", processStart),
    row("Native ready", native?.didFinishLaunching),
    row("JS start", native?.jsStart),
    row("App code (_layout.tsx)", marks.appCodeStart),
    row("Root layout render", marks.rootLayoutRender),
    row("Log sheet painted", marks.sheetPainted),
    row("Budgets painted", marks.budgetsPainted),
  ];
}

let printed = false;
function printTraceOnce() {
  if (!__DEV__ || printed) return;
  printed = true;
  setTimeout(() => console.log("[boot] trace", bootTrace()), 30);
}
