import { budgetRows, listRows } from "@kopiyka/core";
import { db } from "@/db";
import { currentPeriod } from "@/lib/period";
import { getBudgetScope } from "@/lib/settings";
import { scopeAccount, scopeAccountIds } from "@/lib/scope";

export function overBudgetIds(): Set<string> {
  const period = currentPeriod();
  const scope = getBudgetScope();
  const rows = budgetRows(db, { start: period.start, end: period.end, accountIds: scopeAccountIds(scope, listRows(db, "accounts", "deleted=0")), budgetAccount: scopeAccount(scope) });
  return new Set(rows.filter((r) => r.budget.amount_minor > 0 && r.spent_minor > r.budget.amount_minor).map((r) => r.budget.id));
}

export function newlyOver(before: Set<string>, after: Set<string>): boolean {
  for (const id of after) if (!before.has(id)) return true;
  return false;
}
