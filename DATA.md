# Rules for anything that touches the data

Read this before writing code that imports, exports, merges, deletes or rewrites rows — and before
handing an export to a tool (or an AI) to restructure. Every rule here is enforced somewhere; the
file that enforces it is named so you can check rather than trust.

## 1. The id is the identity

Every synced table merges and replaces **by `id`**. Nothing is matched by name, ever.

So a tool that rewrites an export must **keep the `id` of every row it is not deleting**. Rename a
category, move it to another folder, change its colour — keep the id and every transaction pointing
at it follows along. Give it a fresh id and you have described a *different* category: the old one is
deleted and the new one starts empty, and the history detaches.

Generating new ids is right in exactly one case: a row that genuinely did not exist before.

The same holds inside the app. Turning a saved expense or income into a transfer makes that row one
leg of it — `createTransfer`'s `keep` (`packages/core/src/repo.ts`) — so its id, payee, place and
photo stay put and only the other leg is new.

## 2. Merge is the default and never deletes; replace makes the file the truth

`importBackup(db, file, { mode })` — `packages/core/src/backup.ts`.

- **`merge`** (default, and what a routine restore does): a row is written when the file's copy is
  newer (`updated_at`), and **nothing is ever deleted**. Two devices, or a phone and an old backup,
  converge. A category you removed from the file simply stays on the phone.
- **`replace`**: the file's rows are written *even when the phone's copy is newer*, and every row the
  file does not mention is deleted outright. This is the mode for an export you restructured
  elsewhere, where the point is that the categories you removed actually go.

Consequences worth holding on to:

- Editing a row in an export and re-importing with **merge** does nothing unless you also raise its
  `updated_at`. The phone's copy is newer, so the phone wins. This is not a bug to work around; it is
  what stops an old backup from undoing recent work.
- **Replace is destructive and needs a way back before it runs, not after.** Settings → Data
  management → "Replace everything with a file" writes a backup first and names it in the result; if
  that copy cannot be written it says so and makes the user confirm there is no way back. Undoing a
  replace is the same operation pointed at that copy — which is why "Restore from a backup" offers
  Replace as well as Merge. A merge-only restore could not undo a replace: it would re-add the old
  rows and leave every new one in place.

## 3. Exchange rates are history, not a cache

`exchange_rates` is keyed `(base, quote, day)` and looked up **by day** (`cachedRate`), so the row for
the day of a 2021 transfer is what still converts it correctly today. Some of it cannot be fetched
again — the rate source covers a fixed currency list only so far back, and a rate entered by hand was
never fetched at all.

Therefore: rates travel with every backup, `replace` **never** deletes them, and on import the newer
`fetched_at` wins so an old backup cannot undo a rate the phone has since learned. A tool rewriting
categories has no business touching rates; omitting the key from a file leaves them alone.

## 4. Photos live outside the database, keyed by file name

`transactions.photo` holds a file name, never an image. The file is in the app's Documents, written
once under a name nobody reuses and never modified (`apps/mobile/src/lib/photos.ts`). That
immutability is what the rest relies on:

- backups mirror each photo **once** into iCloud Drive → Kopiyka → Photos (`lib/backup.ts`),
- a Bundle (ZIP) carries `photos/<name>.jpg` beside `backup.json`, and the name in the row *is* the
  index (`packages/core/src/bundle.ts`).

So changing `photo` to a name nothing wrote orphans the image, and clearing it strands the file. If
you ever need to rewrite photo names, move the files in the same pass.

What a photo *says* — its text, a receipt's items and a category guessed for each — is a cache, not
data: `apps/mobile/src/lib/photoText.ts` keeps it in the app's Caches folder under the photo's name
(safe because the file under a name never changes), it is not backed up, and iOS may empty it, in
which case the photo is simply read again. Sorting a receipt's items in the photo viewer writes
nothing either; it hands the entry sheet a split, which becomes rows only when that split is kept
(rule 11).

What *was bought* is kept, though: an entry saved with a receipt read from its photo stores the
receipt's lines in `transactions.items` (the same `[{name, amount_minor}]` a friend's share uses,
rule 23), so the saved entry lists them without the photo (`receiptItems`,
`packages/core/src/receipt.ts`), in the receipt's own order (since 1.2.1; before, `shareItems` sorted them by amount), with a
toggle to show them by amount instead (`inOrder`) that stores nothing. Amounts are the receipt's own prices in the account's currency, or,
for a receipt in another currency, the charged amount shared out in proportion to them. On the
split sheet a receipt's lines can be ticked and given to a category, or held and dragged onto one (2026-12-06): each part then costs
what its lines add up to (`partsFromLines`, core `bill.ts`) and keeps them in `items`, and the first
part keeps the lines left over. Before that a split's parts carried their lines in their notes, and
those notes are left as they are. The entry's note takes only the shop's name; before
2026-12-03 it took every line and the total, and those notes are left as they are.

A saved expense without lines can take them later: Scan receipt beside Edit on the read-only entry
(`app/receipt/[id].tsx`) opens the receipt sorter (`photo/read`, on the entry's own photo if it has
one), and `splitByReceipt` (`packages/core/src/scanSplit.ts`) writes the answer. One category: the
entry gains its lines and the photo, and nothing else moves. Several: the entry keeps its id and the
first category's share (rule 11), and each other category becomes a new entry sharing its account,
date, payee, note, place, photo and trip tag, each with its own lines in `items`. The read-only sheet
shows the parts as one receipt, found through the photo they share (`receiptParts`: live rows on
that account holding the same file name, in the order they were written); nothing else links them.

One name can be held by **more than one row**: the parts of a split share the receipt that was
photographed once (rule 11). So deleting a row is not a reason to delete its photo — `photoInUse`
(`packages/core/src/repo.ts`) asks whether any live row still points at the file, and only the last
one to let go takes it with them.

An event's cover picture (`budgets.photo`, v32 — rule 5) is a photo like any other: a file name in
the same folder, mirrored, bundled and counted by `photoInUse` the same way. Every list of the
photos the data refers to is read through `photoNames`, which asks both tables.

## 5. A folder is not a category and nothing is filed into one

A folder is a category that has (live) categories inside it — `folderIds` in
`packages/core/src/repo.ts`. A top-level category with nothing inside it is an ordinary category and
stays pickable, so a flat database is never left with nothing to choose.

Transactions, intents, the watch and the receipt reader all filter through that rule. **Budgets are
the deliberate exception**: a budget on a folder counts every category inside it, which is why the
budget sheet picks through `/pick/categories` — the multi-picker, which resolves a fully ticked
folder back to the folder's own id, so the budget keeps meaning "this folder, including whatever is
added to it later". Any new caller has to decide which of the two it is: does the answer end up on a
transaction (folders out) or on a budget/insight/tag scope (folders in)?

A budget also carries a `name` of its own (NULL = name it after what it covers), a `sort` for the
order on the screen, and `in_planned`: 0 leaves it on the screen with its own bar but out of Planned,
Available and `freeMoney` — a limit kept as a yardstick rather than money set aside. It is left out
of `freeMoney`'s "is there an overall budget in this currency" question too, or switching an overall
budget off would silently suppress every category budget beside it and show nothing at all.

A budget's scope is a **set**, not one category: `budgets.category_ids` (JSON, `"[]"` = everything),
read through `budgetCategoryIds` and matched with `inBudgetScope` — never by hand, because a budget
written before v12, or restored from a backup of that time, carries its single category in the older
`category_id` column instead. `category_id` is still written, holding the *first* of the set, so such
a row read by an older build is a narrower budget than intended rather than an "everything" one —
which would have silently suppressed every other budget of that currency in `freeMoney`. Keep the two
in step with `scopedBudget` before every save.

