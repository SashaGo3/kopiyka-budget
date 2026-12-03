import type { SqlDriver } from "./db";
import type { Transaction } from "./models";
import { getRow, jsonIds, listRows, save } from "./repo";

export type BulkChange =
  | { kind: "category"; category_id: string | null }
  | { kind: "tags"; add: string[]; drop: string[] }
  | { kind: "date"; day: string }
  | { kind: "note"; text: string; mode: "replace" | "append" }
  | { kind: "confirm" };

export function bulkPatch(t: Transaction, change: BulkChange): Partial<Transaction> {
  switch (change.kind) {
    case "category":
      return t.category_id === change.category_id ? {} : { category_id: change.category_id };
    case "tags": {
      const had = jsonIds(t.tag_ids);
      const kept = had.filter((id) => !change.drop.includes(id));
      const ids = [...kept, ...change.add.filter((id) => !kept.includes(id))];
      return same(had, ids) ? {} : { tag_ids: JSON.stringify(ids) };
    }
    case "date": {
      const moved = change.day + t.date.slice(10);
      return moved === t.date ? {} : { date: moved };
    }
    case "note": {
      const notes = noteAfter(t.notes, change);
      return notes === t.notes ? {} : { notes };
    }
    case "confirm":
      return t.pending ? { pending: 0 } : {};
  }
}

export function noteAfter(notes: string | null, change: { text: string; mode: "replace" | "append" }): string | null {
  const text = change.text.trim();
  if (change.mode === "replace") return text || null;
  const had = notes?.trim();
  if (!had) return text || null;
  if (!text || had.endsWith(text)) return notes;
  return `${notes}\n${text}`;
}

function same(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

export function bulkAffected(db: SqlDriver, ids: string[], change: BulkChange): { row: Transaction; patch: Partial<Transaction> }[] {
  const out: { row: Transaction; patch: Partial<Transaction> }[] = [];
  for (const id of ids) {
    const row = getRow(db, "transactions", id);
    if (!row || row.deleted) continue;
    const patch = bulkPatch(row, change);
    if (Object.keys(patch).length) out.push({ row, patch });
  }
  return out;
}

export function applyBulk(db: SqlDriver, ids: string[], change: BulkChange): number {
  const affected = bulkAffected(db, ids, change);
  if (!affected.length) return 0;
  return db.transaction(() => {
    for (const { row, patch } of affected) save(db, "transactions", { ...row, ...patch });
    return affected.length;
  });
}

export function withTransferLegs(db: SqlDriver, ids: string[]): string[] {
  const all = [...ids];
  const seen = new Set(ids);
  for (const id of ids) {
    const t = getRow(db, "transactions", id);
    if (!t?.transfer_id) continue;
    for (const leg of listRows(db, "transactions", "deleted=0 AND transfer_id=?", [t.transfer_id])) {
      if (!seen.has(leg.id)) { seen.add(leg.id); all.push(leg.id); }
    }
  }
  return all;
}
