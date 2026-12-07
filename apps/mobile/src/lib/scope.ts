import type { Option } from "@/app/pick/option";
import { scopeAccountIds as coreScopeAccountIds } from "@kopiyka/core";
import { t } from "@/i18n";
import { acctName, groupName } from "@/lib/names";
import { accountIcon } from "@/components/ui";

export interface ScopedAccount { id: string; name: string; group_name: string; currency: string; archived?: number; type?: string; color?: string | null }

export const scopeAccountIds = coreScopeAccountIds;

export function scopeAccount(scope: string): string | null {
  return scope && !scope.startsWith("group:") && !scope.startsWith("currency:") ? scope : null;
}

export function scopeLabel(scope: string, accounts: ScopedAccount[]): string {
  if (!scope) return t("period.scope.all");
  if (scope.startsWith("group:")) return groupName(scope.slice(6));
  if (scope.startsWith("currency:")) return t("period.scope.allCurrency", { currency: scope.slice(9) });
  const a = accounts.find((a) => a.id === scope);
  return a && !a.archived ? acctName(a) : t("period.scope.all");
}

export function scopeOptions(accounts: ScopedAccount[]): Option[] {
  const n = (count: number) => t("period.scope.accounts", { count });
  const allGroups = [...new Set(accounts.map((a) => a.group_name))];
  const single = allGroups.length === 1;
  const groups = single ? [] : allGroups.filter(Boolean);
  const account = (a: ScopedAccount, indent: boolean): Option => ({ value: a.id, label: acctName(a), subtitle: a.currency, indent, icon: accountIcon(a.type ?? ""), color: a.color ?? null });
  return [
    { value: "all", icon: "square.stack.3d.up", color: null, label: t("period.scope.all"), subtitle: single && allGroups[0] ? `${groupName(allGroups[0])} · ${n(accounts.length)}` : n(accounts.length) },
    ...(single ? accounts.map((a) => account(a, true)) : []),
    ...groups.flatMap((g) => {
      const members = accounts.filter((a) => a.group_name === g);
      return [{ value: `group:${g}`, icon: "folder", color: null, label: groupName(g), subtitle: t("period.scope.group", { count: members.length }) }, ...members.map((a) => account(a, true))];
    }),
    ...(single ? [] : accounts.filter((a) => !a.group_name).map((a) => account(a, false))),
  ];
}