An **event** — a birthday party, a wedding, a week in Rome — is the same row a trip was, with
`budgets.kind = 'event'` (v20). Since 1.2.0 there are only events: everything new is written as
one, and `tripKind` reads every row as one, a `'trip'` or NULL from before included, without
rewriting it (no `updated_at` moves, rule 15's lesson). The code keeps the word *trip* for the
mechanism; everything below holds for events word for word. Only one runs at a time. A backup from
before v20 has no `kind` and is not in `ROW_DEFAULTS`, so it leaves the phone's answer alone.

A trip or an event may also have **times** (v30): `budgets.start_time` and `end_time`, `HH:MM` or
NULL for the whole day, read through `tripStarted` / `tripOver` (`packages/core/src/trips.ts`, and the
Swift copy in `KPShared.activeTripTagId`, which checks for the columns). Before `start_time` on its
first day nothing is tagged and the card says when it starts; from `end_time` on its last day
nothing is tagged and the sweep ends it. Set on the dates sheet, only for one not over yet. Not in
`ROW_DEFAULTS`: a backup from before v30 leaves the phone's times alone.

An event says what it is drawn with (v32): `budgets.icon`, an SF Symbol from the icon catalogue
(`ICON_CATALOG`), or NULL for "nobody chose". NULL is answered from the event's name — "Ola's
birthday" a cake, «Весілля» rings of a heart, "Narty" a skier — and, failing that, from its id, so
an event nobody named in a known way still wears the same random icon every time
(`eventLook`, `packages/core/src/eventIcons.ts`). Nothing is written for a guess, so no
`updated_at` moves (rule 15's lesson), and a name the rules learn later changes the icon of every
event still at NULL. A value the catalogue does not know reads as NULL. Its cover picture is
`budgets.photo` (rule 4). Neither is in `ROW_DEFAULTS`: a backup from before v32 leaves the phone's
icon and picture alone. Past events are drawn as a timeline by the year they started
(`tripYears`), with what each year cost in each currency.

A trip or an event may have **no limit**: `amount_minor = 0` means "only count what was spent", read
through `tripLimited` — `tripStats` then reports `limited: false` with no remaining, allowance or
over, and the card, widget and watch show the total instead of what is left. It changes nothing else:
the money is still the trip's and still out of the monthly budgets.

A trip's name is its tag's: renaming one renames the tag in place (`renameTrip`), so every
transaction carrying it follows (rule 1), and a name another live tag already has is refused.

A trip's money is the trip's. Travel mode is a one-off budget on a tag (`packages/core/src/trips.ts`),
and whatever carries a trip tag (`tripTagIds`) is left out of every monthly budget — `budgetRows`,
so `freeMoney` and the budget suggestion too — except a budget on that very tag; the Budgets screen's
Spending list shows it as a group of its own instead of inside Food and Taxis. The one thing a trip
never counts is a **recurring payment** (`recurring_id` set): rent and subscriptions go on at home, so
`tripStats` skips them, they stay in the month's budgets even carrying the tag, earlier purchases
cannot be added to a trip from among them, and a charge that claims a rule's occurrence
(`claimRecurring`) drops the trip tag travel mode put on it.

A trip tag is never **inherited**. It says when the money was spent, not what the shop is, so history —
`payeeHistory`, `payeeOptions`, the Shortcut's Swift copy, the watch's tag ranking — hands on
nothing that `uncarriedTagIds` (`packages/core/src/trips.ts`) names: every tag a trip was ever run on,
a deleted trip's included, and every archived tag. Otherwise the café visited on a trip last spring
files every coffee bought there since under that trip, and so out of the month's budgets. The one
way a trip tag reaches a new entry is travel mode, while that trip runs (`withTripTag`) — and only
from its first day: a trip or event added with a later start is the running one already, but
`activeTripTagId` (and its Swift copy) hands out nothing before `starts`, and the watch and widgets
do not show it until then. Whether one is added running or finished is decided by its dates: a
last day before today is born ended (`addPastTrip`). And a running one ends on its own: the day
after its last, the app's sweep writes `ended = ends` (`endFinishedTrips`, run with the transfer
sweep in `apps/mobile/src/lib/nativeWrites.ts`), and until it has run — the automation writing with
the app closed — `activeTripTagId` and its Swift copy already tag nothing past `ends`. Moving an
ended one's last day later, to today or beyond, runs it again (`travel/dates.tsx`), unless another
is running.

Everything carrying a trip's tag counts against its budget unless it was chosen to stay **outside**
it: `budgets.outside_ids` (v17, trips only) is a JSON list of transaction ids — the flights booked
months ago, say — picked one by one, because whether something paid ahead belongs in the money for the
days depends. They are still the trip's money (`tripStats` reports them as `outside_minor`), and
still out of the monthly budgets like the rest. A trip that already happened is recorded with
`addPastTrip` — born ended, beside whatever trip is running.

## 6. Money is integers, in minor units

`amount_minor` is minor units of the **account's** currency, negative for an expense. Never a float.

For a payment the bank charged in another currency, the original is kept in `entered_amount_minor` /
`entered_currency` / `exchange_rate` so the conversion can be checked and corrected. When no rate is
known the amount is **0** and the note says so — deliberately, because a zero cannot distort a total
and the entry sheet refuses to save at zero, whereas writing the foreign number as if it were the
account's currency silently inflates the month.

The original stays editable: the entry sheet shows it under the amount ("600,00 USD · 1 USD =
4,0601 PLN") and a tap changes it, so either number can be corrected and the stored `exchange_rate`
is always what the two imply. Moved to an account in that very currency, the row keeps no original.
The transfer sheet works the same way: of the amount sent, the amount received and the rate, the two
typed last stand and the third follows (core `solveTransfer`), so the rate on a transfer is the one
the bank actually gave, not the ECB's approximation.

That zero only waits for a rate. When the app is open, it converts every row still at 0 with a foreign
original, pending or not (the sheet cannot save a zero, so it was never a choice) (`convertWaitingCharges`, `packages/core/src/rates.ts`, run by the sweep in
`apps/mobile/src/lib/nativeWrites.ts`). It uses the rate of the payment's own day, keeps the
original's sign, and removes the automation's "no exchange rate" words from `bank_note`. Those words
were the app's, not the bank's (rule 20), and the original amount stays. A zero takes its direction
from the original too (`rowIsIncome`, core `money.ts`), so a card payment never reads as income
while it waits. Frankfurter (the ECB) has never published some currencies, the hryvnia among them,
so a pair it does not know is asked of the Polish central bank's table A (`NBP`), through złoty.

A receipt photographed in another currency is the same case. Filled into an account in another
currency, it is converted at the rate of the day and saved with the receipt's own total as
`entered_amount_minor` / `entered_currency` and the rate used. Without a rate the amount is left
empty, for you to type, never the receipt's number. The receipt sheet asks which account paid
(`payAccountFor`, `packages/core/src/payAccount.ts`): the account of the newest expense in that
currency, held in it or converted from it, else an account held in it, else the one the sheet was
opened on. Nothing is stored for that. It is read off the expenses each time, so paying once from
another account is what teaches it.

## 7. Preferences live in `meta`, and only some of them travel

Adding a preference means adding its key to `BACKUP_META_KEYS` (`packages/core/src/backup.ts`) or it
is silently lost on restore — which is exactly what happened to `hide_income`, `show_balance`,
`backup_per_day` and the home location until 2026-09-12. Removing one takes its key off the list in
the same breath (on 2026-09-18 `backup_per_day` became `backup_keep_days`, and `language` went with
the language picker — the app is English only); an old backup still carrying the key is ignored on
import, and on 2026-09-20 `shortcut_notify` joined the list, so a restored phone keeps the answer
the old one gave about hearing from the automation; `recurring_wait` and `recurring_wait_days`
joined it on 2026-09-21 with rule 13, and `budgets_sections` (the order of the Budgets screen's
sections) on 2026-09-25. `language` came back on 2026-10-01 with the translations (1.0.3): `""` follows
the phone, a code is a language picked in Settings, and a restore that carries one switches the app
to it. 1.0.1 had written the same key with another meaning — the phone's language at first
launch, stored whether anyone chose it or not — so a stale copy is not allowed back in: the v18
migration deletes `meta.language` (nothing in 1.0.2 wrote it, and a 1.0.3 choice lives in a database
already past v18), and a backup's `language` is applied only when the file's `schema` (written from
1.0.3 on) is 18 or later. `theme` joined on 2026-10-02 with the colour themes: an id from
`THEME_IDS` (`packages/core/src/themes.ts`), absent or unknown meaning the default (`graphite`;
pre-release 1.0.3 builds stored it as `kopiyka`, which `themeOf` still reads; 1.1.0 dropped six of
1.0.3's themes — `solarized`, `gruvbox`, `nord`, `tokyonight`, `rosepine`, `github` — and a phone or
backup still holding one reads as the default, with nothing rewritten; ids keep their first names, so
`catppuccin` is the theme called Una, with her own palette since 1.2.0), and a restore
that carries one recolours the screens where they are (each screen's content re-mounts; the navigation stays). `santa` (1.2.2) is a seasonal theme: from 1 December to the end of January the app sets `theme` to it once per season, whatever was chosen, and keeps that choice in `theme_before_season`; from 1 February a `theme` still at `santa` goes back to it, or to the default (`seasonStep`, `packages/core/src/season.ts`). `theme_before_season` and `theme_season` (the season already applied, so a theme picked in December is left alone) describe this install and do not travel. `appearance` joined on 2026-10-03:
`light` or `dark` keeps the theme on one side whatever the phone says, `""` (or absent) follows the
phone. `recurring_dismissed` joined on 2026-10-15: the suggested regular payments a person said no
to, as a JSON list of suggestion keys (`dismissSuggestion`, `packages/core/src/detect.ts`) — the
account and the normalised name, so the same charge next month stays dismissed. A row pointed at on
purpose ("from a past payment") still builds its rule. `location_ignore` and `location_allow` joined on 2026-11-08: the
exceptions to which categories are evidence of a place. A category whose every type is placeless
(`PLACELESS_TYPES` — parking, taxi, rent, subscriptions, travel, donations, income: paid beside other places or from nowhere) is
out by default; `location_ignore` (JSON ids, a folder standing for everything in it) puts more out,
`location_allow` lets one back in. Set from Settings → Location → Never suggest and each category's
own "Suggest by location"; read only through `locationIgnoredIds` (`packages/core/src/repo.ts`, and
its Swift copy in `KPStore`). `category_order` joined on 2026-11-08: how every list of categories is ordered — `custom`, the
default (`categories.sort`, dragged into place on Settings → Categories → Reorder), or `usage` over
the last 180 days, a folder counting everything in it (core `categoryOrder.ts`). A pre-release build
also offered `name`, and briefly a `tag_order`; a stored `name` reads as `custom`, and `tag_order` is
off the list again — the Tags screen is always most used first. Ordering only reads. `sort` is
written by the Reorder screen (and `parent_id`, for a category dropped into another folder) and by
`keepOrder`, which makes the usage order the custom one when you switch; both write only the rows
whose place or folder changed. `insight_hints_dismissed` joined on 2026-11-10: the insight
cards suggested on the Insights tab that were waved away, as a JSON list of suggestion keys
(`suggestInsights`, `packages/core/src/insightHints.ts` — a kind, and the account or category it is
about), so a restored phone does not suggest them again. It replaced `forecast_promo` the same day
(one TestFlight build had it); a `forecast_promo` of `dismissed` still counts as the forecast waved
away, and a backup carrying the key is otherwise ignored. `category_names_seen` joined on 2026-11-11: the
categories already looked at on Settings → Categories → Names in <language> (JSON ids, `markCategoryNamesSeen`),
so the way in stays hidden after a Save until a new category named in another language turns up. `pending_reminder` joined on
2026-11-14: the evening reminder about the Pending queue — `HH:MM`, or `off`; absent is on at
22:00. Scheduled only while something is pending (`schedulePendingEvenings`,
`apps/mobile/src/lib/notifications.ts`, and the automation's `KPNotify.pendingEvenings` with the app
closed); recurring payments are never pending and never counted. `hide_income` widened on 2026-12-03 into **private mode** (`apps/mobile/src/lib/privacy.ts`): the
same key and values, so a phone that hid income is private now, but `1` also draws every total,
balance, budget amount and forecast as dots and drops the entry sheet's balance line. Single entries
stay readable. Nothing is written for it but the key. `log_spot` joined the same day: where the
round Log button stands, one of six spots (`left|center|right` × `low|high`, `apps/mobile/src/lib/logSpot.ts`),
anything else reading as `right-low`. `show_per_day` joined on 2026-12-06: `0` hides what can be spent a day from
the top of Transactions; absent or anything else shows it. `event_card_open` joined with it: `1` keeps the
running event's card on Transactions unfolded, anything else folds it to one row. `share_format` joined on 2026-12-15:
how a split or a statement was last shared — `picture`, `text` or `pdf`, anything else reading as `picture`. `backup.test.ts` pins the list so the
next drift shows up in a diff.

Keys are deliberately excluded when they describe *this install* rather than your data:
`device_id`, `last_pulled_seq`, `onboarded`, and auto-sync's own bookkeeping (`icloud_sync`,
`sync_seen`, `sync_last_at`, `sync_last_rows` — rule 12). Carrying `sync_seen` onto another phone
would tell it that it had already merged files it has never read.

## 8. Tombstones are rows

`deleted=1` is a row, not an absence. Automatic iCloud backups include them (`includeDeleted: true`)
so a merge restore propagates deletions; the manual JSON export and the Bundle carry live rows only,
which is fine because `replace` deletes by absence anyway. Do not "tidy" tombstones out of a file
that a merge will read — the deletion would be forgotten and the row would come back.

## 9. `source` records where a row came from, and how sure it is

`"repay"` (a repayment between you and a friend, either way — rule 23), `"paid-by"` (a friend paid
your part of a bill — rule 23), `"shortcut"` (a notification automation), `"shortcut-guess"` (the same, but its category was guessed
from the shop's name rather than filed before — the Pending queue shows it in the tint colour with
"· guess"), `"shortcut-transfer"` (the other leg of a transfer the app wrote itself, because the
bank only ever notified one side — rule 18), `"receipt"`, `"watch"`, `"siri"`, or `null` for
hand-entered. A guess never skips the Pending queue; only history does. History is this very name, or
since 2026-12-03 another branch of the same **chain** (`chainOf`, `packages/core/src/shops.ts`, and
`KPShops.chain`): "Sklep Lidl 161941, Wroclaw" is the Lidl filed before under another branch number.
Only a brand counts — a term that names a kind of place (`GENERIC_TERMS`: a bakery, a pharmacy, a
car park) never makes two businesses one. A name that shares only its first word is still a guess. A shop history knows but
has filed more than one way (fuel one week, a hot dog the next) is a guess too: the newest way is
filled in, the row waits in Pending, and the category picker ("Filed here before", at its top)
offers every way it was filed — counted without the row asking (`payeeOptions`'s `exceptId`). Picked
there from the entry sheet, a new or pending row takes that way's tags along with it.

The amount can settle which way it is (`pickByAmount`, `packages/core/src/payee.ts`, and its Swift
copy `KPStore.pickByAmount`): one landlord takes the rent (4 323.99 every month) and the service
charges (500–670). Past payments to the name in the same direction and currency are compared. The
same amount, to the minor unit, paid **twice or more** and filed one way only is **sure**: that way is
filled in, and the payment counts as filed one way (`variants` 1), so an exact name skips Pending as
history does. Anything else that points to one way only — within 10 % of its range, or its exact
amount seen once — is a **lead**: that way is filled in, and the row still waits as a guess. A range
never settles it (2026-12-03): a marketplace filed several ways, Allegro a lamp one week and groceries
the next, has ranges wide enough to take almost any amount, and the choice is the person's. Anything
else changes nothing. Nothing is stored for it. It is worked out from the rows each time, so there is nothing to
back up or keep in step. The payee-history harness (`scripts/payee-history`) checks that the two copies agree.

## 10. Never write the database file from outside the running app

While the JS runtime owns `kopiyka.db`, native code must not open it — not even read-only. expo-sqlite
bundles its own SQLite and the system copy cannot see its locks; the system copy takes the WAL DMS
lock, believes it is the first connection and truncates the `-shm` file that JS has mmapped. That is a
SIGBUS, and it cost real data once already (2026-09-08/09).

The same goes for tooling: never point the `sqlite3` CLI at a simulator's or device's live database.
Create and remove test rows through the core API (`bun -e` with `openBunDb` + `createTransaction` /
`remove`) or through the app, and clean up afterwards.

## 11. A split is several entries, not one entry with parts

One shop sells dinner and a lamp, and filing the whole receipt under either is a lie. So the entry
sheet's Split writes **one ordinary transaction per part** (`packages/core/src/split.ts`), all sharing
the account, date, payee, place, coordinates and photo, each with its own amount, category and
tags. A part may carry a note of its own (`SplitPart.note` — "the lamp", or the receipt lines sorted
into it on the photo); one without shares the entry's note. The entry being edited keeps its id and takes whatever the other parts leave it (rule 1), so
splitting an existing row never detaches its history.

The parts are linked (v31): every part but the first carries `transactions.split_of` = the first
part's id, and the first carries NULL. Each row is still the entry for what it says it is — budgets,
totals read them one by one — but the app shows them as **one entry**. The list folds the parts it
holds into one row (`foldSplits`, `packages/core/src/statement.ts`: the total, a bar of the
categories, every tag once), so a filter that keeps only one part shows that part as an ordinary
row, and selecting rows unfolds them. The read-only sheet is one receipt grouped by category, each
with its own lines (`receiptParts`, `packages/core/src/scanSplit.ts`), and Edit on any part
opens the whole split in the entry sheet (`splitGroup` / `wholeEntry`), with the total and its parts.
Saving it writes every part back under its own id (rule 1), creates the new ones and deletes the
ones taken out; deleting it deletes them all. A split saved before v31 has no link, so its parts
are found only through the photo they share, and edit one at a time. Two consequences worth
holding on to: the parts always add up to the total exactly, because the first one is the
remainder rather than a number of its own; and a foreign original is shared out in the same
proportions (`shareEntered`), with the first part taking the rounding, so a part still shows what
the bank actually charged for it (rule 6). `split_of` is not in `ROW_DEFAULTS`: a backup from
before v31 leaves the phone's links alone, and an older build ignores the column.

## 12. Two of your own devices meet in the backup folder

Every device signed in to the same iCloud account backs up into the same container, so the container
is a shared inbox and auto-sync is the other half of it: `pullFromCloud` (`apps/mobile/src/lib/backup.ts`)
lists the files, reads the ones this install has never read, and imports each one with **merge**.

Merge is the whole safety argument (rule 2). Nothing is deleted, and a row is written only when the
file's copy is newer, so whatever was typed on *this* device in the meantime survives. Deletions
still travel, because an automatic backup carries tombstones (rule 8) and a tombstone is a newer row.
Settings are left alone (`applySettings: false`): `current_account`, `budget_scope` and the rest say
what this device is showing, and a background merge has no business moving another phone's furniture.

Three things follow, and each is load-bearing:

- **"Never read" is a set of file names (`sync_seen`), not a high-water mark.** Two devices stamp
  names from their own clocks, so a file written while this phone was offline can be *older* than
  the phone's own latest one; a timestamp cutoff would skip it silently and forever. The first run
  seeds the set with everything already in the container — that is this install's own history, and
  merging a month of our own backups back in is a lot of work to change nothing.
- **Retention may not delete a file that has not been merged.** `retentionPlan` is per container and
  another device's backup lives in the same one, so while auto-sync is on only files in `sync_seen`
  are allowed to age out. Otherwise tidying up on one phone could throw away the only copy of what
  the other one did.
- **A merge that imported nothing must not count as a change.** `notifyChange()` is called only when
  rows were actually written; otherwise the database would be marked dirty, a backup about nothing
  would be written, and the other device would have a new file to merge back — for ever.

And one thing it cannot do: `replace` is local. A replace deletes rows outright rather than
tombstoning them (rule 2), so the other device's next backup will hand them straight back. Replace on
each device, or turn merging off while you do it.

## 13. A rule can wait for the bank instead of writing the payment itself

With the notification automation running, a subscription is written twice: once by the recurring rule
on the day it was arranged for, once by the bank's own message when the money actually moves. Waiting
turns that around, and it is off by default — with `recurring_wait` off nothing waits and every rule
behaves exactly as it did before.

On, the rule posts nothing on its day. The charge that arrives claims the occurrence
(`claimRecurring`, `packages/core/src/claim.ts`): it takes the rule's id in `recurring_id`, the
category and tags the rule already decided — only into fields the row leaves empty, the same rule
`fillPending` follows — and moves `next_date` on. The row that survives carries the **bank's** amount
and the **bank's** day, which is what makes a subscription that went up in price file itself
correctly. Only when the window closes with nothing to claim does the rule act: `auto_post` rules
post their own amount, manual ones reach the confirm queue, both later than before and only when it
is actually needed.

Three things are load-bearing:

- **Only the earliest unposted occurrence is claimable.** A rule several periods behind has that
  backlog in the queue; letting one charge jump to the newest occurrence would settle the arrears by
  forgetting them.
- **The window has two ends.** From `CLAIM_LEAD_DAYS` before the occurrence (a standing order taken
  on the Friday before the 1st) to `wait_days` after it. `wait_days` is NULL for "whatever the
  app-wide default says" and at least 1 otherwise — there is no per-rule 0, because the setting that
  turns waiting on is the switch, and a stored 0 falls back to the default rather than quietly
  opting one rule out.
- **A name beats an amount.** `recurring_rules.match_payee` is the shop as the *bank* prints it
  ("NETFLIX.COM AMSTERDAM" for a rule you called "Netflix"), set by pointing the rule at a payment
  that already happened and learned from the first charge that claims an occurrence. With a name the
  charge is recognised whatever it costs this time; without one only the exact amount identifies it.

A rule **made from a payment** (Recurring → Add → from a past payment) owns that payment from the
start: on save it takes the rule's id through `linkToRule` (`packages/core/src/claim.ts`, the same
fill-only-empty-fields write a claim makes, trip tag dropped, out of Pending once it has a category),
and the rule's next date is counted from it with `nextOccurrenceAfter` — after the payment's own day,
never on it, and again from that day whenever the cadence is changed until a date is picked by hand.
Otherwise the occurrence that already happened is waited for, or asked about, a second time. Only
a new rule, and only on the payment's own account; updating an existing rule from a payment links
nothing, because it does not move `next_date`.

A rule also says what it is drawn with: `recurring_rules.icon` (v21) — `logo:<slug>`, `img:<data
URI>`, `emoji:<text>`, `sf:<name>`, or `category` for the category's icon on purpose. NULL means
nobody chose, and the payee (then `match_payee`) is matched against the built-in brand marks
(`packages/core/src/logos.ts`, generated by `packages/core/scripts/logos.ts`). Read it through
`shownPaymentIcon` / `resolvePaymentIcon`, never off the column; a value they do not know reads as
NULL. Three things follow:

- **A slug is a key, like a preset's (rule 16).** Dropping a mark from the generated list turns the
  rules wearing it back into a guess, never into an error — but renaming one does the same, silently.
- **A picture lives in the row.** `img:` is a 120×120 PNG or JPEG as a data URI (a few KB) — a
  website's own icon or a crop from Photos — fetched or shrunk once, when it was chosen
  (`apps/mobile/src/lib/siteIcon.ts`, `iconImage.ts`). Unlike a photo (rule 4) there is no file to
  mirror or orphan: it travels with backups and the other device as part of the row. Anything else
  under `img:` (another format, more than `MAX_IMG_CHARS`) reads as NULL, so a hand-made backup
  cannot feed the image decoder something the app would never have written.
- **Not in `ROW_DEFAULTS`**, so a backup from before v21 leaves the phone's choice alone.

## 14. Archived is not deleted

A category or a tag can be retired (`archived=1`) instead of deleted, because what was filed under it
is the reason not to delete it. Nothing already written changes, and nothing stops being counted:
budgets, charts and every total read the same numbers as before. What changes is that it is no longer
*offered*.

Archiving a folder retires the categories inside it, so "may I file into this" is one question and
every caller asks it through `archivedCategoryIds` (`packages/core/src/repo.ts`) rather than testing
`archived` and forgetting the folder.

Where it is enforced: both category pickers and the tag picker (each keeping whatever the row already
carries, or the sheet would claim a transaction has no category at all), `tagsForCategory`,
`suggestCategoryAt` — and, deliberately, `payeeHistory`. A shop whose category has since been
archived comes back with **no** category and no `match`, so the payment the automation writes lands in
the Pending queue for you to file under whatever replaced it, rather than being filed silently
somewhere the app will not even offer. The watch, the App Intents and the receipt reader are sent
archived rows *with a flag* — a history row still has to print the name it was filed under — and the
filtering happens in one place on the other side, `KPRank.categories` / `KPRank.tags`.

Two things are refused rather than discovered later: a tag that travel mode is using right now (the
trip is applying it to everything you log — end the trip first), and nothing else. Recurring rules
carrying the tag are named in the confirmation instead of blocked; they go on writing it, which is
odd but not wrong.

## 15. A folder answers for its categories

`categories.importance` — 0 unset, 1 low, 2 medium, 3 high (v16) — is how much a category matters,
which only a person can say and nothing can be derived from. A category left at **0 inherits its
folder's mark**, and that inheritance is the point: mark "Subscriptions" once and the twelfth thing
added to it next year is already answered.

So it is read through **one** function, `categoryImportance` (`packages/core/src/importance.ts`),
never off the column — the same arrangement as `archivedCategoryIds` (rule 14), and for the same
reason: a folder-level mark honoured by three callers and ignored by the fourth is worse than no
mark at all.

The flow that sets it (`app/category/importance.tsx`) asks two questions — what you could stop
tomorrow, then, of what is left, what you could not live without — and everything neither answer
claimed is Medium. Ticking a category on the first question takes it out of the second's answer. Medium is deliberately not askable: as a third question it is where everything you did
not want to think about goes, and by elimination it honestly means "the things in between". It also
makes High-and-Low-at-once unreachable rather than a contradiction settled by some arbitrary rule.

The category editor asks the same two questions for one category — tick "could stop" or "could not
live without", or neither for in between — and only when its folder has no mark (a marked folder
answers for it). Saved untouched, a new category stays at 0, so the flow's "new only" pass asks
about it later.

Two things the writer must keep doing:

- **A level that covers a whole folder is written on the folder, and its categories cleared to 0.**
  Stamping the children instead would freeze them against the folder ever changing its mind. A
  folder whose categories disagree keeps no mark, so the next one added to it lands in the "not
  marked" count rather than quietly taking a side.
- **Rows the marking would not change are not written** (`importanceAffected`). Forty categories
  marked at once on one of two phones is the exact shape of the bug in rule 2: an untouched row with
  a fresh `updated_at` wins a merge it should have lost.

Like `archived`, importance is a fact about the category and not about the money: it filters
nothing, hides nothing and changes no total.

## 16. A ready-made category speaks the app's language until you rename it

`categories.preset` (v18) records which of the ready-made categories a row was created from —
`food` for a folder, `food.groceries` for a category in it — and is NULL for anything you made. The
names and receipt keywords live in `packages/i18n/locales/<lang>/preset.json` under the same keys.

One rule decides the name shown: **a preset category is translated for as long as its stored `name`
is still one of that preset's own names, in any language** (case and spacing aside). Rename
"Groceries" to "Їжа вдома" and it is yours from then on, shown exactly as written. There is no flag
recording "renamed", so there is nothing to keep in step: a rename made on the other phone, in an
edited export or by a build that never heard of presets counts exactly like one made here. Icon,
colour and folder do not matter; only the name decides. The `name` column always holds a real name
(in whatever language the row was seeded in), so CSV, older builds and backups never see a key.

Where it is enforced: `categoryName` / `categoryDescription` (`packages/core/src/presets.ts`) and,
in the app, `catName` / `catNameById` (`apps/mobile/src/lib/names.ts`). Read a name through them,
never off the row — the same arrangement as `archivedCategoryIds` (rule 14) and
`categoryImportance` (rule 15), for the same reason. The receipt reader matches against
`categoryMatchText`: an untouched preset description is every language's keywords at once, because
a receipt is in the shop's language, not the app's.

Three things are load-bearing:

- **The key is forever.** It is what the rows hold on every phone; renaming a key in `presetData.ts`
  silently stops every category made from it being translated. Add new keys; never rename one.
- **So is every name a preset was ever seeded under.** Changing a preset's translation (1.1.0 made
  «Комунальні» «Комуналка» and «Платежі» «Обовʼязкові платежі») would turn every row still holding
  the old name into the user's own. The old name goes on `FORMER_PRESET_NAMES`
  (`packages/core/src/presetData.ts`) and `KPPreset.former` (`native/KPLocale.swift`), where it
  counts as the preset's own.
