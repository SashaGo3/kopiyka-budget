import type { SqlDriver } from "./db";
import { presetBackfillSql } from "./presetData";

const SYNC_COLS = `id TEXT PRIMARY KEY, updated_at INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0`;

/** Ordered migrations. Never edit a shipped entry; append a new one. */
export const MIGRATIONS: string[][] = [
  [
    `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS accounts (${SYNC_COLS},
      name TEXT NOT NULL, currency TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'bank',
      group_name TEXT NOT NULL DEFAULT '', icon TEXT, color TEXT, sort INTEGER NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0, include_in_net_worth INTEGER NOT NULL DEFAULT 1,
      opening_balance_minor INTEGER NOT NULL DEFAULT 0)`,
    `CREATE TABLE IF NOT EXISTS categories (${SYNC_COLS},
      name TEXT NOT NULL, parent_id TEXT, icon TEXT, color TEXT, sort INTEGER NOT NULL DEFAULT 0,
      kind TEXT NOT NULL DEFAULT 'expense')`,
    `CREATE TABLE IF NOT EXISTS tags (${SYNC_COLS}, name TEXT NOT NULL, color TEXT)`,
    `CREATE TABLE IF NOT EXISTS transactions (${SYNC_COLS},
      account_id TEXT NOT NULL, date TEXT NOT NULL, amount_minor INTEGER NOT NULL,
      category_id TEXT, payee TEXT, notes TEXT, tag_ids TEXT NOT NULL DEFAULT '[]',
      pending INTEGER NOT NULL DEFAULT 0, transfer_id TEXT,
      entered_amount_minor INTEGER, entered_currency TEXT, exchange_rate REAL, recurring_id TEXT)`,
    `CREATE INDEX IF NOT EXISTS idx_tx_account_date ON transactions(account_id, date)`,
    `CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(date)`,
    `CREATE INDEX IF NOT EXISTS idx_tx_category ON transactions(category_id)`,
    `CREATE INDEX IF NOT EXISTS idx_tx_transfer ON transactions(transfer_id)`,
    `CREATE TABLE IF NOT EXISTS recurring_rules (${SYNC_COLS},
      account_id TEXT NOT NULL, amount_minor INTEGER NOT NULL, category_id TEXT, payee TEXT, notes TEXT,
      tag_ids TEXT NOT NULL DEFAULT '[]', frequency TEXT NOT NULL, interval INTEGER NOT NULL DEFAULT 1,
      start_date TEXT NOT NULL, end_date TEXT, next_date TEXT NOT NULL,
      notify INTEGER NOT NULL DEFAULT 1, notify_days_before INTEGER NOT NULL DEFAULT 0,
      auto_post INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1)`,
    `CREATE TABLE IF NOT EXISTS budgets (${SYNC_COLS},
      category_id TEXT, currency TEXT NOT NULL, amount_minor INTEGER NOT NULL,
      period TEXT NOT NULL DEFAULT 'monthly', starts TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS sync_outbox (tbl TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (tbl, id))`,
    `CREATE TABLE IF NOT EXISTS change_log (seq INTEGER PRIMARY KEY AUTOINCREMENT, tbl TEXT NOT NULL,
      id TEXT NOT NULL, updated_at INTEGER NOT NULL, device_id TEXT NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS idx_change_log_tbl_id ON change_log(tbl, id)`,
    `CREATE TABLE IF NOT EXISTS exchange_rates (base TEXT NOT NULL, quote TEXT NOT NULL, day TEXT NOT NULL,
      rate REAL NOT NULL, fetched_at INTEGER NOT NULL, PRIMARY KEY (base, quote, day))`,
  ],
  [
    // v2: recurring rules keep a time of day, budgets can start mid-month (salary day).
    `ALTER TABLE recurring_rules ADD COLUMN time_of_day TEXT NOT NULL DEFAULT '09:00'`,
    `ALTER TABLE budgets ADD COLUMN start_day INTEGER NOT NULL DEFAULT 1`,
  ],
  [
    // v3: tags can be limited to categories; transactions remember where they were logged (coarse) so
    // the category can be suggested at the same place next time.
    `ALTER TABLE tags ADD COLUMN category_ids TEXT NOT NULL DEFAULT '[]'`,
    `ALTER TABLE transactions ADD COLUMN lat REAL`,
    `ALTER TABLE transactions ADD COLUMN lon REAL`,
    `ALTER TABLE transactions ADD COLUMN place TEXT`,
    `CREATE INDEX IF NOT EXISTS idx_tx_geo ON transactions(lat, lon)`,
  ],
  [
    // v4: budgets can belong to one account (a "current account" keeps its own budgets);
    // insights are user-configured statistics cards.
    `ALTER TABLE budgets ADD COLUMN account_id TEXT`,
    `CREATE TABLE IF NOT EXISTS insights (${SYNC_COLS}, kind TEXT NOT NULL, params TEXT NOT NULL DEFAULT '{}', sort INTEGER NOT NULL DEFAULT 0)`,
  ],
  [
    // v5: budgets can be for a tag, and one-off (a trip: travel mode is a once-budget for a tag that has not ended).
    `ALTER TABLE budgets ADD COLUMN tag_id TEXT`,
    `ALTER TABLE budgets ADD COLUMN ends TEXT`,
    `ALTER TABLE budgets ADD COLUMN ended TEXT`,
  ],
  [
    // v6: categories carry a free-text description the receipt scanner uses to pick a category.
    `ALTER TABLE categories ADD COLUMN description TEXT`,
  ],
  [
    // v7: a transaction can carry one photo (file name in the app's photos directory; the file itself is not synced yet).
    `ALTER TABLE transactions ADD COLUMN photo TEXT`,
  ],
  [
    // v8: a transaction remembers where it came from (a Shortcut automation, a receipt scan, the
    // watch) so the app can say so and treat it differently; money lent and borrowed gets its own
    // table, with a due date the reminder is built from.
    `ALTER TABLE transactions ADD COLUMN source TEXT`,
    `CREATE TABLE IF NOT EXISTS debts (${SYNC_COLS},
      person TEXT NOT NULL, direction TEXT NOT NULL DEFAULT 'owed_to_me',
      amount_minor INTEGER NOT NULL, currency TEXT NOT NULL, account_id TEXT,
      opened_date TEXT NOT NULL, due_date TEXT, notes TEXT, settled_date TEXT,
      notify INTEGER NOT NULL DEFAULT 1, transaction_id TEXT)`,
    `CREATE INDEX IF NOT EXISTS idx_debts_due ON debts(due_date)`,
  ],
  [
    // v9: every account belongs to a group, so the ones that named none join the default one
    // (`DEFAULT_ACCOUNT_GROUP`, spelled out here because a shipped migration must keep doing what
    // it did on the day it shipped, whatever that constant becomes later).
    `INSERT OR IGNORE INTO sync_outbox(tbl, id) SELECT 'accounts', id FROM accounts WHERE group_name=''`,
    `UPDATE accounts SET group_name='Personal', updated_at=CAST(strftime('%s','now') AS INTEGER)*1000 WHERE group_name=''`,
  ],
  [
    // v10: a debt reminder fires at a time of day of its own, the way a recurring rule already did.
    // The default is spelled out here (and equals `DEFAULT_DEBT_NOTIFY_TIME`) because a shipped
    // migration must keep doing what it did on the day it shipped; debts written before this
    // fired at a hard-coded 09:00, and move to 08:00 with everything else.
    `ALTER TABLE debts ADD COLUMN notify_time TEXT NOT NULL DEFAULT '08:00'`,
  ],
  [
    // v11: money that came back. `refunded_minor` is the signed total of the returns booked against
    // the row, so the amount it was paid at is `amount_minor - refunded_minor` and no second row is
    // needed to remember it. 0 means nothing came back, which is what every existing row gets.
    `ALTER TABLE transactions ADD COLUMN refunded_minor INTEGER NOT NULL DEFAULT 0`,
  ],
  [
    // v12: a budget covers a set of categories rather than one. `category_id` stays, holding the
    // first of them, so a row written here still reads as a budget for *something* on a build that
    // predates this — a narrower budget than intended rather than an "everything" one, which would
    // have silently suppressed every other budget in `freeMoney`.
    `ALTER TABLE budgets ADD COLUMN category_ids TEXT NOT NULL DEFAULT '[]'`,
    `UPDATE budgets SET category_ids = json_array(category_id) WHERE category_id IS NOT NULL AND category_ids = '[]'`,
  ],
  [
    // v13: a recurring rule can wait for the bank's own charge instead of posting on the day, so the
    // notification automation and the rule stop writing the same payment twice. NULL is "whatever the
    // app-wide default says", which is what every existing rule gets — and with waiting off (the
    // default) that is 0, exactly what those rules did before.
    `ALTER TABLE recurring_rules ADD COLUMN wait_days INTEGER`,
    // The shop as the *bank* prints it, which is rarely what you called the rule ("NETFLIX.COM
    // AMSTERDAM" against "Netflix"): it is what a waiting rule recognises its own charge by.
    `ALTER TABLE recurring_rules ADD COLUMN match_payee TEXT`,
  ],
  [
    // v14: a budget can be given a name of its own, put in an order of your choosing, and left out
    // of the Planned/Available totals without being deleted. Existing budgets keep their derived
    // name (NULL), the order they already had (every `sort` equal, and the sort is stable) and are
    // counted as they always were.
    `ALTER TABLE budgets ADD COLUMN name TEXT`,
    `ALTER TABLE budgets ADD COLUMN sort INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE budgets ADD COLUMN in_planned INTEGER NOT NULL DEFAULT 1`,
  ],
  [
    // v15: a category or a tag can be retired without being deleted. Nothing that was filed under it
    // changes — the history is the reason not to delete it — it simply stops being offered for
    // anything new. Accounts have had exactly this column since v1.
    `ALTER TABLE categories ADD COLUMN archived INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE tags ADD COLUMN archived INTEGER NOT NULL DEFAULT 0`,
  ],
  [
    // v16: how much a category matters — 0 unset, 1 low, 2 medium, 3 high. Only you know which of
    // two identical spends was rent's little brother and which was a whim, it does not change
    // often, and it is worth saying once. Everything starts unset, which is honest: nothing that
    // reads it may assume a database has been through the marking flow.
    `ALTER TABLE categories ADD COLUMN importance INTEGER NOT NULL DEFAULT 0`,
  ],
  [
    // v17: a trip's payments that stay outside its budget — the flights booked months ago, say —
    // chosen one by one, because whether something paid beforehand belongs in it depends. JSON ids.
    `ALTER TABLE budgets ADD COLUMN outside_ids TEXT NOT NULL DEFAULT '[]'`,
  ],
  [
    // v18: which ready-made category a row was created from ("food.groceries"), so it can be shown in
    // the app's language for as long as it keeps the preset's name (presets.ts, DATA.md rule 16).
    // NULL for everything the user made. The rest tags what earlier builds seeded in English, without
    // touching updated_at.
    `ALTER TABLE categories ADD COLUMN preset TEXT`,
    ...presetBackfillSql(),
    // `language` means a choice made in Settings from v18 on. Nothing in 1.0.2 wrote it; 1.0.1 did,
    // with the phone's language at first launch whether or not anyone picked it, so whatever a
    // database reaching v18 still holds is that leftover — and would pin the app to it. A choice
    // made in 1.0.3 is written to a database already at v18, which never runs this again.
    `DELETE FROM meta WHERE key='language'`,
  ],
  [
    // v19: the digits a bank prints for an account ("Na koncie: 27..5837"), and what a notification
    // said about the two accounts a payment moved between — so the debit and the credit of one
    // transfer between your own accounts can be paired (transferPair.ts, DATA.md rule 18).
    `ALTER TABLE accounts ADD COLUMN numbers TEXT NOT NULL DEFAULT '[]'`,
    `ALTER TABLE transactions ADD COLUMN bank_ref TEXT`,
  ],
  [
    // v20: what a one-off budget on a tag is — a trip, or an event (a birthday party, a wedding): the
    // same money kept out of the month either way (trips.ts, DATA.md rule 5), told apart only in
    // words, icon and defaults. NULL is a trip, which is what every row written before this was.
    `ALTER TABLE budgets ADD COLUMN kind TEXT`,
  ],
  [
    // v21: what a recurring payment is drawn with — a brand's mark, an emoji or a symbol (logos.ts).
    // NULL is "nobody chose": the payee is matched against the marks, then the category's icon.
    `ALTER TABLE recurring_rules ADD COLUMN icon TEXT`,
  ],
  [
    // v22: the debt a payment pays off (or a repayment settles), chosen as "Debt" in the category
    // picker. NULL is everything else. The debt counts what its payments add up to (debts.ts).
    `ALTER TABLE transactions ADD COLUMN debt_id TEXT`,
  ],
  [
    // v23: what the bank's notification said, kept apart from the note. `notes` is the person's own
    // words; the automation writes the bank's into `bank_note`, so a note added later never has to be
    // typed around it, and nothing typed can lose it. Rows from before keep the bank's text in `notes`.
    `ALTER TABLE transactions ADD COLUMN bank_note TEXT`,
  ],
  [
    // v24: what kinds of thing a category is (a JSON list: "food.groceries", "transport.parking"),
    // whatever it is called — what a shop's name is matched to (shops.ts). NULL is "not said": a
    // ready-made category answers with its `preset`, so nothing is backfilled; "[]" is "none, on
    // purpose". Read it through `categoryTypes` (categoryTypes.ts), never off the column.
    `ALTER TABLE categories ADD COLUMN type TEXT`,
  ],
  [
    // v25: friends. A person is someone you split with (people.ts, DATA.md rule 23); a row carrying
    // `person_id` is money between you and them — their share of something you paid (going out), or
    // them paying you back (coming in) — and is neither your spending nor your income. `share_of` is
    // the purchase a share was carved from, `items` what the share was for (JSON), `to_split` a
    // payment marked to be split later, and `budgets.people` who an event or trip is with (JSON ids).
    `CREATE TABLE IF NOT EXISTS people (${SYNC_COLS},
      name TEXT NOT NULL, contact_id TEXT, color TEXT, sort INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0)`,
    `ALTER TABLE transactions ADD COLUMN person_id TEXT`,
    `ALTER TABLE transactions ADD COLUMN share_of TEXT`,
    `ALTER TABLE transactions ADD COLUMN items TEXT`,
    `ALTER TABLE transactions ADD COLUMN to_split INTEGER NOT NULL DEFAULT 0`,
    `CREATE INDEX IF NOT EXISTS idx_transactions_person ON transactions(person_id)`,
    `ALTER TABLE debts ADD COLUMN person_id TEXT`,
    `ALTER TABLE budgets ADD COLUMN people TEXT`,
  ],
  [
    // v26: friends kept together — a couple, flatmates. Members of a group share a `group_id` (a
    // fresh id, no table of its own): the group is named after whoever is in it, so there is no name
    // to store or to go stale. Read through `peopleGroups` (people.ts), which ignores a group of one.
    `ALTER TABLE people ADD COLUMN group_id TEXT`,
  ],
  [
    // v27: a category of your own named in each language — JSON `{"uk": "Коти"}`, read through
    // `categoryName` (presets.ts). The stored `name` stays the name everywhere a language has none.
    `ALTER TABLE categories ADD COLUMN names TEXT`,
  ],
  [
    // v28: a split put off for later keeps what was worked out (`split_draft`, JSON `SplitDraft`,
    // bill.ts) — who was there, who paid, whose each receipt line was — until the split is written,
    // which clears it. And a deposit's terms on its account (`deposit`, JSON `DepositTerms`,
    // deposits.ts): the rate and the day it ends, for the reminder and the forecast.
    `ALTER TABLE transactions ADD COLUMN split_draft TEXT`,
    `ALTER TABLE accounts ADD COLUMN deposit TEXT`,
  ],
];

