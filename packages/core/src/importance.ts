import type { SqlDriver } from "./db";
import type { Category, Importance } from "./models";
import { archivedCategoryIds, getRow, listRows, save } from "./repo";

export const IMPORTANCE_NAME: Record<Importance, string> = { 0: "Not set", 1: "Low", 2: "Medium", 3: "High" };

export function markableCategories(db: SqlDriver): Category[] {
  const all = listRows(db, "categories", "deleted=0", [], "sort, name") as Category[];
  const retired = archivedCategoryIds(all);
  return all.filter((c) => c.kind === "expense" && !retired.has(c.id));
}

function kidsByParent(cats: Category[]): Map<string, Category[]> {
  const out = new Map<string, Category[]>();
  for (const c of cats) {
    if (!c.parent_id) continue;
    const list = out.get(c.parent_id);
    if (list) list.push(c); else out.set(c.parent_id, [c]);
  }
  return out;
}

export function markableLeaves(cats: Category[]): Category[] {
  const kids = kidsByParent(cats);
  return cats.filter((c) => !kids.get(c.id)?.length);
}

export function coveredCategoryIds(cats: Category[], ids: string[]): Set<string> {
  const kids = kidsByParent(cats);
  const out = new Set<string>();
  for (const id of ids) {
    const inside = kids.get(id);
    if (inside?.length) for (const k of inside) out.add(k.id);
    else out.add(id);
  }
  return out;
}

export function importanceMarks(cats: Category[], high: string[], low: string[]): Map<string, Importance> {
  const kids = kidsByParent(cats);
  const isHigh = coveredCategoryIds(cats, high);
  const isLow = coveredCategoryIds(cats, low);
  const leafLevel = (id: string): Importance => (isHigh.has(id) ? 3 : isLow.has(id) ? 1 : 2);
  const here = new Set(cats.map((c) => c.id));
  const out = new Map<string, Importance>();
  for (const c of cats) {
    const inside = kids.get(c.id);
    if (!inside?.length) { if (!c.parent_id || !here.has(c.parent_id)) out.set(c.id, leafLevel(c.id)); continue; }
    const levels = inside.map((k) => leafLevel(k.id));
    const agreed = levels.every((l) => l === levels[0]);
    out.set(c.id, agreed ? levels[0]! : 0);
    for (const k of inside) out.set(k.id, agreed ? 0 : leafLevel(k.id));
  }
  return out;
}

export function categoryImportance(cats: { id: string; parent_id: string | null; importance: Importance }[]): Map<string, Importance> {
  const byId = new Map(cats.map((c) => [c.id, c]));
  const out = new Map<string, Importance>();
  for (const c of cats) {
    let level = c.importance;
    for (let up = c.parent_id, guard = 0; !level && up && guard < 8; guard++) {
      const parent = byId.get(up);
      if (!parent) break;
      level = parent.importance;
      up = parent.parent_id;
    }
    out.set(c.id, level);
  }
  return out;
}

export function unmarkedCount(cats: Category[]): number {
  const level = categoryImportance(cats);
  return markableLeaves(cats).filter((c) => !level.get(c.id)).length;
}

export function importanceAffected(db: SqlDriver, marks: Map<string, Importance>): { row: Category; to: Importance }[] {
  const out: { row: Category; to: Importance }[] = [];
  for (const [id, to] of marks) {
    const row = getRow(db, "categories", id) as Category | undefined;
    if (!row || row.deleted || row.importance === to) continue;
    out.push({ row, to });
  }
  return out;
}

export function applyImportance(db: SqlDriver, marks: Map<string, Importance>): number {
  const affected = importanceAffected(db, marks);
  if (!affected.length) return 0;
  return db.transaction(() => {
    for (const { row, to } of affected) save(db, "categories", { ...row, importance: to });
    return affected.length;
  });
}