- **The v18 backfill matches by name, once per arrival.** Categories an earlier build seeded in
  English are tagged when their name and folder match the English preset exactly — by the v18
  migration, and again by `importBackup` after it writes the categories of a file from before v18
  (no `schema`, or below 18), or a 1.0.2 backup restored onto a fresh 1.0.3 phone would never be
  translated. Only rows whose `preset` is still NULL are touched; a file from v18 on is taken at its
  word. That is the one place a row is matched by name (rule 1 forbids it for identity), allowed
  because it only *labels* a row and never merges or replaces one. It does **not** touch `updated_at` — forty untouched categories
  stamped "now" would win the next merge against the other phone (rule 15's lesson).
- **A file without the column keeps what the phone knows.** `preset` is not in `ROW_DEFAULTS`, so a
  backup from a 1.0.2 build — newer or not — never clears a key, and an older build importing a newer
  backup simply ignores the column.
- **A category of your own reads in the app's language too** (v27). Named in another language than
  the app's — the language was changed after naming it (`nameLooksIn`: Cyrillic is Ukrainian) — it
  is shown translated when `COMMON_NAMES` (`commonNames.ts`) knows the name, whole or part by part
  ("Car (General)" → «Авто (загальне)»): `autoName`. Nothing is written for that, so no `updated_at`
  moves (rule 15's lesson), and an unknown name ("Ola Wishes") is shown as written.
  `categories.names` is JSON `{"uk": "Коти"}`: a name given in a language, which wins over all of
  the above — including the category's own name kept on purpose (`{"uk": "Cats"}`), which is how
  "don't translate this one" is stored. `name` is never rewritten, so CSV, older builds and backups
  still read a real name. Read through `categoryName`; write through `namesToStore`, which leaves out
  a name that only repeats what `autoName` would show. Set on Settings → Categories → Names in
  <language> (`category/names.tsx`, offered only when some category is named in another language) and
  in the category editor, where for such a category the top field is this language's name and the
  stored one is the "Original name" below it. Swift's `KPStore.nameSQL` reads `names` but has no copy
  of the list, so Shortcuts' own category lists show an untranslated name as stored. Not in
  `ROW_DEFAULTS`: a backup from before v27 leaves the phone's translations alone.

## 17. So do the names the app chose for you

Onboarding names the first account ("Main", or "Основний" if it ran in Ukrainian), and every account
lands in a group nobody picked (`DEFAULT_ACCOUNT_GROUP`, "Personal" — `createAccount` and the v9
migration that filled empty groups). Those are the app's words, written into your data, and they
follow the same rule as a ready-made category (rule 16): **shown in the app's language for as long as
the stored value is still one of that default's names, in any language** (case and spacing aside).
Rename "Main" to "Monobank" and it is yours.

Nothing is rewritten to get there. The stored value stays what it was — no `updated_at` moves, no
merge is won by a row nobody touched (rule 15's lesson) — and there is no `preset` column on accounts
because there is nothing to tell apart: the default is one name per kind. The names live in
`preset.json` as `preset.account.name` and `preset.accountGroup.name`.

Where it is enforced: `accountName` / `accountGroupName` (`packages/core/src/defaultNames.ts`), in the
app `acctName` / `groupName` (`apps/mobile/src/lib/names.ts`), and in Swift `KPPreset.name(_, preset:
"account")`. Two things to hold on to:

- **Translate for display, compare what is stored.** A `group:` scope, a picker's sections and the
  group sheet all match on the stored `group_name`; only the label is translated. A group typed by
  hand as "Особисті" beside the default "Personal" is two groups that read the same on a Ukrainian
  phone — which is what they are. The group sheet finds the default by its shown name, so typing it
  picks the existing group rather than creating its twin.
- **An editor shows the shown name and writes back the stored one if it was left alone**
  (`account/edit.tsx`, as `category/edit.tsx` does for presets), or opening and saving an account
  would quietly make "Основний" the user's own and stop it following the language.

## 18. One transfer, two notifications: paired by account numbers, never by name

A transfer between two of your own accounts reaches the notification automation as two messages —
the debit ("Obciążenie konta −500,00 USD … Konto odbiorcy: 27..5837 … Na koncie: 84..3203") and the
credit ("Uznanie konta +1882,75 PLN … Konto nadawcy: 84..3203 … Na koncie: 27..5837") — minutes
apart, in either order. Each is logged as it arrives, pending; `pairTransferLeg`
(`packages/core/src/transferPair.ts`) then makes the two one **pending transfer**, both rows keeping
their ids, payees and notes (rule 1), so it can be checked and corrected before it counts.

Two columns carry it (v19):

- `transactions.bank_ref` — JSON `{"own":"3203","other":"5837","balance":300000}`: the last four
  digits of the account the notification was about, of the one on the other end, and the balance
  the bank printed afterwards (minor units). Written only by the automation; NULL everywhere else.
- `accounts.numbers` — JSON list of the last four digits a bank prints for the account. Learned when
  a notification-logged row is approved (`approvePending`, `learnFromRow`), or typed on the account
  sheet; the automation uses it to pick the account, and pairing uses it when only one side arrives.

What is load-bearing:

- **Numbers are the evidence, nothing else.** Two legs pair only when every number both print agrees
  (one's `other` is the other's `own`) and at least one does; opposite directions, different
  accounts, within `PAIR_WINDOW_MINUTES`. A name proves nothing — a third party paying you can share
  it — and a third party's account number is not yours, so their payment stays income.
- **Only pending rows start a pairing.** A leg already approved is still *found* by its other half,
  and the pair goes back to pending: an expense and an income that are really one transfer would
  otherwise count the money twice. A row a recurring rule claimed is that rule's (rule 13) and is
  never paired. The automation keeps any notification naming the other account in the queue.
- **One leg only** becomes a transfer when its `other` is an account's number (and only one account
  claims it); the app writes the missing leg (`source = "shortcut-transfer"`), at the cached rate
  or at **0** when there is none (rule 6), and the real leg replaces it if it arrives after all.
- **A currency exchange carries the other side's figure.** A bank's exchange office prints both
  sums ("Wymiana w kantorze … FX103609077 USD/PLN 4.0601 2 436,06 PLN −600,00 USD"); the reader
  keeps the other currency's sum as `bank_ref.fx` (`{minor, currency}`, always positive) and files
  the row on an account in the currency that moved here — the USD sum says nothing about this
  account. The inferred leg is then written at the bank's figure, never a cached rate. And here
  alone the currency is evidence: an exchange is between your own accounts by definition, so when
  the other number is not yet known (and is no one else's) the one live account held in that
  currency is the other side. With several, the one with no numbers at all — none learned, and
  none a notification on it printed as its own — is (since 1.2.1: an account with known numbers
  would have been found by them), so it works before anything was approved; if any of them was
  seen with that very number, or more than one has none, nothing is guessed.
- **A number an exchange just placed names that account for the legs around it** (1.2.1). Salary
  moved to a second USD account (••3203 → ••0010) and then sold from it (••0010 → PLN) arrives as
  two notifications naming ••0010, which no account claims yet. Once the exchange has put its
  inferred leg on an account, a leg within `PAIR_WINDOW_MINUTES` naming the same number goes to
  that account too (`inferredHolder`), and the sweep repeats until nothing more pairs, so the
  order the notifications came in does not matter. Approving teaches the account the number.
- **"Keep as separate entries" undoes a pairing** (`separateTransfer`): the legs the app wrote are
  deleted, the bank's own legs go back to a pending expense and income, and their `bank_ref` gains
  `apart: true` so no sweep pairs them again. `undoSeparate` puts every row back. A deal number glued to
  letters ("FX103609077") or a rate ("4.0601") is never read as money.
- **A repeat is dropped only on the balance.** The same notification delivered twice has the same
  closing balance; a second identical transfer does not. Without a balance on both, both are kept.
- **Pairing happens in JS.** A forwarded write pairs at once; legs the automation wrote straight into
  the file while the app was closed (rule 10) are paired by a sweep when the app comes up, which
  counts as a write only if it changed something (rule 12).
- **A number outranks the automation's guess.** A pending leg whose `own` number names another
  account (and only that one) is moved there before pairing, at the bank's own figure — the amount
  as written when the currencies match, the kept original when it was converted — or left where it
  is when neither is to hand (`rehome`). Otherwise a USD debit filed on the PLN account cannot pair
  with the PLN credit beside it, and one transfer becomes three rows. The automation, for its part,
  believes a number or a card only for an account in a currency the notification named, when you
  hold one in it — and asks none of this when its Account field names an account. Shortcuts used
  to fill that field with the usual account the moment the action was added, pinning every payment
  to it; since 1.1.0 the field has no default (`KPPaymentAccountEntity`) and a new name, so
  automations built before it lose the pin.
- **Learning writes only what changes** (rule 15's lesson), and never gives a number to a second
  account — except that a payment in the account's own currency takes a number back from an account
  in another currency, which can only have learned it from a payment filed on the wrong account. A
  payment the automation converted teaches nothing. Neither column is in `ROW_DEFAULTS`: a backup from before v19 keeps what the phone knows.

## 19. Who owes whom is one ledger, and a debt counts what it was paid

A debt is not a transaction (`packages/core/src/debts.ts`): it says "X owes Y an amount", where X and
Y are you or a person. Since v29 every debt names its person (`debts.person_id`); `person` still
holds the name, so an older build reads it. A debt between two friends carries the second one in
`other_id` (then `direction` reads as if `other_id` were you — `debtSides`). Read the sides through
`debtSides`, never off the columns. `listDebts` is your debts only; `listBetween` is everyone else's.
A bill a friend paid writes one debt per person who owes, and since v33 they share
`debts.bill_id`, so the statement (`statement`, `packages/core/src/statement.ts`) shows them as one
bill. Older debts are grouped by day, note and creditor. `bill_id` is not in `ROW_DEFAULTS`: a backup
from before v33 leaves the phone's alone.

- **A person's balance is one number** (`personBalances`, `packages/core/src/people.ts`): their
  shares and repayments on your accounts (rule 23) plus what is left of every open debt with them.
  There is no second list of debts beside the people; a person's page shows both in one history.
- **What a debt has been paid is what its rows add up to** (`debtPaid`, `debtLeft`): rows carrying
  `transactions.debt_id` (v22), money going out for one you owe, coming in for one owed to you, in the
  debt's currency. Nothing is stored on the debt to keep in step; `settled_date` closes it, set when
  the rows cover it (`settleIfPaid`) or by hand ("Let it go", "Mark as paid back").
- **Paying back covers the oldest debt first** (`payDebts`, `allocate`), one row per debt it touches;
  whatever is left over is a repayment against the shares (rule 23).
- **A friend who paid the whole bill is a debt, not a transaction.** Nothing left your account, so
  nothing is written on one: your part is a debt you owe the payer, with the category it is for
  (`debts.category_id`) and the receipt lines that were yours (`items`), and every other friend's part
  is a debt they owe the payer. Your part counts as spending the day you pay it back: that row takes
  the debt's category, so it sits under that category in the budgets, not on the "Debts" line
  (`categorySpend(…, { exceptDebts: true })` keeps a debt row with a category). Only a new entry
  offers "who paid"; a saved one is money that already left your account.
- **Friends owing each other** net per pair (`pairBalances`) and settle in the fewest payments
  (`settleUpPlan`). A payment between them is a debt the other way round (`recordOwe`).
- **The v29 fold matches by name, once per arrival**, like rule 16's backfill: a debt without a
  person finds the live person of that name, or a person is made with the id `debt:<name>` and
  `updated_at` 1, so two phones that fold the same debt make the same person and any real edit wins
  a merge. It runs in the migration and after every import (`debtPeopleSql`), and moves no
  `updated_at` on the debts.
- **Friend groups are gone** (1.2.0): a couple is one person named "Ola & Max". `people.group_id`
  stays in the table and in backups, and nothing reads it.
- **None of the v29 columns is in `ROW_DEFAULTS`**: a backup from before leaves the phone's alone,
  and an older build ignores them (and shows a debt between friends as one of yours).

## 20. The bank's words and yours are two fields

What a bank notification said about a payment — the reference, the shop and town as printed, the
original currency — is `transactions.bank_note` (v23), written by the notification automation and
never edited in the app. `notes` is the person's own, and starts empty on an automation row. The
entry sheet shows the bank's text read-only under the note. A list row is two lines: titled by your
note, else by the payment's own words (`rowText`, `apps/mobile/src/lib/rowText.ts`), and under it
the category — with the shop beside it when a note took the title. The bank's full text, the place
and the rate are on the entry sheet. A shop's name is tidied for display only (`shopName`, core
`display.ts`: phone numbers dropped, a shouted name in title case); the stored `payee` and
`bank_note` are never rewritten.

- **Matching reads all three.** `payeeHistory`, recurring detection and `claimRecurring` look for a
  name in `payee`, `notes` and `bank_note`, so a row is still recognised by the bank's words after a
  note has been added to it.
- **Rows from before v23 are left alone.** They hold the bank's text in `notes`, possibly with the
  person's words typed into it, and there is no telling the two apart; rewriting them would also
  move `updated_at` and win merges nobody made (rule 15's lesson).
- **Before the app has migrated**, the automation writes the bank's text into `notes` as it always
  did (`KPStore.addTransaction` checks for the column), so nothing is lost on the way.
- **Not in `ROW_DEFAULTS`**: a backup from before v23 leaves the phone's text alone, and an older
  build ignores the column.

## 21. A shop is matched to a type, and the type to your category

A category's **types** (`categories.type`, v24) say what kind of thing it is — `food.groceries`,
`transport.parking` — whatever it is called, and it may be several: "Car" is fuel and parking. The
column holds a JSON list. The vocabulary is the ready-made categories' keys plus
any no preset seeds (`EXTRA_CATEGORY_TYPES`: `transport.bike` and `personal.cash` — `transport.parking`
was one until it became a ready-made category in 1.1.2), and a key is forever, like a preset's (rule 16). Several categories may carry the
same type; `categoryForShop` decides among them. 1.1.2 also split `bills.fees` (bank fees and
commissions) out of `bills.taxes`, renamed "Taxes & fees" to "Taxes" with the old names on
`FORMER_PRESET_NAMES`, and added `bills.services` and `personal.charity` — new keys, so onboarding seeds
them on a new phone. An existing one is offered them in Settings → Categories → Add ready-made
categories (`missingPresets`: a preset nothing was made from *and* no category of yours already is,
by type or by name), added only when ticked, into the folder of that name if there is one
(`seedCategories(db, lang, only)`).
Read it through `categoryTypes` (`packages/core/src/categoryTypes.ts`), never off the column, and
write it through `typesToStore`:

- a list on the row is what a person said (or accepted from a suggestion on Save); unknown keys are
  dropped, and a bare key — what the first 1.1.2 build wrote — is a list of one;
- `"[]"` (or the older `"none"`) is "no type, on purpose" — a ready-made category renamed into
  something else, or one of your own answered None ("Sodastream" is not a kind of shop). Only a
  *choice* writes it: `typesToStore(types, preset, chosen)` stores an empty list as NULL ("not said",
  still asking) unless the caller says it was chosen — the picker handing back nothing, or the types
  screen's "Not needed";
- NULL is "not said", and a ready-made category then answers with its `preset`. That is the whole
  migration for anyone already on the default categories: **nothing is backfilled**, no `updated_at`
  moves (rule 15's lesson), and a preset renamed to "Їжа вдома" is still groceries.

A category of your own has no type until one is saved. The editor and Settings → Categories →
Category types offer what its name suggests (`suggestCategoryTypes`, every language's names and
keywords — narrowed by the folder it is in, which also stands in for an empty name when the folder
is one kind of thing: "General" in "Car", never anything in "Shopping"), and the types screen,
failing that, what its payments suggest (`suggestTypesFromHistory`, last two years): a payee you
also pay from a typed category of *one* kind lends that kind ("Payments" to the landlord "Rent" is
paid to), else the shop list; only payments with a payee count, and a shop-list guess must also be a
good share of all the category's rows (a petrol station sells more than fuel). The editor writes on
Save; the types screen writes each pick as its picker closes, and "Use all suggestions" writes every
suggestion at once, with an Undo — in both, only the rows whose answer changes.

`packages/core/src/shops.ts` maps well-known shops (Poland, Ukraine, worldwide) to types, never to
categories; `categoryForShop` files the type into whichever of your live, pickable categories
carries it — the most specific when several do (fewest types), then the most used of the last 90
days. Three things are load-bearing:

- **History comes first and a shop list is only a guess.** The notification automation asks it after
  `payeeHistory` and before the word match and location; what it finds is logged pending as
  `"shortcut-guess"` (rule 9), so the first payment at a shop always waits for a yes, and after that
  it is history. The entry sheet only *offers* it, from the place name, marked suggested.
- **Whole words, longest first, the same on both sides.** `native/KPShops.swift` is generated from
  the list (`bun run scripts/shops.ts` in packages/core, with its own copy of `normalizeName`) and
  `test/shops.test.ts` fails when they drift. A marketplace that sells everything is left out.
- **Not in `ROW_DEFAULTS`**: a backup from before v24 leaves the phone's types alone, and an older
  build ignores the column. The state file carries each category's resolved `type` so the automation
  can match while the app owns the database (rule 10).

## 22. A forecast reads money, and keeps its settings on its own card

"Siriusia sees the future" (uk «Сірюсюкен баче майбутнє»; insight kind `forecast`, called Purrphecy
in the code) and the savings goal's forecast (`packages/core/src/forecast.ts`) write no money. They
read your pace — `moneyPace`: income less spending per complete period, every currency averaged over the same periods (from the first one anything happened in, in any currency — a salary that moved from złoty to dollars is not counted twice), money coming in under an expense category (a refund, savings taken back out) lowering spending rather than counting as income, money moved between two of
the accounts read left out (moved in from, or out to, one outside them counted, because for them it
arrived or left), a trip's spending counted (unlike the budgets) — and carry it forward.

The forecast speaks **one currency**: `paceIn` converts every currency's balance and average month
at the latest cached rate and adds them, because a salary paid in dollars and a life spent in złoty
is one person saving, not one currency losing money while another piles it up. A currency with no
rate yet is left out and named on the screen, never guessed. The currency is `params.future.currency`,
absent meaning the base currency; the accounts are `params.future.account_ids`, absent or empty
meaning every account that counts towards net worth.

What the calculators were left at — rates, years, a home's price, the habit weighed — lives in that
card's `params.future`, not in `meta`. It is a fact about that card, so it travels with the card in
backups and to the other device, and nothing has to be added to `BACKUP_META_KEYS` (rule 7). An
absent field means "the default, or your own numbers": `futureInputs` fills it in on every read, so
a stored value is only ever something a person chose.

A savings goal's optional `params.deadline` (YYYY-MM-DD) is the same kind of thing. A build from
before it ignores both keys, and shows a `forecast` card as one it does not know.

The habit Siriusia prices is `params.future.habit_tag_id` or `habit_category_id` — one at a time,
choosing one clears the other; a trip tag is never offered (rule 5).

A card built on Insights → Build your own is kind `custom`, and what it shows lives in
`params.block` (`BlockSpec`, `packages/core/src/blocks.ts`: what is measured, over what, when, how
it is drawn, and an optional limit to warn over). It is read through `blockOf`, which turns anything
it does not understand back into the default rather than breaking the card, and it reads the same
rows the other insights do: transfers and friends' shares left out (rule 23), one currency per
answer (rule 6). Nothing is written but the card; a warning is drawn on the card and sent nowhere.

## 23. A friend's share is theirs, and what they owe is what their rows add up to

You pay 120.00 for a dinner for three. The bank took 120.00, so the account says −120.00 — but only
40.00 was your dinner. A split with friends (`packages/core/src/people.ts`) writes the purchase as
several rows, like any split (rule 11): your part keeps the entry's id and its category, and each
friend's share is a row of its own carrying their `transactions.person_id` (v25), the purchase it was
carved from (`share_of`) and, if you listed them, what it was for (`items`, JSON `[{name,
amount_minor}]`). No category and no tags: a trip tag would count it against the trip. The rows
still add up to what left the account.

- **A row with a person is never your spending or your income.** Going out, it is their share;
  coming in, it is them paying you back. Every total leaves it out — `NO_PERSON`, added beside
  `transfer_id IS NULL` in budgets, insights, trips, detection and payee history (and its Swift copy
  in `KPShared`, guarded for a database from before v25). The forecast is the exception, as it is for
  debts (rule 19): money lent is money gone until it comes back, so a share counts as spent and a
  repayment nets it off.
- **What a friend owes is what their rows add up to** (`personBalances`), per currency, never across
  them. Nothing is stored. A repayment covers the share of the purchase it is pointed at
  (`share_of`) first, and whatever is left over covers the oldest (`coveredRows`).
- **"Mark as paid back"** on a friend's part of a bill's receipt (`markSharePaid`) writes a repayment
  of what is still open of that share, on the bill's account, pointed at that bill. A second tap
  writes nothing, and Undo deletes the row.
- **"Let it go" keeps the ids.** What is still owed — whatever `coveredRows` leaves open, newest
  first — loses its person and takes the purchase's category (`letItGo`). A share only partly paid
  is split in two: the paid part stays theirs, and the rest is a new row of yours.
- **A share never teaches a shop.** It carries the shop's name and no category, so payee history
  must not read it as "this shop has no category".
- **People are a synced table** (`people`: a name, the Contacts identifier they were picked from,
  colour, order, archived) and travel with backups. A file without the `people` key — every backup
  from before v25 — leaves the phone's people alone *even when replacing*; otherwise restoring one
  would wipe every friend while their rows still name them. A debt can name a person too
  (`debts.person_id`), so their page shows it beside their shares.
- **`to_split = 1`** marks a payment to be split later (`toSplitQueue`); writing a split clears it.
  What was worked out before "Later" — who was there, who paid, whose each receipt line was — waits
  in `transactions.split_draft` (v28, JSON `SplitDraft`, read through `splitDraft`, `bill.ts`). Since
  1.2.1 a split with friends keeps it on the purchase as how the bill was split, so opening the split
  again shows who had which line. It is never money: nothing counts it.
- **A bill split with friends is shown as one entry** (1.2.1). The list hides a friend's share whose
  purchase is live (`NOT_FOLDED_SHARE`, `packages/core/src/statement.ts`) and shows the purchase at
  what the bank took — your part plus the shares (`FRIENDS_OF_ROW`, `billMinor`); day totals and
  sorting read the same figure. Budgets and every other total still read the rows one by one. Edit
  on the purchase opens the whole bill: the shares are written back under their own ids (rule 1),
  new friends' shares are created, and a removed friend's share goes through `removeShare`.
- **Deleting a share keeps what was paid back** (`removeShare`, `people.ts`). A repayment covering it
  (`coveredRows`; one pointed at its purchase is freed first, then the newest) would otherwise stay linked to the purchase with nothing left to
  repay, and flip the balance into a debt the other way — the 1.2.0 bug that left a friend owing
  0,25 forever. The covering repayment loses its person and link and stays as plain income, or is
  cut down to the part that covered the deleted share. `undoRemoveShare` puts every row back.
- **A receipt's lines are sorted between people** (`shareBill`, `bill.ts`): yours, a friend's, or
  everyone's. Everyone's, and whatever the receipt does not account for, is divided equally between
  you and every friend whose amount was not typed. Only the totals are written; a friend's lines go
  into their share's `items`.
- **A friend may have paid.** Then nothing left your account and nothing is written on one: your
  part and every other friend's are debts owed to the payer (rule 19). Rows with
  `source = "paid-by"` are what builds before 1.2.0 wrote instead (your part as an expense, and a row
  of theirs going in); they are still read and counted as before.
- **A repayment belongs to a purchase.** Money back from a friend (`source = "repay"`, positive) and
  you paying one back (`"repay"`, negative) carry `share_of` = the oldest purchase still open that way
  (`repayTarget`), or the bill it was marked on, so they are listed with it (`purchaseLinks`; the
  bill's card shows what each friend paid back). Coverage is its own purchase first, then oldest
  first (`coveredRows`), the same rule as the balance. The transaction list leaves out every
  repayment and every `"paid-by"` row (`NOT_REPAYMENT`); they are seen on the purchase and on the
  friend's page, and deleted there. A friend is deleted only when no live row and no debt names them
  (`removePerson`, `packages/core/src/people.ts`; from their page or by a swipe on Debts), or their rows
  would be left naming nobody.
- **`budgets.people`** is who a trip or an event is with (JSON person ids, read through
  `budgetPeople`): the friends the entry sheet offers to split with while it runs.
- **None of the new columns is in `ROW_DEFAULTS`**: a backup from before v25 leaves the phone's
  links alone, and an older build ignores them.

## 24. A deposit is an account with terms

A deposit — money put away for a term at a rate — is an account of type `deposit` (v28), so its
money counts wherever an account's does, and putting money on it is a transfer ("Top up" on the
account is one into it). Its terms live on the account: `accounts.deposit`, JSON `DepositTerms`
(`rate_pct`, `ends`, optional `remind_days`), read through `depositOf` and written through
`depositToStore` (`packages/core/src/deposits.ts`), never off the column.

- **What it earns is worked out, never written.** The account page shows the interest to the end of
  the term (simple interest, `depositInterest`); Siriusia's "In 5 years" grows each deposit at its own
  rate, renewed yearly (`depositIn`). The interest itself is income when the bank pays it. "See how it grows" on
  a deposit's page opens its growth screen (`deposit/[id]`: `depositPath`, `depositStats`), which tries
  other times, rates, monthly top-ups, monthly compounding and a tax on interest (`afterTax`); its
  sliders are a what-if and write nothing.
- **Its end is a reminder.** `plannedDepositNotifications` asks for one a week before and one on the
  day, rebuilt with the other local notifications in one pass (`rescheduleRecurringNotifications`).
- **Not in `ROW_DEFAULTS`**: a backup from before v28 leaves the phone's terms alone, and an older
  build ignores the column (and shows a deposit as an account of a type it does not know: Other).

## 25. What leaves the phone is written down before it ships

The Privacy Policy (`docs/privacy-policy.md`) lists every request the app makes and every place data
is kept, and the Terms of Use (`docs/terms-of-use.md`) say what the app promises and what it does
not. Both were checked line by line against the code on 2026-12-01. They are only safe while they
stay true: a policy that says "never" about something the app now does is the one thing in them
that could be used against the developer.

So a change that does any of the following updates the English policy **in the same change**, then
`docs/uk/` (the build warns when a translation is older than its original), then `bun run site`:

- a new network request, or an old one sent in a new situation (a `fetch`, a `URLSession`, a map,
  a lookup through an Apple service) — what is sent, to whom, and when;
- a new permission or a new use of one (`app.json` usage strings and `infoPlist`);
- a new place data is kept or copied to: a file, a cache, the App Group, a backup, the watch, a
  widget, a notification, the lock screen;
- a new way for data to leave by the user's hand (a share sheet, an export, a copy);
- anything that reaches the developer (a crash reporter, analytics, a feedback form) — which the
  policy currently says does not exist, so it would need the policy *and* the App Store privacy
  label (`Data Not Collected`) and `PrivacyInfo.xcprivacy` changed before it ships;
- a paid feature, a new kind of estimate or advice-like output, or a new third-party brand shown in
  the app — the Terms' "What the app is for", "Price" and trademark sections.

The same goes for every other place the app describes itself: the App Store listing
(`packages/i18n/locales/<lang>/store.json`), the landing page (`site.json`), and the permission
prompts (`system.json`). None of them may promise more than the policy does. Write what the app is
designed to do, not an absolute ("is not sent to the developer", rather than "never leaves the
phone" when Apple, iCloud or the user's own share sheet can carry it). The one promise about the
future is deliberate: the app is free, with nothing unlocked by payment, now or later.

Change the date at the top of a document whenever its meaning changes, in every language.

## Handing an export to an AI to restructure

The workflow this is written for: export, have a model reorganise categories/tags/folders, import
back. What to tell it:

1. **Keep every `id`** you are not deliberately deleting (rule 1).
2. Rename and re-parent freely — `parent_id` is how a category joins a folder, and a folder is just a
   category with children (rule 5).
3. Do not touch `rates`, `settings`, or any `photo` field (rules 3, 4, 7). Leave `preset` as it is: a
   renamed category stops being translated on its own (rule 16), so there is never a reason to edit it.
   Leave `bank_ref` and an account's `numbers` alone too: they are how bank notifications find
   accounts and pair transfers (rule 18). And `debt_id`, and a debt's `person_id` and `other_id`: they are what a debt counts as paid and who owes whom (rule 19).
   And `bank_note`: it is what the bank said, which nothing else records (rule 20). And `person_id`,
   `share_of`, `items` and `split_draft`: they are what a friend owes you (rule 23). And an account's
   `deposit`: its rate and end (rule 24). And `split_of`: it is what makes a split one entry (rule 11). `type` may be
   set to any key of `CATEGORY_TYPES`, or `"none"` (rule 21).
4. Leave `amount_minor` and every transaction alone unless the point of the pass is the transactions.
   Leave `importance` alone too, or say nothing about it: a column the file omits keeps whatever the
   phone already had, but an `importance: 0` written over a marked category erases an answer only a
   person could give (rule 15).
5. Import with **Replace everything**, not Merge — otherwise the categories it removed survive
   (rule 2), and `updated_at` would have to be raised on every edited row for merge to take them.
6. The safety copy is written automatically; its name is in the result. Keep it until you are happy.
