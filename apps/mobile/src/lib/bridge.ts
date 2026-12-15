import { requireOptionalNativeModule } from "expo-modules-core";
import { Platform } from "react-native";
import { DEFAULT_THEME } from "@kopiyka/core";

export interface ReceiptParse {
  merchant: string; total: number; currency: string | null; date: string | null;
  items: { name: string; price: number }[];
  category_id: string | null; category_name: string | null;
  summary: string;
  method: string;
  address?: string | null;
}

export interface NativeWrite { request: string; op: "addTransaction" | "delete" | "updatePlace" | "suggest" | "payee" | "payment" | "fillIn" | "approve" | "incoming"; [key: string]: unknown }

type Bridge = {
  reloadWidgets(): void; updateWatch(): Promise<string>; isWatchPaired(): boolean;
  launchLink?(): string | null;
  scanReceipt(uri: string): Promise<ReceiptParse>;
  readPhotoText?(uri: string): Promise<string[]>;
  canScanDocument?(): boolean;
  scanDocument?(): Promise<string | null>;
  understandReceipt?(lines: string[]): Promise<ReceiptParse>;
  sortReceiptItems?(names: string[], prices: number[], merchant: string): Promise<string[]>;
  claimDatabase(): void;
  incomingReadings?(): Record<string, number>;
  setLanguage(code: string): void;
  setAppIcon(id: string | null): Promise<void>;
  getAppIcon(): Promise<string | null>;
  beginThemeTransition(x: number | null, y: number | null): Promise<boolean>;
  endThemeTransition(duration: number): Promise<void>;
  setWindowBackground(light: string, dark: string): void;
  defineThemeColors(table: ThemeColorTable): boolean;
  setThemeColors(id: string): void;
  setThemeAppearance(appearance: string): void;
  signalThemeColors(): Promise<void>;
  finishNativeWrite(request: string, ok: boolean, error: string | null, reply: Record<string, unknown>): void;
  backgroundWorkDone(): void;
  scrollToTop?(): Promise<boolean>;
  snapshotView?(id: string): Promise<string | null>;
  snapshotPdf?(id: string, name: string): Promise<string | null>;
  snapshotWhole?(id: string): Promise<string | null>;
  addListener(event: "externalChange", cb: () => void): { remove(): void };
  addListener(event: "nativeWrite", cb: (w: NativeWrite) => void): { remove(): void };
};
const native = requireOptionalNativeModule<Bridge>("KPBridge");

export type ThemeColorTable = Record<string, Record<string, [string, string]>>;

export function defineThemeColors(table: ThemeColorTable): boolean {
  if (Platform.OS !== "ios" || typeof native?.defineThemeColors !== "function") return false;
  try { return native.defineThemeColors(table) === true; } catch { return false; }
}

export async function setThemeColors(id: string, signal: boolean): Promise<void> {
  if (Platform.OS !== "ios" || typeof native?.setThemeColors !== "function") return;
  try {
    native.setThemeColors(id);
    if (signal) await native.signalThemeColors();
  } catch { }
}

export function setThemeAppearance(appearance: string): void {
  if (Platform.OS !== "ios" || typeof native?.setThemeAppearance !== "function") return;
  try { native.setThemeAppearance(appearance); } catch { }
}

export async function scrollToTop(): Promise<boolean> {
  if (Platform.OS !== "ios" || typeof native?.scrollToTop !== "function") return false;
  try { return await native.scrollToTop(); } catch { return false; }
}

export async function snapshotWhole(id: string): Promise<string | null> {
  if (Platform.OS !== "ios" || typeof native?.snapshotWhole !== "function") return null;
  try { return await native.snapshotWhole(id); } catch { return null; }
}

export async function snapshotPdf(id: string, name: string): Promise<string | null> {
  if (Platform.OS !== "ios" || typeof native?.snapshotPdf !== "function") return null;
  try { return await native.snapshotPdf(id, name); } catch { return null; }
}

