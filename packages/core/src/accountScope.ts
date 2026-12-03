export interface ScopeAccount { id: string; group_name: string; currency: string; archived?: number }

export function scopeAccountIds(scope: string, accounts: ScopeAccount[]): string[] {
  if (!scope) return [];
  if (scope.startsWith("group:")) return accounts.filter((a) => a.group_name === scope.slice(6)).map((a) => a.id);
  if (scope.startsWith("currency:")) return accounts.filter((a) => a.currency === scope.slice(9)).map((a) => a.id);
  return accounts.some((a) => a.id === scope && !a.archived) ? [scope] : [];
}
