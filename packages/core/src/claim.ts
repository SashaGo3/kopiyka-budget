import type { SqlDriver } from "./db";
import type { RecurringRule, Transaction } from "./models";
import { normTitle } from "./detect";
import { CLAIM_LEAD_DAYS, addPeriod, advanceRule, claimDeadline, ruleWaitDays } from "./recurring";
import { getRow, jsonIds, listRows, save } from "./repo";
import { tripTagIds } from "./trips";

export interface RecurringClaim {
  rule: RecurringRule;
  occurrence: string;
}

export interface ClaimOptions {
  today: string;
  waitDefault: number;
}

const NAMED_AMOUNT_FACTOR = 4;

function namesMatch(rule: RecurringRule, tx: Pick<Transaction, "payee" | "notes" | "bank_note">): boolean {
  const seen = [normTitle(tx.payee), normTitle(tx.notes), normTitle(tx.bank_note)].filter(Boolean);
  if (!seen.length) return false;
  for (const name of [rule.match_payee, rule.payee]) {
    const want = normTitle(name);
    if (want.length < 3) continue;
    for (const got of seen) {
      if (` ${got} `.includes(` ${want} `)) return true;
      if (got.split(" ").some((w) => w.length >= 4 && (w.startsWith(want) || want.startsWith(w)))) return true;
    }
  }
  return false;
}

export function matchRecurring(db: SqlDriver, tx: Transaction, o: ClaimOptions): RecurringClaim | null {
  if (o.waitDefault <= 0) return null;
  if (tx.deleted || tx.transfer_id || tx.recurring_id) return null;
  const day = tx.date.slice(0, 10);
  const rules = listRows(db, "recurring_rules", "deleted=0 AND active=1 AND account_id=?", [tx.account_id], "next_date") as RecurringRule[];
  for (const rule of rules) {
    const wait = ruleWaitDays(rule, o.waitDefault);
    if (wait <= 0) continue;
    if ((rule.amount_minor < 0) !== (tx.amount_minor < 0)) continue;
    const occ = rule.next_date;
    if (rule.end_date && occ > rule.end_date) continue;
    if (day < addPeriod(occ, "daily", -CLAIM_LEAD_DAYS) || day > claimDeadline(occ, wait)) continue;
    if (tx.amount_minor === rule.amount_minor) return { rule, occurrence: occ };
    const ratio = Math.abs(tx.amount_minor) / Math.max(1, Math.abs(rule.amount_minor));
    if (namesMatch(rule, tx) && ratio <= NAMED_AMOUNT_FACTOR && ratio >= 1 / NAMED_AMOUNT_FACTOR) return { rule, occurrence: occ };
  }
  return null;
}

export function claimRecurring(db: SqlDriver, tx: Transaction, o: ClaimOptions): RecurringClaim | null {
  const hit = matchRecurring(db, tx, o);
  if (!hit) return null;
  db.transaction(() => {
    const row = linkToRule(db, tx.id, hit.rule);
    if (!row) return;
    const learned = !hit.rule.match_payee && row.payee?.trim() ? { ...hit.rule, match_payee: row.payee.trim() } : hit.rule;
    advanceRule(db, learned, hit.occurrence);
  });
  return hit;
}

export function linkToRule(db: SqlDriver, txId: string, rule: RecurringRule): Transaction | null {
  const row = getRow(db, "transactions", txId);
  if (!row || row.deleted || row.recurring_id || row.transfer_id) return null;
  const category_id = row.category_id ?? rule.category_id;
  const trips = new Set(tripTagIds(db));
  const own = jsonIds(row.tag_ids).filter((x) => !trips.has(x));
  save(db, "transactions", {
    ...row,
    recurring_id: rule.id,
    category_id,
    tag_ids: own.length ? JSON.stringify(own) : rule.tag_ids,
    pending: category_id ? 0 : row.pending,
  });
  return row;
}
