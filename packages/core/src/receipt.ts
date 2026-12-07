import { formatMinor, toMinor } from "./money";
import type { ShareItem } from "./models";
import { divideShares, itemsToStore } from "./people";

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

export function receiptItems(r: ReceiptLike, accountCurrency: string, rowMinor: number): ShareItem[] {
  const lines = r.items.filter((i) => i.name.trim() && i.price > 0);
  const cur = r.currency ?? accountCurrency;
  if (cur === accountCurrency) return lines.map((i) => ({ name: i.name.trim(), amount_minor: toMinor(i.price, cur) }));
  const parts = divideShares(rowMinor, lines.map((i) => i.price));
  return lines.map((i, k) => ({ name: i.name.trim(), amount_minor: parts[k]! })).filter((i) => i.amount_minor > 0);
}

export function receiptItemsJson(r: ReceiptLike, accountCurrency: string, rowMinor: number): string | null {
  return itemsToStore(receiptItems(r, accountCurrency, rowMinor));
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
