import { Fragment, useSyncExternalStore, type ReactNode } from "react";
import { getMeta, setMeta, setNumberFormat } from "@kopiyka/core";
import { createTranslator, type Segment, type Vars } from "@kopiyka/i18n";
import { catalog, LANGUAGES, SOURCE, type LanguageCode, type MessageKey, type Messages } from "@kopiyka/i18n/generated";
import { db } from "@/db";
import { deviceLocales } from "@/lib/device";
import { setNativeLanguage } from "@/lib/bridge";
import { onAfterWrite } from "@/store";

export { LANGUAGES, type LanguageCode, type MessageKey };

export const LANGUAGE_META_KEY = "language";

const translator = createTranslator({
  source: SOURCE,
  catalog,
  onMissing: __DEV__ ? (key, lang) => { if (lang !== SOURCE) console.warn(`[i18n] ${lang} has no "${key}"`); } : undefined,
});

let current: LanguageCode = SOURCE as LanguageCode;
let following = true;
const listeners = new Set<() => void>();

const known = (code: string | null | undefined): code is LanguageCode => LANGUAGES.some((l) => l.code === code);

export function deviceLanguage(): LanguageCode {
  for (const tag of deviceLocales().languages) {
    const base = tag.replace(/_/g, "-").split("-")[0]?.toLowerCase();
    if (known(base)) return base;
  }
  return SOURCE as LanguageCode;
}

function apply(next: LanguageCode) {
  current = next;
  setNumberFormat(next === "en" ? { decimal: ".", grouping: " " } : { decimal: ",", grouping: " " });
  setNativeLanguage(next);
}

function resolve(): { following: boolean; lang: LanguageCode } {
  let stored: string | null = null;
  try { stored = getMeta(db, LANGUAGE_META_KEY); } catch { }
  return known(stored) ? { following: false, lang: stored } : { following: true, lang: deviceLanguage() };
}

{ const r = resolve(); following = r.following; apply(r.lang); }
onAfterWrite(() => reloadLanguage());

export function getLanguage(): LanguageCode { return current; }
export function getLocale(): string { return LANGUAGES.find((l) => l.code === current)?.locale ?? "en-GB"; }
export function isFollowingDevice(): boolean { return following; }

export function setLanguage(code: LanguageCode | null): void {
  setMeta(db, LANGUAGE_META_KEY, code ?? "");
  reloadLanguage();
}

export function reloadLanguage(): void {
  const r = resolve();
  following = r.following;
  if (r.lang === current) return;
  apply(r.lang);
  for (const l of listeners) l();
}

function subscribe(cb: () => void) { listeners.add(cb); return () => { listeners.delete(cb); }; }

export function useLanguage(): LanguageCode {
  return useSyncExternalStore(subscribe, getLanguage, getLanguage);
}

type VarsOf<K extends MessageKey> = Messages[K] extends undefined ? [] : [vars: Messages[K]];

export function t<K extends MessageKey>(key: K, ...vars: VarsOf<K>): string {
  return translator.string(current, key, vars[0] as Vars | undefined);
}

export function tIn<K extends MessageKey>(lang: string, key: K, ...vars: VarsOf<K>): string {
  return translator.string(lang, key, vars[0] as Vars | undefined);
}

export function Trans<K extends MessageKey>({ k, vars, tags = {} }: { k: K; vars?: Messages[K]; tags?: Record<string, (children: ReactNode) => ReactNode> }) {
  const render = (parts: Segment[]): ReactNode[] => parts.map((p, i) =>
    typeof p === "string" ? <Fragment key={i}>{p}</Fragment>
      : <Fragment key={i}>{(tags[p.tag] ?? ((c: ReactNode) => c))(render(p.children))}</Fragment>);
  return <>{render(translator.parts(current, k, vars as Vars | undefined))}</>;
}
