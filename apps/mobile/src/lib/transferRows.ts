export interface TransferLeg { id: string; transfer_id: string | null; amount_minor: number; currency: string; account_name: string }
export type Paired<T> = T & { to_account?: string; to_amount?: number; to_currency?: string };

export function pairTransfers<T extends TransferLeg>(rows: T[]): Paired<T>[] {
  const legs = new Map<string, T[]>();
  for (const r of rows) if (r.transfer_id) (legs.get(r.transfer_id) ?? legs.set(r.transfer_id, []).get(r.transfer_id)!).push(r);
  const out: Paired<T>[] = [];
  for (const r of rows) {
    const pair = r.transfer_id ? legs.get(r.transfer_id) : undefined;
    if (!pair || pair.length !== 2) { out.push(r); continue; }
    const from = pair.find((x) => x.amount_minor < 0) ?? pair[0]!;
    const to = pair.find((x) => x !== from)!;
    if (r !== from) continue;
    out.push({ ...from, to_account: to.account_name, to_amount: to.amount_minor, to_currency: to.currency });
  }
  return out;
}