export async function snapshotView(id: string): Promise<string | null> {
  if (Platform.OS !== "ios" || typeof native?.snapshotView !== "function") return null;
  try { return await native.snapshotView(id); } catch { return null; }
}

export function setNativeLanguage(code: string): void {
  if (typeof native?.setLanguage === "function") { try { native.setLanguage(code); } catch { } }
}

export async function setAppIcon(themeId: string): Promise<void> {
  if (Platform.OS !== "ios" || typeof native?.setAppIcon !== "function") return;
  await native.setAppIcon(themeId === DEFAULT_THEME ? null : themeId);
}

export async function getAppIcon(): Promise<string> {
  if (Platform.OS !== "ios" || typeof native?.getAppIcon !== "function") return DEFAULT_THEME;
  try { return (await native.getAppIcon()) ?? DEFAULT_THEME; } catch { return DEFAULT_THEME; }
}

export async function beginThemeTransition(at?: { x: number; y: number }): Promise<boolean> {
  if (Platform.OS !== "ios" || typeof native?.beginThemeTransition !== "function") return false;
  try { return await native.beginThemeTransition(at?.x ?? null, at?.y ?? null); } catch { return false; }
}

export async function endThemeTransition(seconds = 0.35): Promise<void> {
  if (Platform.OS !== "ios" || typeof native?.endThemeTransition !== "function") return;
  try { await native.endThemeTransition(seconds); } catch { }
}

export function setWindowBackground(light: string, dark: string): void {
  if (Platform.OS !== "ios" || typeof native?.setWindowBackground !== "function") return;
  try { native.setWindowBackground(light, dark); } catch { }
}

export const KPBridge = {
  available: native != null,
  reloadWidgets: () => native?.reloadWidgets(),
  updateWatch: () => { void native?.updateWatch(); },
  isWatchPaired: () => native?.isWatchPaired() ?? false,
  launchLink: (): string | null => { try { return native?.launchLink?.() ?? null; } catch { return null; } },
  scanReceipt: (uri: string): Promise<ReceiptParse> => native ? native.scanReceipt(uri) : Promise.reject(new Error("Receipt scanning needs the native build")),
  canScanDocument: (): boolean => { try { return native?.canScanDocument?.() ?? false; } catch { return false; } },
  scanDocument: (): Promise<string | null> => native?.scanDocument ? native.scanDocument() : Promise.resolve(null),
  readPhotoText: (uri: string): Promise<string[]> => native?.readPhotoText ? native.readPhotoText(uri) : Promise.reject(new Error("Text recognition needs the native build")),
  understandReceipt: (lines: string[]): Promise<ReceiptParse | null> => native?.understandReceipt ? native.understandReceipt(lines) : Promise.resolve(null),
  sortReceiptItems: (names: string[], prices: number[], merchant: string): Promise<string[]> =>
    native?.sortReceiptItems ? native.sortReceiptItems(names, prices, merchant) : Promise.resolve(names.map(() => "")),
  onExternalChange(cb: () => void): () => void {
    if (!native) return () => {};
    const sub = native.addListener("externalChange", cb);
    return () => sub.remove();
  },
  claimDatabase: () => { if (typeof native?.claimDatabase === "function") native.claimDatabase(); },
  onNativeWrite(cb: (w: NativeWrite) => void): () => void {
    if (!native) return () => {};
    const sub = native.addListener("nativeWrite", cb);
    return () => sub.remove();
  },
  finishNativeWrite: (request: string, ok: boolean, error: string | null = null, reply: Record<string, unknown> = {}) => {
    if (typeof native?.finishNativeWrite === "function") native.finishNativeWrite(request, ok, error, reply);
  },
  incomingReadings: (): Record<string, number> => { try { return native?.incomingReadings?.() ?? {}; } catch { return {}; } },
  backgroundWorkDone: () => { if (typeof native?.backgroundWorkDone === "function") native.backgroundWorkDone(); },
};
