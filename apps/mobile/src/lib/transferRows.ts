/**
 * A transfer between two of your accounts is two rows in the database (one leg out, one in), and it
 * used to be two rows in the list too: one operation read twice. `pairTransfers` folds the two legs
 * into the one going out, carrying where the money went (`to_*`), so the list shows it once as
 * "From → To". Only when both legs are in the list: filtered to one account, a transfer is that
 * account's leg and stays one. Nothing is written; the rows keep their ids (DATA.md rule 1).
 */
export interface TransferLeg { id: string; transfer_id: string | null; amount_minor: number; currency: string; account_name: string }
/** Flat fields rather than an object, so a memoised row compares them one by one. */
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
    if (r !== from) continue;   // the incoming leg is shown inside the outgoing one
    out.push({ ...from, to_account: to.account_name, to_amount: to.amount_minor, to_currency: to.currency });
  }
  return out;
}
