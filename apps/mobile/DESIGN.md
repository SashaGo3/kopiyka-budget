# Rules for anything that draws

Read this before adding a screen, a sheet or a component. Every rule names the token or component
that carries it, so the answer is "use that", not "remember this". The shared pieces live in
`src/components/ui.tsx` and the tokens in `src/constants/theme.ts`. When a screen needs something
neither has, add it there, not to that screen.

## 1. Tokens, never literals

| What | Use | Never |
| --- | --- | --- |
| Colour | `C.*` (roles), `themeTone(hex)` for chrome squares, the user's own colour as chosen | `"white"`, `"#…"`, `rgba(…)` in a component |
| Spacing | `S.xs 4 · sm 8 · md 12 · lg 16 · xl 24 · xxl 32` | `padding: 10`, `gap: 6` |
| Radius | `R.sm 8 · md 12 · card 14 · lg 18 · xl 26 · pill 999` | `borderRadius: 17` |
| Text | `Type.*` (iOS text styles: size and weight together) | a bare `fontSize` |

Radius by job: a content card `R.card`, a button or a field `R.md`, anything pill-shaped or round
`R.pill`. A drawing at miniature scale (a chart bar, a theme swatch, a dot) takes the radius its
geometry needs.

A value the tokens do not have is a sign that the design needs a new role, not a one-off. Add the
token with a comment saying what it is for.

Exceptions: drawing on a photo or a map (the photo viewer, the camera) sits on black whatever the
theme, so its chrome may be white. Category, tag, account and person colours are the user's data:
the hue is theirs, but a category's icon and a tag are drawn through `userTone(hex)` (core
`userColors`), which moves the colour's lightness into the coloured-text band against the card, so a
pale peach reads in a light theme and a deep navy in a dark one (2026-12-07). Its `tile`, `wash` and
`rim` are the same ink at a fixed alpha; never append an alpha to the raw hex.

## 2. Colour has one job each

- **`C.tint` is a link or a tinted glyph; `C.tintFill` is the accent as a fill, and on it is always `C.onTint`.** They are one colour in every theme but Santa's dark side, where the fill is a deep red that would not read as
  text. In most dark themes the accent is light and `onTint` is dark, so white on the accent disappears; never
  assume either. `ConfirmBar`, `BigButton`, `Chip` (active) and the picker's Done do this already; copy them.
- **No blue.** The accent is the theme's; system blue appears nowhere (CONTRIBUTING.md).
- **Red is for money going out and for destroying things. Green is for money coming in. Orange is
  for a warning** (a budget gone over, Pending). None of them is ever used for decoration, and none
  is ever the only cue: a pending row has the clock and the word as well, and an expense has its
  minus sign.
- **Text contrast is held to APCA bands per role** (`packages/core/src/themeColors.ts`), the same in
  light and dark. Use `label` for what is read, `secondary` for the line under it, `tertiary` for
  captions and chevrons. Do not fix "faded" text by darkening one screen; change the band.
- **Text goes on a solid role.** Text on an alpha wash (`redSoft`, a `+ "22"` tint) is measured in
  `themeColors.ts`; a new wash needs its pair checked there too.

## 3. Type: one scale, iOS's own

`Type` in `theme.ts`: `largeTitle 34`, `title 22`, `title3 20`, `headline 17/600`, `body 17`,
`callout 15/600`, `footnote 13`, `caption 12/600`, `caption2 11/700`. That is the whole scale for
reading text. 14, 16, 18 and 19 are not on it (all moved onto it on 2026-11-18). Display numbers
(the keypad's keys, a sheet's hero amount, 26–54) are drawn larger on purpose and are the only
sizes off the scale.

- Changing numbers (money, counters, the keypad) use `fontVariant: ["tabular-nums"]`. `Money`
  already does; use `Money` for an amount, never a hand-formatted string.
- Weight 600 or 700 marks a title or a primary button, 500 a control label, 400 everything read.
  Nothing below 400.
- Uppercase is for section and stat labels only (`SectionHeader`, `StatPair`), tracked `0.4–0.5`.

## 4. Text never ends in "…"

The user's standing rule, and `test/buttons.test.ts` holds buttons to it.

- **Wrap, don't truncate.** No `numberOfLines` with the default tail ellipsis. If a line is too long,
  choose shorter words. A slot whose size is fixed (a key, a grid cell, a segment) uses
  `ButtonText fit`, which shrinks and then clips but never prints "…". A chart's label in a fixed
  slot shrinks the same way (`adjustsFontSizeToFit`).
