export interface SplitPart {
  id?: string;
  amount_minor: number;
  category_id: string | null;
  tag_ids: string[];
  person_id?: string | null;
  items?: import("./models").ShareItem[];
  note?: string | null;
}

export function splitAmounts(totalMinor: number, partMinors: number[]): number[] | null {
  const total = Math.abs(Math.trunc(totalMinor));
  if (!total || !partMinors.length) return null;
  let rest = total;
  for (const part of partMinors) {
    if (!Number.isInteger(part) || part <= 0) return null;
    rest -= part;
  }
  return rest > 0 ? [rest, ...partMinors] : null;
}

export function shareEntered(enteredTotal: number, amounts: number[]): number[] {
  const total = amounts.reduce((a, b) => a + b, 0);
  if (!total) return amounts.map(() => 0);
  const sign = enteredTotal < 0 ? -1 : 1;
  const abs = Math.abs(Math.trunc(enteredTotal));
  const shares = amounts.map((a) => Math.round((abs * a) / total));
  shares[0] = (shares[0] ?? 0) + (abs - shares.reduce((a, b) => a + b, 0));
  return shares.map((s) => s * sign);
}

export function receiptSplit(
  items: { price: number; category_id: string | null }[],
  receiptTotal: number,
  totalMinor: number,
  entryCategory: string | null,
): { category_id: string | null; parts: { category_id: string; amount_minor: number }[] } {
  const total = Math.abs(totalMinor);
  const sums = new Map<string | null, number>();
  for (const it of items) if (it.price > 0) sums.set(it.category_id, (sums.get(it.category_id) ?? 0) + it.price);
  const all = [...sums.values()].reduce((a, b) => a + b, 0);
  const basis = Math.max(receiptTotal > 0 ? receiptTotal : 0, all);
  if (!basis || !total) return { category_id: entryCategory, parts: [] };
  let main = entryCategory;
  if (!sums.has(null) && !(entryCategory && sums.has(entryCategory)) && sums.size) {
    main = [...sums.entries()].sort((a, b) => b[1] - a[1])[0]![0];
  }
  const parts: { category_id: string; amount_minor: number }[] = [];
  for (const [cat, sum] of sums) {
    if (cat === null || cat === main) continue;
    const minor = Math.round((sum / basis) * total);
    if (minor > 0) parts.push({ category_id: cat, amount_minor: minor });
  }
  parts.sort((a, b) => b.amount_minor - a.amount_minor);
  while (parts.length && parts.reduce((a, p) => a + p.amount_minor, 0) >= total) parts.pop();
  return { category_id: main, parts };
}
