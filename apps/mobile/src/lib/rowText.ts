export interface RowText {
  title: string | null;
  noteSub: string | null;
  detailSub: string | null;
}

const lines = (s: string | null | undefined) => (s ?? "").split("\n").map((l) => l.trim()).filter(Boolean);

export function paymentDetails(tx: { payee?: string | null; bank_note?: string | null }): string[] {
  const bank = lines(tx.bank_note);
  const payee = tx.payee?.trim();
  if (!payee) return bank;
  const lp = payee.toLocaleLowerCase();
  return bank.some((l) => l.toLocaleLowerCase().startsWith(lp)) ? bank : [payee, ...bank];
}

export function rowText(tx: { payee?: string | null; notes?: string | null; bank_note?: string | null }): RowText {
  const noteText = tx.notes?.trim();
  const note = noteText && noteText !== tx.payee?.trim() ? lines(noteText) : [];
  const details = paymentDetails(tx);
  const two = (l: string[]) => l.slice(0, 2).join("\n") || null;
  if (note.length) return { title: note[0]!, noteSub: two(note.slice(1)), detailSub: two(details) };
  return { title: details[0] ?? null, noteSub: null, detailSub: two(details.slice(1)) };
}
