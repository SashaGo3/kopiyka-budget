import type { Release } from "@kopiyka/core";
import type { MessageKey } from "@/i18n";

/**
 * What changed, in the user's words. Newest first; `version` must match `app.json` exactly, or the
 * entry is never shown (`releasesSince` compares against the running build).
 *
 * Three lists, and the split is the point: **Added** is something that was not there, **Improved**
 * is something that was there and is now better, **Fixed** is something that was wrong. A line that
 * does not obviously belong to one of the three is usually a line nobody needed to read.
 *
 * Write for someone who does not know the app's internals: "a transfer now shows both balances",
 * not "TransferRow renders both legs". Keep each release to a handful of lines — a changelog nobody
 * finishes is a changelog nobody reads. A release with nothing worth saying gets no entry at all
 * rather than an empty one.
 *
 * Give each line an `icon` (an SF Symbol) that says what the line is about at a glance; a bare
 * string still works and is drawn with a plain bullet.
 *
 * Each line's text is a **message key** (`whatsNew.notes.<version>.<line>`, in
 * packages/i18n/locales/<lang>/whatsNew.json), resolved when the sheet is drawn, so the notes are
 * read in the app's language — `note()` checks the key against the catalogue.
 */
const note = (key: MessageKey & `whatsNew.notes.${string}`, icon?: string) => ({ text: key, icon });

