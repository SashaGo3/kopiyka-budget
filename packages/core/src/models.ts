export interface Synced {
  id: string;
  updated_at: number;
  deleted: 0 | 1;
}

export type AccountType = "cash" | "bank" | "card" | "investment" | "savings" | "deposit" | "other";

export const DEFAULT_ACCOUNT_GROUP = "Personal";

export const DEFAULT_DEBT_NOTIFY_TIME = "08:00";

export interface Account extends Synced {
  name: string;
  currency: string;
  type: AccountType;
  group_name: string;
  icon: string | null;
  color: string | null;
  sort: number;
  archived: 0 | 1;
  include_in_net_worth: 0 | 1;
  opening_balance_minor: number;
  numbers: string;
  deposit?: string | null;
}

export interface Category extends Synced {
  name: string;
  parent_id: string | null;
  icon: string | null;
  color: string | null;
  sort: number;
  kind: "expense" | "income";
  description: string | null;
  archived: 0 | 1;
  importance: Importance;
  preset?: string | null;
  type?: string | null;
  names?: string | null;
}

export type Importance = 0 | 1 | 2 | 3;

export interface Tag extends Synced {
  name: string;
  color: string | null;
  category_ids: string;
  archived: 0 | 1;
}

export interface Transaction extends Synced {
  account_id: string;
  date: string;
  amount_minor: number;
  category_id: string | null;
  payee: string | null;
  notes: string | null;
  tag_ids: string;
  pending: 0 | 1;
  transfer_id: string | null;
  entered_amount_minor: number | null;
  entered_currency: string | null;
  exchange_rate: number | null;
  recurring_id: string | null;
  lat: number | null;
  lon: number | null;
  place: string | null;
  photo: string | null;
  source: string | null;
  refunded_minor: number;
  bank_ref: string | null;
  debt_id: string | null;
  person_id?: string | null;
  share_of?: string | null;
  split_of?: string | null;
  items?: string | null;
  to_split?: 0 | 1;
  split_draft?: string | null;
  bank_note: string | null;
}

export type Frequency = "daily" | "weekly" | "monthly" | "yearly";

export interface RecurringRule extends Synced {
  account_id: string;
  amount_minor: number;
  category_id: string | null;
  payee: string | null;
  notes: string | null;
  tag_ids: string;
  frequency: Frequency;
  interval: number;
  start_date: string;
  end_date: string | null;
  next_date: string;
  notify: 0 | 1;
  notify_days_before: number;
  auto_post: 0 | 1;
  active: 0 | 1;
  time_of_day: string;
  wait_days: number | null;
  match_payee: string | null;
  icon?: string | null;
}

export type TripKind = "trip" | "event";

export interface Budget extends Synced {
  category_ids: string;
  category_id: string | null;
  tag_id: string | null;
  currency: string;
  amount_minor: number;
  name: string | null;
  sort: number;
  in_planned: 0 | 1;
  outside_ids: string;
  kind: TripKind | null;
  people?: string | null;
  period: "monthly" | "once";
  starts: string;
  start_day: number;
  account_id: string | null;
  ends: string | null;
  ended: string | null;
  start_time?: string | null;
  end_time?: string | null;
  icon?: string | null;
  photo?: string | null;
}

export type InsightKind = "savings_goal" | "account_balance" | "free_money" | "days_to_salary" | "checklist" | "subscriptions" | "upcoming" | "regular" | "recurring_spend" | "values" | "safety_buffer" | "safe_to_spend" | "month_vs_usual" | "one_offs" | "top_shops" | "spending_map" | "forecast" | "custom";

export interface Insight extends Synced {
  kind: InsightKind;
  params: string;
  sort: number;
}

export type DebtDirection = "owed_to_me" | "i_owe";

export interface Debt extends Synced {
  person: string;
  direction: DebtDirection;
  amount_minor: number;
  currency: string;
  account_id: string | null;
  opened_date: string;
  due_date: string | null;
  notes: string | null;
  settled_date: string | null;
  notify: 0 | 1;
  notify_time: string;
  transaction_id: string | null;
  person_id?: string | null;
  other_id?: string | null;
  items?: string | null;
  share_of?: string | null;
  category_id?: string | null;
  bill_id?: string | null;
}

export interface Person extends Synced {
  name: string;
  contact_id: string | null;
  color: string | null;
  sort: number;
  archived: 0 | 1;
  group_id?: string | null;
}

export interface ShareItem { name: string; amount_minor: number }

export const SYNCED_TABLES = ["accounts", "categories", "tags", "transactions", "recurring_rules", "budgets", "insights", "debts", "people"] as const;
export type SyncedTable = (typeof SYNCED_TABLES)[number];

export interface RowByTable {
  accounts: Account;
  categories: Category;
  tags: Tag;
  transactions: Transaction;
  recurring_rules: RecurringRule;
  budgets: Budget;
  insights: Insight;
  debts: Debt;
  people: Person;
}