- **A screen's large title shrinks to fit** (`native/KPLargeTitle.swift`): iOS cuts a long one with "…" and offers no way to wrap it, so every navigation bar sets a smaller large-title font, down to half size, for a title that does not fit. Nothing on a screen has to ask for it.
- **A word is never split.** A word wider than its button is cut wherever the line runs out
  ("розташуванн / я"). `ButtonText` catches that (`lib/wordBreak.ts`) and shrinks the label until it
  breaks only between words, so a button's words always go through `ButtonText`. It is still a
  fallback: a label that needs it wants a shorter word.
- **The one exception is a preview of free text**: a note or the bank's words under a list row or
  on the entry sheet (`TransactionList`, `transaction/[id]`, the split rows), which can be a whole
  receipt. Those keep their 2–3 lines, because the full text is one tap away. Names, titles and
  labels always wrap.
- **No "…" in strings.** No "Loading…" or "Backing up…" either: show a spinner
  (`ActivityIndicator`, `BusyOverlay` for a blocking write) and no sentence about it.
- **Say less.** One short line of explanation at most (`Footnote` / `ScreenNote`), with the rest
  behind its ⓘ. People are not stupid.

## 5. Words

- Buttons start with a verb: "Save", "Add expense", "Delete tag". No "OK", no "Yes".
- Sentence case everywhere, titles included.
- Toggles describe what happens when they are on ("Show balance", not "Hide balance off").
- An error says what failed and what to do next, without blame and without "Oops" or "!".
- Confirmations name the action and the thing ("Delete 'Groceries'?"), and the destructive button
  repeats the verb. For a reversible action, act first and offer `UndoToast` instead of asking.
- Every string goes through `t()` with a plural argument, never `n === 1 ? "" : "s"`
  (`packages/i18n`). Ukrainian runs about 30 % longer than English. Lay out for that.

## 6. Every control: one shape, one name

- **Press feedback is `Tap`.** Anything tappable that has no pressed look of its own is a `Tap`
  (dims to 0.45, eases back), not a bare `Pressable` with a hand-rolled `opacity: 0.6`. Rows
  highlight with `C.fill` (`Row`). Cards and keys scale (`PressCard`, the keypad). Those are the only
  three answers.
- **Every control has `accessibilityRole` and `accessibilityLabel`.** The label is what VoiceOver
  reads *and* what the Maestro flows and the screenshot pipeline tap (CONTRIBUTING.md). It starts
  with the visible words. An icon-only button names the action ("Delete photo"), never the glyph.
  State goes in `accessibilityState` (`selected`, `disabled`, `checked`, `expanded`).
- **Targets are at least 44 pt.** Grow the target, not the drawing: `hitSlop` on a small glyph,
  `minHeight: 44` on a row-like control. Targets never overlap.
- **Disabled is drawn at `opacity: 0.4`**, keeps its place, and never scales on press.
- **A hold is never the only way.** A long-press gets an `accessibilityActions` twin, as `Chip` and
  the transaction row do. A drag gets a button that does the same thing (`ReorderList`).

## 7. The pieces to build from

