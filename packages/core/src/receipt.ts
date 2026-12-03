import { formatMinor, toMinor } from "./money";

export interface ReceiptLike {
  merchant?: string | null;
  address?: string | null;
  total: number;
  currency?: string | null;
  items: { name: string; price: number }[];
}

export function receiptPlace(r: Pick<ReceiptLike, "merchant" | "address">): string | null {
  return r.address?.trim() || r.merchant?.trim() || null;
}

export function itemLines(items: { name: string; price: number }[], currency: string): string {
  return items.map((i) => `${i.name} — ${formatMinor(toMinor(i.price, currency), currency)}`).join("\n");
}

export function receiptBlock(r: ReceiptLike, fallbackCurrency: string, totalLine: (amount: string) => string): string {
  const cur = r.currency ?? fallbackCurrency;
  const lines = [r.merchant?.trim(), itemLines(r.items, cur)];
  if (r.total > 0) lines.push(totalLine(`${formatMinor(toMinor(r.total, cur), cur)} ${cur}`));
  return lines.filter(Boolean).join("\n");
}

export function appendBlock(note: string, block: string): string {
  if (!block || note.includes(block)) return note;
  return note.trim() ? `${note.trimEnd()}\n\n${block}` : block;
}

export function compactDayLabel(day: string, locale: string, now = new Date()): string {
  const d = new Date(day.slice(0, 10) + "T12:00:00");
  const weekday = d.toLocaleDateString(locale, { weekday: "short" }).replace(/\.$/, "");
  const date = d.getFullYear() === now.getFullYear()
    ? d.toLocaleDateString(locale, { day: "numeric", month: "short" })
    : d.toLocaleDateString(locale, { day: "2-digit", month: "2-digit", year: "2-digit" });
  return `${weekday} ${date}`;
}

export function snapIndex(points: number[], height: number, velocity: number): number {
  let nearest = 0;
  points.forEach((p, i) => { if (Math.abs(p - height) < Math.abs(points[nearest]! - height)) nearest = i; });
  if (Math.abs(velocity) < 0.5) return nearest;
  const below = points.reduce((acc, p, i) => (p <= height ? i : acc), 0);
  const above = points.findIndex((p) => p >= height);
  return velocity > 0 ? (above === -1 ? points.length - 1 : above) : below;
}
