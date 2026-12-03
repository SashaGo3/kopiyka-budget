import { budgetRows, listRows } from "@kopiyka/core";
import { db } from "@/db";
import { currentPeriod } from "@/lib/period";
import { getBudgetScope } from "@/lib/settings";
import { scopeAccount, scopeAccountIds } from "@/lib/scope";

/**
 * The budgets this period that are over their limit, counted as the Budgets tab counts them (same
 * period, scope and rules). Compared before and after a save, it says whether that save is the one
 * that took a budget over — the moment worth a warning tap, and only that moment.
 */
export function overBudgetIds(): Set<string> {
  const period = currentPeriod();
  const scope = getBudgetScope();
  const rows = budgetRows(db, { start: period.start, end: period.end, accountIds: scopeAccountIds(scope, listRows(db, "accounts", "deleted=0")), budgetAccount: scopeAccount(scope) });
  return new Set(rows.filter((r) => r.budget.amount_minor > 0 && r.spent_minor > r.budget.amount_minor).map((r) => r.budget.id));
}

/** Whether `after` holds a budget `before` did not. */
export function newlyOver(before: Set<string>, after: Set<string>): boolean {
  for (const id of after) if (!before.has(id)) return true;
  return false;
}