| Need | Use |
| --- | --- |
| A sheet | `SheetFrame`: information on top, every input in the bottom bar |
| A sheet's title bar | `ModalHeader` (text actions) or `PickerHeader` (a picker's Done count) on `HeaderBar` |
| A picker | `PickerList` / `PickerSections` + `PickerHeader` + `PickCheck`. Never hand-built |
| An amount, a category, tags, a note | the `pick/*` sheets (`pick/amount` with `kind`). Reuse them; never a bespoke editor |
| A group of rows | `Card` holding `Row` / `ToggleRow`, with `SectionHeader` above it and `Footnote` below. `Card` has no padding of its own: a row built by hand inside it pads itself (`S.lg`), or the text touches the card's edges (`test/layout.test.ts`) |
| The main action | `BigButton` or `ConfirmBar`. One per screen |
| Choices | `Chip` in `ChipRow` (wrapping) or `ChipGrid` (fixed cells), `Segmented` (`src/kit/Segmented.tsx`) for 2–4 modes |
| Delete | `DeleteRow` under the confirm bar, plus a confirmation or an undo |
| Anything pressable with a shape of its own | `Raised flat` (`src/kit/Raised.tsx`); `Raised` without `flat` only for the main action (rule 11) |
| A card | `Card` / `Surface` (`src/kit/Surface.tsx`) |
| A round symbol button | `IconButton` |
| An on/off | `Switch` (`src/kit/Switch.tsx`, via `ToggleRow`) — never React Native's |
| An alert or an action sheet | `Alert` / `ActionSheetIOS` from `@/kit/Dialog` — same signatures as React Native's, drawn by `DialogHost` |
| A day, a time | `DayCalendar` (`/pick/date`), `TimeWheel` (`/pick/time`), `RangeCalendar` for a span — never SwiftUI's `DatePicker` |
| A value on a scale | `Slider` (`src/kit/Slider.tsx`): the thumb moves on the UI thread, a tick per step, adjustable for VoiceOver |
| A text field | `Field` (`src/kit/Field.tsx`): a recessed well, the system's input inside it; `icon` for a search, `trailing` for a spinner |
| A sheet's Save or Done | `ModalHeader` / `PickerHeader` draw it as a raised accent pill; Cancel beside it is a raised plain pill (2026-12-03), as are a dialog's buttons |
| A card of rows (a day of transactions) | rows on one flat face, rounded at the ends; tints (pending, pressed) lie over the face |
| The tab bar | `TabBar` (`src/kit/TabBar.tsx`), set in `app/(tabs)/_layout.tsx`. A tab's list shrinks it with `useTabBarScroll` (or `useScrollHide`); a pushed screen hides it, and floating buttons ask `useOverTabBar` where to stand |
| A saved entry | `/receipt/[id]`: read-only, Edit opens the entry sheet over it. Pending entries open the sheet directly |
| A bar whose one button is the screen's main action (Add, Approve all) | `BarButton primary` |
| A button in a native header | `IconButton` through `ownHeaderItems` (no system glass around it) |
| A picker's rows | on one card: `cardCell(index, count)` around each row |
| What a list is filtered by | `filterChips` (`lib/filters.ts`): one chip each, with its symbol and an × — the Transactions strip and the filter sheet read the same list |
| Money | `Money`, `AmountPill` (red/green/orange wash), `StatPair` for the two totals |
| A category, tag or person | `CategoryIcon` / `CategoryIconStack`, `TagPill`, `PersonAvatar` |
| Nothing to show | `Empty`, with an `action` when the app caused the emptiness (a filter, a scope) |
| A blocking write | `runBusy` + `BusyOverlay` |
| Undo after a change | `offerUndo`; `UndoToast` stands above every floating button and bottom bar on screen (`useHoldClearance`, `lib/floatClear.ts`), never over them |
| Moving the caret in a typed amount | `CaretDrag` around the amount: drag left for whole units, right for cents (the decimal key does the same) |

## 8. Layout

- **Group with space before lines.** The gap between groups is at least twice the gap inside one
  (rows touch, cards sit `S.lg`–`S.xl` apart). Separators only between rows of one `Card`.
- **One inset.** Cards and buttons sit `S.lg` (16) from the screen edge. Section labels and
  footnotes line up with the text inside the card, `S.xl` (24).
- **One primary action per view.** It is the filled one. Everything else is a chip, a row or a text
  link. More than three secondary actions go behind a menu.
- **Text containers grow.** `minHeight`, never `height`, on anything holding text, so a large
  Dynamic Type size or a Ukrainian label makes the control taller instead of overlapping it.
- **iPad keeps a phone's measure** (`screenContentStyle`, `CONTENT_MAX_WIDTH`).
- **Sides are a safe area too.** The folded iPhone Duo keeps its camera, clock and tab bar in a strip
  down one side (about 84 pt). A tab's pushed screen gets clear of it through its stack's
  `useScreenContentStyle()`; every screen of the root stack, sheets and modals included, through the
  root layout's `screenLayout`, which wraps it in `ClearOfSides` (it pads only by the actual overlap,
  because inside a presented screen the inset reads 0). A screen that places its own sides goes on
  `OWN_SIDES` there: a `SheetFrame` sheet pads only its top, so the keypad keeps the full width. Never do symmetric math on
  insets (`width - insets.left * 2`), and branch on the window's width, never on the device.

- **Anything that fades in has a solid background** (`C.card`, a hairline): a toast or a banner over
  the screen. `test/layout.test.ts` holds the card inset.
- **A new or reworked screen is looked at before it is handed over**: screenshots in light and dark
  and at the largest text size. Typecheck and tests cannot see an edge a row runs into.

## 9. Dynamic Type

Text scales with the phone's setting, **up to Accessibility Medium (about 1.8×)**: anything larger
is drawn at that size (`native/KPTextSize.swift`, the one value React Native reads). At the three
largest sizes (2.6–3.6×) no row could hold its words, and the user chose a layout that holds over
those sizes (2026-12-02). Do not switch scaling off (`allowFontScaling={false}` is for glyphs that are
drawings: an emoji icon, initials in an avatar, a logo). A `maxFontSizeMultiplier` belongs only on
chrome with no room to grow (header actions, badges, keypad keys: `1.3`). From `useLargeText()`
(1.6× and up) a row puts its amount under its title instead of beside it.

