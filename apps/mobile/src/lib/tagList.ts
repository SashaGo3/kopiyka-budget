import { eventLook, jsonIds, listRows, listTrips, tripKind, type EventLook, type Tag, type TripKind } from "@kopiyka/core";
import { useQuery } from "@/store";
import { catName } from "@/lib/names";

export type TagListRow = Tag & {
  trip: TripKind | null;
  look: EventLook | null;
  uses: number;
  scope: string;
  usedWith: { name: string; n: number }[];
};

export function useTagList(): { live: TagListRow[]; travel: TagListRow[]; archived: TagListRow[] } {
  const tags = useQuery((db) => {
    const cats = new Map(listRows(db, "categories", "1=1").map((c) => [c.id, catName(c)]));
    const usage = new Map<string, number>();
    const withCat = new Map<string, Map<string, number>>();
    const since = new Date(Date.now() - 180 * 86_400_000).toISOString().slice(0, 10);
    const recent = new Map<string, number>();
    for (const r of db.all<{ tag_ids: string; category_id: string | null; date: string }>(`SELECT tag_ids, category_id, date FROM transactions WHERE deleted=0 AND tag_ids<>'[]'`)) {
      for (const id of jsonIds(r.tag_ids)) {
        usage.set(id, (usage.get(id) ?? 0) + 1);
        if (r.date < since) continue;
        recent.set(id, (recent.get(id) ?? 0) + 1);
        if (!r.category_id) continue;
        const m = withCat.get(id) ?? new Map<string, number>();
        m.set(r.category_id, (m.get(r.category_id) ?? 0) + 1);
        withCat.set(id, m);
      }
    }
    const kinds = new Map<string, TripKind>();
    const trips = new Map<string, { id: string; icon?: string | null }>();
    for (const b of listTrips(db)) if (b.tag_id && !kinds.has(b.tag_id)) { kinds.set(b.tag_id, tripKind(b)); trips.set(b.tag_id, b); }
    return listRows(db, "tags", "deleted=0", [], "name").map((t): TagListRow => ({
      ...t, trip: kinds.get(t.id) ?? null, look: trips.has(t.id) ? eventLook(trips.get(t.id)!, t.name) : null, uses: usage.get(t.id) ?? 0, scope: jsonIds(t.category_ids).map((id) => cats.get(id)).filter(Boolean).join(", "),
      usedWith: [...(withCat.get(t.id) ?? [])].sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ name: cats.get(id) ?? "?", n })),
    })).sort((a, b) => (recent.get(b.id) ?? 0) - (recent.get(a.id) ?? 0) || b.uses - a.uses || a.name.localeCompare(b.name));
  });
  return {
    live: tags.filter((t) => !t.archived && !t.trip),
    travel: tags.filter((t) => !t.archived && t.trip),
    archived: tags.filter((t) => t.archived),
  };
}

export function usedWithLine(rows: { name: string; n: number }[], max = 3): string {
  const shown = rows.slice(0, max).map((r) => `${r.name} (${r.n})`).join(", ");
  return rows.length > max ? `${shown}, +${rows.length - max}` : shown;
}
