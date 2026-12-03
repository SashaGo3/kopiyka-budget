export function shopParams(payee: string | null | undefined, note: string | null | undefined, except?: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (payee?.trim()) out.payee = payee.trim();
  if (note?.trim()) out.note = note.trim();
  if (out.payee || out.note) { if (except) out.except = except; }
  return out;
}
