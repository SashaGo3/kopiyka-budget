import { useSyncExternalStore } from "react";
import { AppState, Appearance } from "react-native";
import { DEFAULT_THEME, SEASON_THEME, getMeta, inSeason, seasonStep, setMeta, themeOf, type ThemeId } from "@kopiyka/core";
import { db } from "@/db";
import { SCREENSHOT_BUILD } from "@/constants/features";
import { NAMED_COLORS, applyThemePalette } from "@/constants/theme";
import { onAfterWrite } from "@/store";
import { beginThemeTransition, endThemeTransition, getAppIcon, setAppIcon, setThemeAppearance, setThemeColors, setWindowBackground } from "@/lib/bridge";

export const THEME_META_KEY = "theme";
export const APPEARANCE_META_KEY = "appearance";
export type AppearanceChoice = "" | "light" | "dark";
const BEFORE_SEASON_META_KEY = "theme_before_season";
const SEASON_META_KEY = "theme_season";

function applySeason(): boolean {
  if (SCREENSHOT_BUILD) return false;
  try {
    const step = seasonStep({ theme: getMeta(db, THEME_META_KEY), before: getMeta(db, BEFORE_SEASON_META_KEY), applied: getMeta(db, SEASON_META_KEY) }, new Date());
    if (!step) return false;
    if (step.before !== null) setMeta(db, BEFORE_SEASON_META_KEY, step.before);
    if (step.applied) setMeta(db, SEASON_META_KEY, step.applied);
    setMeta(db, THEME_META_KEY, step.theme);
    return true;
  } catch { return false; }
}

async function dropSeasonIcon(): Promise<void> {
  if (inSeason(new Date())) return;
  const icon = await getAppIcon().catch(() => null);
  if (icon?.startsWith(`${SEASON_THEME}-`)) await setAppIcon(DEFAULT_THEME).catch(() => {});
}

applySeason();
void dropSeasonIcon();
AppState.addEventListener("change", (state) => {
  if (state !== "active") return;
  if (applySeason()) {
    (require("@/lib/widget") as typeof import("@/lib/widget")).writeWidgetSnapshot(); // eslint-disable-line @typescript-eslint/no-require-imports
    void reloadTheme();
  }
  void dropSeasonIcon();
});

let current: ThemeId = resolve();
applyThemePalette(current);
void setThemeColors(current, false);
applyWindowBackground(current);
let appearance: AppearanceChoice = resolveAppearance();
applyAppearance(appearance);
const listeners = new Set<() => void>();

function resolve(): ThemeId {
  let stored: string | null = null;
  try { stored = getMeta(db, THEME_META_KEY); } catch { }
  return themeOf(stored).id;
}

function resolveAppearance(): AppearanceChoice {
  let stored: string | null = null;
  try { stored = getMeta(db, APPEARANCE_META_KEY); } catch { }
  return stored === "light" || stored === "dark" ? stored : "";
}

onAfterWrite(() => { void reloadTheme(); reloadAppearance(); });

let switching: Promise<void> = Promise.resolve();

function applyAppearance(choice: AppearanceChoice): void {
  setThemeAppearance(choice);
  Appearance.setColorScheme(choice || "unspecified");
}

export function getAppearance(): AppearanceChoice { return appearance; }

function reloadAppearance(): void {
  const next = resolveAppearance();
  if (next === appearance) return;
  appearance = next;
  applyAppearance(next);
  for (const l of listeners) l();
}

export function switchAppearance(next: AppearanceChoice, at?: TapPoint): Promise<void> {
  const run = switching.catch(() => {}).then(() => appearanceOnce(next, at));
  switching = run;
  return run;
}

async function appearanceOnce(next: AppearanceChoice, at?: TapPoint): Promise<void> {
  if (next === appearance) return;
  await nextFrame();
  const covered = await beginThemeTransition(at);
  try {
    setMeta(db, APPEARANCE_META_KEY, next);
    reloadAppearance();
    await nextFrame(); await nextFrame();
  } finally {
    if (covered) await endThemeTransition(FADE_SECONDS);
  }
}

export function getTheme(): ThemeId { return current; }

export function setTheme(id: ThemeId): Promise<void> {
  if (themeOf(id).id === current) return Promise.resolve();
  setMeta(db, THEME_META_KEY, id);
  (require("@/lib/widget") as typeof import("@/lib/widget")).writeWidgetSnapshot(); // eslint-disable-line @typescript-eslint/no-require-imports
  return reloadTheme();
}

const FADE_SECONDS = 0.5;
export type TapPoint = { x: number; y: number };
const MOUNT_TIMEOUT_MS = 1500;
let mounted: (() => void) | null = null;

export function switchTheme(id: ThemeId, at?: TapPoint): Promise<void> {
  const run = switching.catch(() => {}).then(() => switchOnce(id, at));
  switching = run;
  return run;
}
async function switchOnce(id: ThemeId, at?: TapPoint): Promise<void> {
  if (themeOf(id).id === current) return;
  await nextFrame();
  const covered = await beginThemeTransition(at);
  try {
    if (NAMED_COLORS) {
      await setTheme(id);
      await nextFrame(); await nextFrame();
    } else {
      let mine: (() => void) | null = null;
      const painted = new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, MOUNT_TIMEOUT_MS);
        mine = () => { clearTimeout(timer); resolve(); };
        mounted = mine;
      });
      try { await setTheme(id); await painted; } finally { if (mounted === mine) mounted = null; }
    }
  } finally {
    if (covered) await endThemeTransition(FADE_SECONDS);
  }
}

export function themeMounted(): void {
  const done = mounted;
  if (!done) return;
  mounted = null;
  void nextFrame().then(nextFrame).then(done);
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function applyWindowBackground(id: ThemeId): void {
  const t = themeOf(id);
  setWindowBackground(t.light.bg, t.dark.bg);
}

export function reloadTheme(): Promise<void> {
  const next = resolve();
  if (next === current) return Promise.resolve();
  current = next;
  applyThemePalette(next);
  applyWindowBackground(next);
  const done = setThemeColors(next, true);
  for (const l of listeners) l();
  return done;
}

function subscribe(cb: () => void) { listeners.add(cb); return () => { listeners.delete(cb); }; }

export function useAppearance(): AppearanceChoice {
  return useSyncExternalStore(subscribe, getAppearance, getAppearance);
}

export function useTheme(): ThemeId {
  return useSyncExternalStore(subscribe, getTheme, getTheme);
}