const ADD_COLUMN = /^\s*ALTER TABLE (\w+) ADD COLUMN (\w+)/i;

/**
 * Column additions are skipped when the column is already there. A database can be ahead of its
 * recorded version (the native side or an interrupted run added the columns first); without this
 * the app would crash at launch with "duplicate column name". It can be behind it too, so every
 * launch checks that each added column exists (`migrate`) — a few dozen pragma reads.
 */
function hasColumn(db: SqlDriver, table: string, column: string): boolean {
  return !!db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM pragma_table_info(?) WHERE name=?`, [table, column])?.n;
}

export function migrate(db: SqlDriver): void {
  db.run(`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
  const cur = Number(db.get<{ value: string }>(`SELECT value FROM meta WHERE key='schema_version'`)?.value ?? 0);
  db.transaction(() => {
    for (let v = 0; v < MIGRATIONS.length; v++) {
      for (const stmt of MIGRATIONS[v]!) {
        const add = ADD_COLUMN.exec(stmt);
        if (add && hasColumn(db, add[1]!, add[2]!)) continue;
        // Below the recorded version only a missing column is put back. A database can also be
        // *behind* its version — one a development build stamped with a different numbering left
        // 1.0.4 testers without `budgets.outside_ids` at v20, and every new trip failed to save —
        // and an added column is the one kind of step that is safe to repeat, with its default.
        // Anything else in an old migration (backfills, deletes) already ran and must not run again.
        if (v < cur && !add) continue;
        db.run(stmt);
      }
    }
    db.run(`INSERT OR REPLACE INTO meta(key, value) VALUES ('schema_version', ?)`, [String(MIGRATIONS.length)]);
  });
}

export function getMeta(db: SqlDriver, key: string): string | null {
  return db.get<{ value: string }>(`SELECT value FROM meta WHERE key=?`, [key])?.value ?? null;
}
export function setMeta(db: SqlDriver, key: string, value: string): void {
  db.run(`INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)`, [key, value]);
}