Check a new screen at the largest accessibility size, in light and dark (CONTRIBUTING.md).

## 10. Motion

- **Only through Reanimated.** Its animations follow the system's Reduce Motion on their own. With
  RN `Animated`, check `reduceMotion()` (`src/lib/motion.ts`) and jump to the end value.
  `ProgressBar` and `FadeIn` show the pattern.
- **Under Reduce Motion, nothing travels.** A fade or a brief press scale may stay. Slides, lifts and
  pulses go (`IncomingRow` holds still).
- **Short and calm.** Press feedback lasts 70–240 ms. An entrance takes about 300 ms with an ease-out.
  Springs do not bounce. Repeating motion appears only while something is truly in progress.
- **Motion is never the only signal.** Whatever animates also leaves a colour, an icon or a word behind.

## 11. Flat and quiet; raised only for what commits

The app icon is a rounded К casting a hard, unblurred shadow down and to the right. That extrusion is
the app's accent, and like the accent colour it is spent sparingly: a screen where every card and chip
cast one read as clutter (2026-12-02). So almost everything is flat, and only a few things are raised.

- **Raised** (`Raised`, a face over a solid extrusion): the screen's one main action (`BigButton`,
  `ConfirmBar`'s Save, Log, onboarding's Continue), a sheet's Save or Done in its header, the tab bar,
  a dialog floating over everything (`Surface raised`), and — the user's call on 2026-12-03 — the
  Transactions strip's Filter, sort and filter chips (`Chip raised`, `Extrude.control`) and the cards
  of the Settings tab (`Card raised`, outlined in `C.line` like the tab bar). Since 2026-12-03 also
  every small control that sits on a page rather than in a list: the floating bar buttons
  (`BarButton`), `IconButton` (flat only in a native header, which clips the extrusion), the month and
  account pills (`PeriodPill`, `ScopePill`), and the chosen segment of `Segmented` — a sliding accent
  pill on a recessed track, dragged like the tab bar's. A pill and its extrusion share their slot, so
  the extrusion never hangs past the rounded ends of the track or bar it sits in.
- **Tilt:** the tab bar's and Log's extrusions lean a couple of points as the phone tilts and ease
  back when it is held still (`kit/tilt.ts`, gravity on the UI thread, still under Reduce Motion).
  Nothing else uses it: one stereo cue is a detail, everything leaning is seasickness.
- **Flat** (`Raised flat`, `Surface`): every card, chip in a sheet, keypad key and
  banner. A flat control dims while pressed (`FLAT_PRESSED_OPACITY`); a card is set apart from the page
  by its colour alone. Flat is also the cheap path: a plain `Pressable`, no animation state per
  instance, one view instead of two.
- **No blur, no glass.** A blur under a scrolling list is drawn again on every frame; the fade behind a
  bottom bar is a plain gradient to the page colour.
- **The extrusion is a View, never an iOS shadow.** `shadowRadius` re-renders offscreen on every
  frame something moves; a solid layer is one more rectangle.
- **How far:** `Extrude.control` (3, 4) for a header's pill, `Extrude.card` (4, 5) for the tab bar
  and a dialog, `Extrude.hero` (5, 6) for the main action. Leave that much room to the right and below.
- **What colour:** `C.deep` under anything filled with the accent, `C.edge` under everything else,
  `C.line` to outline a surface. None of them ever carries text (`packages/core/src/themeColors.ts`).
- **Pressed, a raised control sinks** into its extrusion (90 ms in, 160 ms out, a transform on the UI
  thread); under Reduce Motion it dims instead.
- **Placement goes on the wrapper.** A raised `Raised` or `Surface` splits `style`: margins, flex and
  size place the wrapper, everything else draws the face (`splitPlacement`).
- **A title may carry the icon's depth** (`textDepth()` in `theme.ts`, `"hero"` for a big total): a
  hard text shadow in `C.edge`, no blur. Sheet titles (`HeaderBar`), `Title`, onboarding and the
  receipt's total have it; reading text never does.
- **SF Rounded for titles, numbers, the words on buttons and a row's name** (`Fonts.rounded`, the
  `Type` roles from `callout` up, screen titles through `headerTitleFonts`, `Row`'s title since
  2026-12-03); longer reading text (subtitles, notes, footnotes) stays in SF Pro.
- **UIKit's own controls are not used where the kit has one.** `test/kit/dialog.test.ts` fails on
  a React Native `Alert`, `ActionSheetIOS` or `Switch` imported outside `src/kit`. What iOS does
  better underneath stays native: sheet presentation, text input and the keyboard, SF Symbols,
  haptics, the share sheet, pickers for photos, and VoiceOver.

