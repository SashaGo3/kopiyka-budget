export interface Release {
  version: string;
  date: string;
  added?: ReleaseNote[];
  improved?: ReleaseNote[];
  fixed?: ReleaseNote[];
}

export type ReleaseNote = string | { text: string; icon?: string };

export function noteText(n: ReleaseNote): string {
  return typeof n === "string" ? n : n.text;
}

export function compareVersions(a: string, b: string): number {
  const pa = a.split("."), pb = b.split(".");
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const na = Number.parseInt(pa[i] ?? "0", 10) || 0;
    const nb = Number.parseInt(pb[i] ?? "0", 10) || 0;
    if (na !== nb) return na < nb ? -1 : 1;
  }
  return 0;
}

export interface ReleaseQuery {
  seen: string | null;
  current: string;
  fresh: boolean;
}

export function releasesSince(releases: Release[], o: ReleaseQuery): Release[] {
  if (o.fresh) return [];
  const shipped = releases.filter((r) => compareVersions(r.version, o.current) <= 0);
  const news = o.seen === null
    ? shipped.filter((r) => compareVersions(r.version, o.current) === 0)
    : shipped.filter((r) => compareVersions(r.version, o.seen!) > 0);
  return [...news].sort((a, b) => compareVersions(b.version, a.version));
}

export function hasNotes(r: Release): boolean {
  return (r.added?.length ?? 0) + (r.improved?.length ?? 0) + (r.fixed?.length ?? 0) > 0;
}
