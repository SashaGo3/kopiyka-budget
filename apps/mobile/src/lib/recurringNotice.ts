export interface RecurringNotice { rule: string; occurrence: string }

export function recurringNotice(data: Record<string, unknown> | undefined): RecurringNotice | null {
  if (typeof data?.rule_id === "string" && typeof data.occurrence === "string") return { rule: data.rule_id, occurrence: data.occurrence };
  const m = typeof data?.url === "string" ? /^kopiyka:\/\/recurring\/confirm\?id=([^&]+)&occurrence=(\d{4}-\d{2}-\d{2})$/.exec(data.url) : null;
  return m ? { rule: decodeURIComponent(m[1]!), occurrence: m[2]! } : null;
}

export function recurringNoticeSettled(n: RecurringNotice, rule: { deleted: number; active: number; next_date: string } | null | undefined): boolean {
  return !rule || rule.deleted === 1 || rule.active !== 1 || rule.next_date > n.occurrence;
}