// 1.0.2 is the first App Store release, so it has nothing to be "new" against: its notes were
// dropped on 2026-09-28.
export const RELEASES: Release[] = [
  {
    version: "1.1.4",
    date: "2026-12-02",
    added: [
      note("whatsNew.notes.v1_1_4.ownRate", "arrow.left.arrow.right"),
      note("whatsNew.notes.v1_1_4.original", "dollarsign.arrow.circlepath"),
      note("whatsNew.notes.v1_1_4.privateMode", "eye.slash"),
      note("whatsNew.notes.v1_1_4.blocks", "square.stack.3d.up"),
      note("whatsNew.notes.v1_1_4.sorting", "arrow.up.arrow.down"),
    ],
    improved: [
      note("whatsNew.notes.v1_1_4.transferSheet", "rectangle.stack"),
      note("whatsNew.notes.v1_1_4.exchange", "bell.badge"),
      note("whatsNew.notes.v1_1_4.largeText", "textformat.size"),
      note("whatsNew.notes.v1_1_4.settings", "gearshape"),
      note("whatsNew.notes.v1_1_4.tabDrag", "hand.draw"),
      note("whatsNew.notes.v1_1_4.siriusia", "sparkles"),
      note("whatsNew.notes.v1_1_4.entrySheet", "arrow.up.right"),
      note("whatsNew.notes.v1_1_4.logButton", "plus.circle"),
      note("whatsNew.notes.v1_1_4.steady", "rectangle.and.pencil.and.ellipsis"),
    ],
    fixed: [
      note("whatsNew.notes.v1_1_4.dealNumber", "number"),
      note("whatsNew.notes.v1_1_4.editAmount", "pencil"),
      note("whatsNew.notes.v1_1_4.tabs", "rectangle.on.rectangle"),
    ],
  },
  {
    version: "1.1.3",
    date: "2026-11-29",
    added: [
      note("whatsNew.notes.v1_1_3.kyrgyz", "character.bubble"),
      note("whatsNew.notes.v1_1_3.receiptSplit", "doc.text.viewfinder"),
      note("whatsNew.notes.v1_1_3.whoPaid", "person.crop.circle.badge.checkmark"),
      note("whatsNew.notes.v1_1_3.deposits", "lock.square"),
      note("whatsNew.notes.v1_1_3.fiveYears", "sparkles"),
    ],
    improved: [
      note("whatsNew.notes.v1_1_3.later", "clock.arrow.circlepath"),
      note("whatsNew.notes.v1_1_3.repayments", "arrow.uturn.backward"),
      note("whatsNew.notes.v1_1_3.friendPage", "person.2"),
      note("whatsNew.notes.v1_1_3.groups", "person.3"),
      note("whatsNew.notes.v1_1_3.notifications", "bell.badge"),
      note("whatsNew.notes.v1_1_3.forecastYears", "chart.line.uptrend.xyaxis"),
    ],
    fixed: [
      note("whatsNew.notes.v1_1_3.friendInsets", "rectangle.inset.filled"),
      note("whatsNew.notes.v1_1_3.undoToast", "arrow.uturn.backward.circle"),
    ],
  },
  {
    version: "1.1.2",
    date: "2026-11-20",
    added: [
      note("whatsNew.notes.v1_1_2.forecast", "sparkles"),
      note("whatsNew.notes.v1_1_2.friends", "person.2"),
      note("whatsNew.notes.v1_1_2.receipts", "doc.text.viewfinder"),
      note("whatsNew.notes.v1_1_2.shops", "storefront"),
      note("whatsNew.notes.v1_1_2.calendar", "calendar"),
      note("whatsNew.notes.v1_1_2.types", "square.grid.2x2"),
      note("whatsNew.notes.v1_1_2.insights", "chart.bar.xaxis"),
      note("whatsNew.notes.v1_1_2.map", "map"),
      note("whatsNew.notes.v1_1_2.language", "character.bubble"),
      note("whatsNew.notes.v1_1_2.neverSuggest", "mappin.slash"),
      note("whatsNew.notes.v1_1_2.duo", "rectangle.split.2x1"),
      note("whatsNew.notes.v1_1_2.rename", "pencil"),
    ],
    improved: [
      note("whatsNew.notes.v1_1_2.amount", "equal.circle"),
      note("whatsNew.notes.v1_1_2.hints", "lightbulb"),
      note("whatsNew.notes.v1_1_2.undo", "arrow.uturn.backward"),
      note("whatsNew.notes.v1_1_2.order", "arrow.up.arrow.down"),
      note("whatsNew.notes.v1_1_2.taps", "hand.tap"),
      note("whatsNew.notes.v1_1_2.folder", "folder"),
      note("whatsNew.notes.v1_1_2.pickers", "keyboard"),
      note("whatsNew.notes.v1_1_2.drag", "arrow.up.and.down.and.arrow.left.and.right"),
      note("whatsNew.notes.v1_1_2.sheets", "rectangle.stack"),
    ],
    fixed: [
      note("whatsNew.notes.v1_1_2.rates", "dollarsign.arrow.circlepath"),
      note("whatsNew.notes.v1_1_2.graphite", "circle.lefthalf.filled"),
    ],
  },
  {
    version: "1.1.1",
    date: "2026-10-28",
    added: [
      note("whatsNew.notes.v1_1_1.tagPages", "tag"),
      note("whatsNew.notes.v1_1_1.launch", "sparkles"),
    ],
    improved: [
      note("whatsNew.notes.v1_1_1.dismissed", "xmark.circle"),
      note("whatsNew.notes.v1_1_1.tripEnds", "airplane.arrival"),
    ],
    fixed: [
      note("whatsNew.notes.v1_1_1.recurringNext", "calendar"),
      note("whatsNew.notes.v1_1_1.recurringCadence", "repeat"),
      note("whatsNew.notes.v1_1_1.recurringLinked", "checkmark.circle"),
    ],
  },
  {
    version: "1.1.0",
    date: "2026-10-17",
    added: [
      note("whatsNew.notes.v1_1_0.events", "party.popper"),
      note("whatsNew.notes.v1_1_0.transferPairs", "arrow.left.arrow.right"),
      note("whatsNew.notes.v1_1_0.checklist", "checklist"),
      note("whatsNew.notes.v1_1_0.catThemes", "cat"),
      note("whatsNew.notes.v1_1_0.insightDetails", "chart.bar"),
      note("whatsNew.notes.v1_1_0.budgetDetails", "chart.pie"),
      note("whatsNew.notes.v1_1_0.debtPayments", "person.2"),
      note("whatsNew.notes.v1_1_0.paymentIcons", "app.badge"),
      note("whatsNew.notes.v1_1_0.bankNote", "building.columns"),
      note("whatsNew.notes.v1_1_0.watchPending", "applewatch"),
      note("whatsNew.notes.v1_1_0.watchNote", "mic"),
      note("whatsNew.notes.v1_1_0.watchControl", "plus.circle"),
    ],
    improved: [
      note("whatsNew.notes.v1_1_0.search", "magnifyingglass"),
      note("whatsNew.notes.v1_1_0.transferAccounts", "arrow.up.arrow.down"),
      note("whatsNew.notes.v1_1_0.transferAmounts", "keyboard"),
      note("whatsNew.notes.v1_1_0.themes", "paintpalette"),
      note("whatsNew.notes.v1_1_0.tripLimit", "airplane"),
      note("whatsNew.notes.v1_1_0.suggestions", "repeat"),
      note("whatsNew.notes.v1_1_0.listTitles", "list.bullet"),
      note("whatsNew.notes.v1_1_0.watchFaster", "bolt"),
    ],
    fixed: [
      note("whatsNew.notes.v1_1_0.outside", "rectangle.portrait.and.arrow.right"),
      note("whatsNew.notes.v1_1_0.tripTag", "tag"),
      note("whatsNew.notes.v1_1_0.watchBudgetNames", "chart.pie"),
    ],
  },
  {
    version: "1.0.3",
    date: "2026-10-01",
    added: [
      note("whatsNew.notes.v1_0_3.ukrainian", "globe"),
      note("whatsNew.notes.v1_0_3.language", "gearshape"),
      note("whatsNew.notes.v1_0_3.categories", "folder"),
      note("whatsNew.notes.v1_0_3.themes", "paintpalette"),
    ],
  },
];
