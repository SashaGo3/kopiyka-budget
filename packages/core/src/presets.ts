import { LANGUAGES, SOURCE } from "@kopiyka/i18n/generated";
import type { SqlDriver } from "./db";
import type { Category } from "./models";
import { createCategory, listRows } from "./repo";
import { categoryTypes, suggestCategoryTypes, typeIsStated } from "./categoryTypes";
import { nameLooksIn, suggestName } from "./commonNames";
import { CATEGORY_PRESET, FORMER_PRESET_NAMES, presetDescription, presetKey, presetName } from "./presetData";

export { CATEGORY_PRESET, presetDescription, presetKey, presetName, type PresetCategory, type PresetFolder } from "./presetData";

const norm = (s: string) => s.trim().toLocaleLowerCase();

export function isPresetName(preset: string, name: string): boolean {
  const n = norm(name);
  if (FORMER_PRESET_NAMES[preset]?.some((f) => norm(f) === n)) return true;
  return LANGUAGES.some((l) => { const own = presetName(preset, l.code); return own !== null && norm(own) === n; });
}

function isPresetDescription(preset: string, d: string): boolean {
  const n = norm(d);
  return LANGUAGES.some((l) => { const own = presetDescription(preset, l.code); return own !== null && norm(own) === n; });
}

type Named = Pick<Category, "name"> & { preset?: string | null; names?: string | null };
type Described = Pick<Category, "description"> & { preset?: string | null };

export function categoryName(c: Named, lang: string): string {
  const own = categoryNames(c.names)[lang];
  if (own) return own;
  return autoName(c, lang);
}

export function categorySearchNames(c: Named): string[] {
  return [...new Set([c.name, ...Object.values(categoryNames(c.names)), ...LANGUAGES.map((l) => categoryName(c, l.code))])];
}

export function autoName(c: Named, lang: string): string {
  if (c.preset && isPresetName(c.preset, c.name)) return presetName(c.preset, lang) ?? c.name;
  if (!nameLooksIn(c.name, lang)) return suggestName(c.name, lang) ?? c.name;
  return c.name;
}

export function categoryNames(json: string | null | undefined): Record<string, string> {
  if (!json) return {};
  try {
    const v: unknown = JSON.parse(json);
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: Record<string, string> = {};
    for (const [k, n] of Object.entries(v)) if (typeof n === "string" && n.trim()) out[k] = n.trim();
    return out;
  } catch { return {}; }
}

export function namesToStore(names: Record<string, string>, c: Named): string | null {
  const out: Record<string, string> = {};
  for (const [k, n] of Object.entries(names)) { const v = n.trim(); if (v && v !== autoName(c, k)) out[k] = v; }
  return Object.keys(out).length ? JSON.stringify(out) : null;
}

export function categoryDescription(c: Described, lang: string): string | null {
  if (!c.preset || !c.description || !isPresetDescription(c.preset, c.description)) return c.description;
  return presetDescription(c.preset, lang) ?? c.description;
}

export function categoryMatchText(c: Described): string | null {
  if (!c.preset || !c.description || !isPresetDescription(c.preset, c.description)) return c.description;
  return LANGUAGES.map((l) => presetDescription(c.preset!, l.code)).filter(Boolean).join(", ");
}

export function presetCounts(): { folders: number; categories: number } {
  return { folders: CATEGORY_PRESET.length, categories: CATEGORY_PRESET.reduce((n, f) => n + f.categories.length, 0) };
}

export function seedCategories(db: SqlDriver, lang: string = SOURCE, only?: ReadonlySet<string>): { created: number; folders: Category[] } {
  const existing = listRows(db, "categories", "deleted=0");
  const find = (parent: string | null, preset: string) =>
    existing.find((c) => (c.parent_id ?? null) === parent && (c.preset === preset || isPresetName(preset, c.name)));
  let created = 0, sort = existing.length;
  const folders: Category[] = [];
  db.transaction(() => {
    for (const f of CATEGORY_PRESET) {
      const fk = presetKey(f.key);
      if (only && !f.categories.some((c) => only.has(presetKey(f.key, c.key)))) continue;
      let folder = find(null, fk);
      if (!folder) {
        folder = createCategory(db, { name: presetName(fk, lang)!, parent_id: null, icon: f.icon, color: f.color, kind: f.kind, sort: sort++, preset: fk });
        existing.push(folder); created++;
      }
      folders.push(folder);
      for (const c of f.categories) {
        const ck = presetKey(f.key, c.key);
        if (only && !only.has(ck)) continue;
        if (find(folder.id, ck)) continue;
        existing.push(createCategory(db, { name: presetName(ck, lang)!, parent_id: folder.id, icon: c.icon, color: f.color, kind: f.kind, sort: sort++, description: presetDescription(ck, lang), preset: ck }));
        created++;
      }
    }
  });
  return { created, folders };
}

export function missingPresets(db: SqlDriver): string[] {
  const cats = listRows(db, "categories", "deleted=0");
  const had = new Set<string>();
  const folders = new Set(cats.filter((c) => c.parent_id).map((c) => c.parent_id!));
  const byId = new Map(cats.map((c) => [c.id, c]));
  for (const c of cats) {
    if (c.preset) had.add(c.preset);
    if (folders.has(c.id)) continue;
    const said = categoryTypes(c);
    const ts = said.length || typeIsStated(c) ? said : suggestCategoryTypes(c.name, c.kind, c.parent_id ? byId.get(c.parent_id)?.name : null);
    for (const t of ts) had.add(t);
  }
  return CATEGORY_PRESET.flatMap((f) => f.categories.map((c) => presetKey(f.key, c.key))).filter((k) => !had.has(k));
}
