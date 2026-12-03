import { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { pairTransfers } from "@/lib/transferRows";
import { Pressable, RefreshControl, SectionList, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import * as Haptics from "expo-haptics";
import Animated, { FadeIn, FadeInLeft, FadeInRight, interpolate, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming, type SharedValue } from "react-native-reanimated";
import { ENTER_MS, keepsPosition } from "@/lib/listMotion";
import { NOT_REPAYMENT, formatMinor, jsonIds, paidAmountMinor, shopName, type Transaction } from "@kopiyka/core";
import { useQuery, useFreshOnFocus } from "@/store";
import { useCloudRefresh } from "@/lib/backup";
import { AmountPill, CategoryIcon, Empty, Money, TagPill, useLargeText } from "@/components/ui";
import { C, R, S, themed, Fonts } from "@/constants/theme";
import { dayLabel, humanDayTime, timeLabel, todayLocal } from "@/lib/dates";
import { useIncoming } from "@/lib/incoming";
import { t } from "@/i18n";
import { catName, acctName } from "@/lib/names";
import { rowText } from "@/lib/rowText";
import { PersonAvatar } from "@/components/PersonAvatar";

interface TagRef { id: string; name: string; color: string | null }

export interface TxRow extends Transaction { currency: string; account_name: string; category_name: string | null; parent_name: string | null; cat_preset: string | null; parent_preset: string | null; cat_names: string | null; parent_names: string | null; cat_icon: string | null; cat_color: string | null; parent_icon: string | null; parent_color: string | null; source: string | null;
  /** Who the debt this row pays is with (`debt_id`); null when it is not a debt payment. */
  debt_person: string | null;
  /** The friend a share or a repayment is with (`person_id`, DATA.md rule 23); null otherwise. */
  person_name: string | null; person_color: string | null;
  /** Where a transfer went, when both its legs are listed and folded into this one (lib/transferRows.ts). */
  to_account?: string; to_amount?: number; to_currency?: string }

export function useTransactions(where: string, params: (string | number)[] = [], limit = 500) {
  useFreshOnFocus();
  return useQuery((db) => db.all(
    `SELECT t.*, a.currency, a.name AS account_name, c.name AS category_name, p.name AS parent_name, c.preset AS cat_preset, p.preset AS parent_preset, c.names AS cat_names, p.names AS parent_names, c.icon AS cat_icon, c.color AS cat_color, p.icon AS parent_icon, p.color AS parent_color, d.person AS debt_person, pp.name AS person_name, pp.color AS person_color
     FROM transactions t JOIN accounts a ON a.id=t.account_id
     LEFT JOIN categories c ON c.id=t.category_id LEFT JOIN categories p ON p.id=c.parent_id LEFT JOIN debts d ON d.id=t.debt_id LEFT JOIN people pp ON pp.id=t.person_id
     WHERE t.deleted=0 AND ${NOT_REPAYMENT} AND ${where} ORDER BY t.date DESC, t.rowid DESC LIMIT ${limit}`, params) as unknown as TxRow[], [where, ...params]);
}

/**
 * The row's category and its folder as the app shows them: a ready-made category in the app's
 * language until it is renamed (DATA.md rule 16). `category_name` / `parent_name` stay the stored
 * names — what the icon guess and search read.
 */
export function rowCategory(tx: Pick<TxRow, "category_name" | "parent_name" | "cat_preset" | "parent_preset"> & Partial<Pick<TxRow, "cat_names" | "parent_names">>): { name: string | null; parent: string | null } {
  return {
    name: tx.category_name ? catName({ name: tx.category_name, preset: tx.cat_preset, names: tx.cat_names }) : null,
    parent: tx.parent_name ? catName({ name: tx.parent_name, preset: tx.parent_preset, names: tx.parent_names }) : null,
  };
}

export function groupByDay(rows: TxRow[]) {
  const map = new Map<string, TxRow[]>();
  for (const r of rows) { const d = r.date.slice(0, 10); (map.get(d) ?? map.set(d, []).get(d)!).push(r); }
  return [...map].map(([day, data]) => ({ title: dayLabel(day), day, data, total: data.filter((r) => !r.transfer_id).reduce((a, r) => a + r.amount_minor, 0), currency: data[0]?.currency ?? "" }));
}

/** How the Transactions list and Search can be ordered. `date` and `oldest` keep the days; the rest list rows flat. */
export const TX_SORTS = ["date", "oldest", "amount", "smallest", "name"] as const;
export type TxSort = (typeof TX_SORTS)[number];
export const sortIsFlat = (s: TxSort) => s !== "date" && s !== "oldest";

/** `rows` arrive newest first. */
export function sortRows(rows: TxRow[], sort: TxSort): TxRow[] {
  switch (sort) {
    case "date": return rows;
    case "oldest": return [...rows].reverse();
    case "amount": return sortByAmount(rows);
    // The smallest sums first, transfers still last: the coffees and the fees.
    case "smallest": { const rank = (t: TxRow) => (t.transfer_id ? 1 : 0); return [...rows].sort((a, b) => rank(a) - rank(b) || Math.abs(a.amount_minor) - Math.abs(b.amount_minor)); }
    // By who was paid (or the note, when there is no shop), A to Z; newest first within one name.
    case "name": {
      const key = (t: TxRow) => (t.payee || t.notes || "").trim().toLocaleLowerCase();
      return [...rows].sort((a, b) => { const x = key(a), y = key(b); return x === y ? 0 : !x ? 1 : !y ? -1 : x.localeCompare(y); });
    }
  }
}

/** Highest income first, then the largest expenses; transfers last. Used by the "by amount" sort. */
export function sortByAmount(rows: TxRow[]): TxRow[] {
  const rank = (t: TxRow) => (t.transfer_id ? 2 : t.amount_minor >= 0 ? 0 : 1);
  return [...rows].sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? b.amount_minor - a.amount_minor : Math.abs(b.amount_minor) - Math.abs(a.amount_minor)));
}

/**
 * Budget Flow style rows: note (or category) as title, account · category below, time and amount pill on the right.
 * Text wraps instead of being cut off, so the whole note and category path are readable in the list.
 * `flat` drops the day grouping (for amount sorting) and shows the day on each row instead.
 * `resetKey` remounts the list so it starts from the very top again (with the large title expanded).
 * With `selected` set the list is in selection mode: rows show a check circle and tapping toggles them.
 * `onSelect` is how it is entered: touching and holding a row (there is no Select button), which
 * starts selection mode with that row chosen.
 * `enterFrom` slides the rows (and the empty message) in from that side as they mount — set by the
 * caller for a moment after it switches months, and cleared again, so rows mounted later by
 * scrolling simply appear.
 */
export function TransactionList({ rows, header, empty, showAccount = true, resetKey, flat, onScroll, selected, onToggle, onSelect, onSelectMany, keyboardDismissMode, incoming, enterFrom, scrollEnabled = true }: {
  rows: TxRow[]; header?: React.ReactElement; empty?: React.ReactElement; showAccount?: boolean; resetKey?: string; flat?: boolean; onScroll?: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
  selected?: Set<string>; onToggle?: (id: string) => void; onSelect?: (id: string) => void;
  /** Replaces the whole selection: given, touch and hold then slide selects every row the finger passes (as Photos does). */
  onSelectMany?: (ids: Set<string>) => void;
  keyboardDismissMode?: "none" | "on-drag" | "interactive";
  /** Show the placeholder row while a bank notification is being read (lib/incoming.ts). Only for a list by date that a new payment would land at the top of. */
  incoming?: boolean;
  enterFrom?: "left" | "right" | null;
  /** Off while something over the list is being dragged (the Log button): the drag is not a scroll. */
  scrollEnabled?: boolean;
}) {
  const still = useReducedMotion();
  const entering = enterFrom && !still ? (enterFrom === "right" ? FadeInRight : FadeInLeft).duration(ENTER_MS) : undefined;
  // A row that was not in the list a moment ago (just logged, a notification's payment, a merge)
  // fades in where it lands; rows scrolled into view are not new and just appear.
  const [track, setTrack] = useState({ rows, key: resetKey, fresh: new Set<string>() });
  if (track.rows !== rows || track.key !== resetKey) {
    const before = new Set(track.rows.map((r) => r.id));
    setTrack({ rows, key: resetKey, fresh: track.key === resetKey ? new Set(rows.filter((r) => !before.has(r.id)).map((r) => r.id)) : new Set() });
  }
  const reading = useIncoming() && !!incoming && !flat && !selected;
  const sections = useMemo(() => {
    // A transfer's two legs are one operation, so one row (lib/transferRows.ts).
    const paired = pairTransfers(rows);
    const out = flat ? [{ title: "", day: "", data: paired, total: 0, currency: "" }] : groupByDay(paired);
    if (!reading) return out;
    // One placeholder, at the top of today, where the payment it stands for will land.
    const today = todayLocal();
    if (out[0]?.day === today) return [{ ...out[0], data: [INCOMING, ...out[0].data] }, ...out.slice(1)];
    return [{ title: dayLabel(today), day: today, data: [INCOMING], total: 0, currency: "" }, ...out];
  }, [rows, flat, reading]);
  const selecting = !!selected;
  // Switching selection mode re-renders no row: the check circle and the chevron slide on the UI
  // thread from one shared value, and a tap asks `mode.on` what it means. Only the accessibility
  // role follows, in a deferred render once the slide is under way.
  const progress = useSharedValue(selecting ? 1 : 0);
  const on = useRef(selecting);
  const scroller = useMemo<DragScroller>(() => ({
    offset: () => held.offset(),
    scrollTo: (y) => held.listRef.current?.getScrollResponder()?.scrollTo({ y, animated: false }),
    frame: () => {
      let f: { top: number; bottom: number } | null = null;
      held.listRef.current?.getScrollResponder()?.getNativeScrollRef()?.measureInWindow((_x, y, _w, h) => { f = { top: y, bottom: y + h }; });
      return f;
    },
    release: () => held.release(),
  }), []); // eslint-disable-line react-hooks/exhaustive-deps -- `held` is read when called
  const drag = useDragSelect(sections, selected, scroller, onSelectMany);
  const mode = useMemo<SelectMode>(() => ({ progress, on, cells: drag.cells, drag: drag.handlers }), [progress, drag.cells, drag.handlers]);
  useLayoutEffect(() => { on.current = selecting; }, [selecting]);
  useEffect(() => { progress.set(withTiming(selecting ? 1 : 0, { duration: 240 })); }, [selecting, progress]);
  const a11ySelecting = useDeferredValue(selecting);
  const top = useRef<View>(null);
  // Position keeping only once scrolled into the rows (lib/listMotion.ts `keepsPosition`): at the
  // top it pushed a list that had just gone short down past its resting place.
  // Tied to the list it was measured on: a new month is a new list (`resetKey`), resting at its top.
  const [kept, setKept] = useState<{ list: string | undefined; on: boolean }>({ list: resetKey, on: false });
  const keep = kept.list === resetKey && kept.on;
  const watchKeep = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const on = keepsPosition(e.nativeEvent.contentOffset.y);
    setKept((k) => (k.list === resetKey && k.on === on ? k : { list: resetKey, on }));
    onScroll?.(e);
  }, [onScroll, resetKey]);
  const held = useHeldScroll(selecting, resetKey, top, watchKeep);
  const { listRef, onListScroll, holdHandlers } = held;
  // Pull to refresh: re-read the database (a Shortcut automation or the watch writes into it while
  // the app is in the background, and nothing tells JS about that) and look in iCloud for what
  // another device has backed up. Budgets pulls on the same hook, so the gesture means one thing.
  const { refreshing, onRefresh } = useCloudRefresh();
  // Tags loaded once; resolved per row into a stable Map so the tags array a row gets doesn't
  // change reference (and TxItem doesn't re-render) unless that row's tags or the tags table did.
  const tagsById = useQuery((db) => new Map(db.all<{ id: string; name: string; color: string | null }>(
    `SELECT id, name, color FROM tags WHERE deleted=0`).map((r) => [r.id, { name: r.name, color: r.color }])));
  const tagsFor = useMemo(() => {
    const map = new Map<string, TagRef[]>();
    for (const tx of rows) map.set(tx.id, jsonIds(tx.tag_ids).flatMap((id) => { const tag = tagsById.get(id); return tag ? [{ id, name: tag.name, color: tag.color }] : []; }));
    return map;
  }, [rows, tagsById]);
  return (
    <SectionList
      key={resetKey}
      ref={listRef}
      scrollEnabled={scrollEnabled && !drag.active}
      sections={sections}
      keyExtractor={(tx) => tx.id}
      contentInsetAdjustmentBehavior="automatic"
      onScroll={onListScroll}
      scrollEventThrottle={16}
      keyboardDismissMode={keyboardDismissMode}
      keyboardShouldPersistTaps="handled"
      {...holdHandlers}
      // A row written while the list is open — a Shortcut's payment, the watch, another device's
      // merge — lands above whatever is on screen, and iOS kept the offset, so everything under the
      // finger slid down a row for every write the automation made. The first thing visible (the
      // header while the list rests at the top, otherwise a row) stays where it is instead.
      maintainVisibleContentPosition={keep ? MAINTAIN_POSITION : undefined}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 220 }}
      // `top` marks the content's first point, so the list can tell where it rests before it has ever scrolled.
      ListHeaderComponent={<><View ref={top} collapsable={false} />{header}</>}
      // The caller knows what it filtered by, so it can say why there is nothing here.
      ListEmptyComponent={<Animated.View entering={entering}>{empty ?? <Empty title={t("transactions.empty.title")} hint={t("transactions.list.emptyHint")} />}</Animated.View>}
      stickySectionHeadersEnabled={false}
      // Fewer rows mounted off-screen: switching selection mode re-renders every mounted row.
      windowSize={7}
      initialNumToRender={14}
      maxToRenderPerBatch={14}
      renderSectionHeader={({ section }) => section.title ? <Animated.Text entering={entering} style={styles.sh}>{section.title}</Animated.Text> : <View style={{ height: S.sm }} />}
      renderSectionFooter={({ section }) => section.total !== 0 ? <Text style={styles.sum}>{t("transactions.list.sum")} <Money minor={section.total} currency={section.currency} style={[styles.sumVal, { color: section.total < 0 ? C.red : C.green }]} /></Text> : <View style={{ height: S.sm }} />}
      renderItem={({ item: tx, index, section }) => tx === INCOMING ? <IncomingRow first={index === 0} last={index === section.data.length - 1} /> : (
        <Animated.View entering={entering ?? (track.fresh.has(tx.id) ? NEW_ROW : undefined)}>
          <TxItem tx={tx} tags={tagsFor.get(tx.id) ?? EMPTY_TAGS} flat={!!flat} showAccount={showAccount} first={index === 0} last={index === section.data.length - 1}
            mode={mode} a11ySelecting={a11ySelecting} on={selected?.has(tx.id) ?? false} onToggle={onToggle} onSelect={onSelect} />
        </Animated.View>
      )}
    />
  );
}

const EMPTY_TAGS: TagRef[] = [];
const NEW_ROW = FadeIn.duration(260);
/** The placeholder's place in a section: never a real row, told apart by identity. */
const INCOMING = { id: "__incoming__", date: "", amount_minor: 0, transfer_id: null } as unknown as TxRow;

/**
 * A payment on its way: a row's shape with nothing in it yet, breathing gently, until the row the
 * automation writes takes its place (lib/incoming.ts). Still with Reduce Motion.
 */
function IncomingRow({ first, last }: { first: boolean; last: boolean }) {
  const still = useReducedMotion();
  const pulse = useSharedValue(1);
  useEffect(() => { if (!still) pulse.value = withRepeat(withTiming(0.45, { duration: 750 }), -1, true); }, [still, pulse]);
  const breathe = useAnimatedStyle(() => ({ opacity: pulse.value }));
  return (
    <View style={styles.cell}>
    <View style={[styles.item, first && styles.first, last && styles.last, !first && styles.divider]}
      accessible accessibilityLabel={t("transactions.list.incomingA11y")}>
      <Animated.View style={[styles.incoming, breathe]}>
        <View style={styles.ghostIcon} />
        <View style={styles.text}>
          <View style={[styles.ghostLine, { width: "55%" }]} />
          <View style={[styles.ghostLine, styles.ghostSub, { width: "35%" }]} />
        </View>
        <View style={styles.ghostPill} />
      </Animated.View>
      <View style={styles.slot} />
    </View>
    </View>
  );
}
const MAINTAIN_POSITION = { minIndexForVisible: 0 };

/**
 * Every write re-reads the list, and every row comes back as a new object even when nothing in it
 * changed, so the default memo re-rendered every mounted row on every write. A row's fields are all
 * plain values, and its tags a short list: compared one by one, only the rows that actually changed
 * render again.
 */
function sameItem(a: Parameters<typeof TxItemView>[0], b: Parameters<typeof TxItemView>[0]): boolean {
  for (const k of Object.keys(a) as (keyof typeof a)[]) {
    if (k === "tx") continue;
    if (k === "tags") {
      if (a.tags.length !== b.tags.length || a.tags.some((x, i) => x.id !== b.tags[i]!.id || x.name !== b.tags[i]!.name || x.color !== b.tags[i]!.color)) return false;
      continue;
    }
    if (a[k] !== b[k]) return false;
  }
  if (a.tx === b.tx) return true;
  const ka = Object.keys(a.tx) as (keyof TxRow)[];
  if (ka.length !== Object.keys(b.tx).length) return false;
  return ka.every((k) => a.tx[k] === b.tx[k]);
}

/** Selection mode as the rows see it: a stable object, so entering or leaving it changes no row's props. */
interface SelectMode { progress: SharedValue<number>; on: RefObject<boolean>; cells: RefObject<Map<string, View>>; drag: RefObject<DragHandlers | null> }

interface DragHandlers { start: (id: string) => void; move: (pageY: number) => void; end: () => void }

/**
 * Touch and hold a row, then slide: every row between it and the finger takes the held row's new
 * state, and a row the finger leaves again goes back to what it was (2026-12-03, as in Photos). The
 * list stands still while the finger is down, so the rows are measured once, when the hold lands.
 * The rows report the finger themselves (`onTouchMove` reaches the view a touch began in whoever
 * holds the responder), so nothing wraps the list and the large title keeps tracking it.
 */
/** How the drag reaches the list it scrolls. */
interface DragScroller { offset: () => number; scrollTo: (y: number) => void; frame: () => { top: number; bottom: number } | null; release: () => void }

/** How near the list's top or bottom edge the finger starts it scrolling, and how fast at the very edge (points a frame). */
const EDGE = 72;
const EDGE_SPEED = 14;

function useDragSelect(sections: { data: TxRow[] }[], selected: Set<string> | undefined, scroller: DragScroller, onSelectMany?: (ids: Set<string>) => void) {
  const [active, setActive] = useState(false);
  // Filled in after each render; the rows read them only from their own event handlers.
  const cells = useRef(new Map<string, View>());
  const handlers = useRef<DragHandlers | null>(null);
  useLayoutEffect(() => {
    if (!onSelectMany) { handlers.current = null; return; }
    type St = { anchor: string; last: string; base: Set<string>; target: boolean; y: number; edge: { top: number; bottom: number } | null; timer: ReturnType<typeof setInterval> | null };
    const prev = handlers.current as (DragHandlers & { state?: () => St | null }) | null;
    let st: St | null = prev?.state?.() ?? null;
    // Read from the rows as they are now, so a payment landing mid-drag shifts nothing.
    const order = () => sections.flatMap((x) => x.data).filter((r) => r !== INCOMING).map((r) => r.id);
    const hitAt = (pageY: number): string | null => {
      let id: string | null = null;
      for (const [cid, v] of cells.current) v.measureInWindow((_x, y, _w, h) => { if (pageY >= y && pageY < y + h) id = cid; });
      return id;
    };
    const apply = (to: string) => {
      if (!st) return;
      const ids = order();
      const a = ids.indexOf(st.anchor), i = ids.indexOf(to);
      if (a < 0 || i < 0) return;
      const next = new Set(st.base);
      for (let k = Math.min(a, i); k <= Math.max(a, i); k++) { if (st.target) next.add(ids[k]!); else next.delete(ids[k]!); }
      onSelectMany(next);
    };
    const follow = () => {
      if (!st) return;
      const id = hitAt(st.y);
      if (!id || id === st.last) return;
      st.last = id;
      void Haptics.selectionAsync();
      apply(id);
    };
    const speed = () => {
      const e = st?.edge;
      if (!st || !e) return 0;
      if (st.y < e.top + EDGE) return -EDGE_SPEED * Math.min(1, (e.top + EDGE - st.y) / EDGE);
      if (st.y > e.bottom - EDGE) return EDGE_SPEED * Math.min(1, (st.y - (e.bottom - EDGE)) / EDGE);
      return 0;
    };
    const stop = () => { if (st?.timer) { clearInterval(st.timer); st.timer = null; } };
    const impl: DragHandlers & { state: () => St | null; tick: () => void } = {
      state: () => st,
      // Near an edge the list scrolls under the finger, faster the closer it is, and the rows it brings
      // up are taken in as they pass.
      tick: () => {
        const v = speed();
        if (!v) { stop(); return; }
        scroller.release();
        scroller.scrollTo(Math.max(0, scroller.offset() + v));
        follow();
      },
      start: (id) => {
        if (!order().includes(id)) return;
        st = { anchor: id, last: id, base: new Set(selected ?? []), target: selected ? !selected.has(id) : true, y: 0, edge: scroller.frame(), timer: null };
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        setActive(true);
        apply(id);
      },
      move: (pageY) => {
        if (!st) return;
        st.y = pageY;
        follow();
        if (speed() && !st.timer) st.timer = setInterval(() => (handlers.current as typeof impl | null)?.tick(), 16);
      },
      end: () => { if (!st) return; stop(); st = null; setActive(false); },
    };
    handlers.current = impl;
  });
  return { active, cells, handlers };
}

/**
 * What selection mode adds and takes away, by fading only: the check circle comes in over the
 * category icon and the chevron fades out where it stands. Nothing changes width. A check slot that
 * slid in on the left used to narrow every row's text, a long note or category path then wrapped onto
 * one more line in rows above the screen, and the whole list moved under the finger — the jump that
 * selecting caused however the scroll offset was held.
 */
function useSelectStyles(progress: SharedValue<number>) {
  const check = useAnimatedStyle(() => ({ opacity: progress.value, transform: [{ scale: interpolate(progress.value, [0, 1], [0.6, 1]) }] }));
  // The icon and the chevron fade together: one animated style for both, not one each per row.
  const fade = useAnimatedStyle(() => ({ opacity: 1 - progress.value }));
  return { check, icon: fade, chevron: fade };
}

type Section = ReturnType<typeof groupByDay>[number];

/** How long after entering or leaving selection mode the list puts itself back if something moves it. */
const HOLD_MS = 600;

/**
 * Keeps the list where it was when selection mode switches. Tapping Select changes the header (its
 * title, a Select all button) and the rows (a check circle each), and iOS answered that by moving
 * the list to the top: the rows under the finger were gone. Whatever moves it, the offset from
 * just before the switch is put back on every scroll or size change for a moment after, unless
 * the finger is on the list by then.
 * `list` is the list's own key: a remount starts a new list at the top, and the offset the old one
 * last reported is forgotten with it. Kept, it was "put back" on the next touch and hold, before the
 * new list had scrolled at all — the list ran down to where the old one had been.
 */
function useHeldScroll(key: boolean, list: string | undefined, top: RefObject<View | null>, onScroll?: (e: NativeSyntheticEvent<NativeScrollEvent>) => void) {
  const listRef = useRef<SectionList<TxRow, Section>>(null);
  // Unknown until the list reports a scroll. iOS rests a list under a large title at a negative offset
  // and says nothing about it, so a 0 assumed here was "put back" by scrolling the title away and the
  // first rows up under the bar — the jump down to the list that Select used to make.
  const y = useRef<number | null>(null);
  /**
   * Where a list that has not scrolled yet is resting, from the layout: how far the content's first
   * point sits below the list's own top. Without it a hold in the very first position had nothing to
   * hold, and a row held under the expanded title slid the whole list away under the finger. Both
   * measurements are synchronous on the new architecture; if either is not, nothing is held, as before.
   */
  const resting = () => {
    let at: number | null = null;
    listRef.current?.getScrollResponder()?.getNativeScrollRef()?.measureInWindow((_x, listY) => {
      top.current?.measureInWindow((_x2, contentY) => { at = listY - contentY; });
    });
    return at;
  };
  const hold = useRef<{ y: number; until: number } | null>(null);
  const first = useRef(true);
  useLayoutEffect(() => { y.current = null; hold.current = null; }, [list]);
  const restore = useCallback(() => {
    const h = hold.current;
    if (!h) return;
    if (Date.now() > h.until) { hold.current = null; return; }
    listRef.current?.getScrollResponder()?.scrollTo({ y: h.y, animated: false });
  }, []);
  useLayoutEffect(() => {
    if (first.current) { first.current = false; return; }
    const at = y.current ?? resting();
    if (at === null) return;
    hold.current = { y: at, until: Date.now() + HOLD_MS };
    const frame = requestAnimationFrame(restore);
    const late = setTimeout(restore, 120);
    return () => { cancelAnimationFrame(frame); clearTimeout(late); };
  }, [key, restore]); // eslint-disable-line react-hooks/exhaustive-deps -- `resting` is read once per list change, not watched
  const onListScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const now = e.nativeEvent.contentOffset.y;
    const h = hold.current;
    if (h && Date.now() <= h.until && Math.abs(now - h.y) > 1) { restore(); return; }
    y.current = now;
    onScroll?.(e);
  }, [onScroll, restore]);
  return {
    listRef,
    onListScroll,
    holdHandlers: { onScrollBeginDrag: () => { hold.current = null; }, onContentSizeChange: restore },
    /** Where the list is scrolled to, and letting go of a held position (drag-select scrolls it itself). */
    offset: () => y.current ?? 0,
    release: () => { hold.current = null; },
  };
}

/** One row. Memoized: toggling one row in selection mode re-renders only that row, and entering or leaving it none. */
const TxItem = memo(TxItemView, sameItem);

function TxItemView({ tx, tags, flat, showAccount, first, last, mode, a11ySelecting, on, onToggle, onSelect }: {
  tx: TxRow; tags: TagRef[]; flat: boolean; showAccount: boolean; first: boolean; last: boolean; mode: SelectMode; a11ySelecting: boolean; on: boolean; onToggle?: (id: string) => void; onSelect?: (id: string) => void;
}) {
  const slide = useSelectStyles(mode.progress);
  const stacked = useLargeText();
  // Two lines, no more (2026-12-02: five read as clutter): the title — your note, else the shop as a
  // person would write it (`shopName`, display only) — and one line saying where it is filed. The
  // bank's words, the place and the rate are on the entry sheet, one tap away.
  const text = rowText(tx);
  const names = rowCategory(tx);
  // A debt payment has no category: what it pays is the debt, and it says whose.
  const debtLabel = tx.debt_id ? t("transactions.list.debt", { person: tx.debt_person ?? "?" })
    // A friend's share is theirs, not a category of yours; money from them is them paying back.
    : tx.person_id ? t(tx.amount_minor < 0 ? "people.row.share" : "people.row.repaid", { name: tx.person_name ?? "?" }) : null;
  // A transfer is titled as one, with your note in it; the payment's words still go underneath.
  const note = tx.notes?.trim() && tx.notes.trim() !== tx.payee ? tx.notes.trim() : null;
  const title = tx.transfer_id
    ? (note ? t("transactions.list.transferNote", { note: note.split("\n")[0] ?? "" }) : t("transactions.list.transfer"))
    : (text.title ? shopName(text.title) : null) || names.name || names.parent || debtLabel || t("common.noCategory");
  // The category alone says where it is filed; its folder only when the name needs it. A note took
  // the title, so the shop goes here instead.
  const category = names.name ?? names.parent ?? debtLabel;
  const shopUnderNote = note && !tx.transfer_id && tx.payee?.trim() ? shopName(tx.payee) : null;
  const sub = tx.to_account ? `${acctName({ name: tx.account_name })} → ${acctName({ name: tx.to_account })}`
    : [showAccount ? acctName({ name: tx.account_name }) : null, category, shopUnderNote].filter(Boolean).join(" · ");
  // What the bank charged in another currency, small under the amount.
  // A folded transfer into another currency shows what arrived, where a payment shows its original.
  const original = tx.to_currency && tx.to_currency !== tx.currency && tx.to_amount != null ? `→ ${formatMinor(Math.abs(tx.to_amount), tx.to_currency)} ${tx.to_currency}`
    : tx.entered_currency && tx.entered_currency !== tx.currency && tx.entered_amount_minor
    ? `${formatMinor(Math.abs(tx.entered_amount_minor), tx.entered_currency)} ${tx.entered_currency}` : null;
  // Part of this came back (packages/core/returns.ts): the row shows what it ended up costing, with
  // what was paid struck through next to it, so a shrunken amount is never a mystery.
  const returned = tx.refunded_minor ? t("transactions.list.returned", { paid: formatMinor(Math.abs(paidAmountMinor(tx)), tx.currency), back: formatMinor(Math.abs(tx.refunded_minor), tx.currency) }) : null;
  const a11yBits = [sub, tags.length ? t("transactions.list.tagsA11y", { names: tags.map((x) => x.name).join(", ") }) : null, tx.pending ? t("transactions.list.pendingA11y") : null, tx.photo ? t("photo.attached") : null].filter(Boolean).join(", ");
  // At the largest text sizes the amount goes under the title: beside it, it left the title a
  // column a few letters wide, and words broke letter by letter (DESIGN.md rule 9).
  const right = (
    <View style={[styles.right, stacked && styles.rightStacked]}>
      <View style={styles.metaRow}>
        {tx.recurring_id ? <SymbolView name="repeat" size={12} tintColor={C.secondary} /> : null}
        {tx.pending ? <View style={styles.pendingRow}><SymbolView name="clock" size={12} tintColor={C.orange} /><Text style={styles.pendingText}>{t("transactions.list.pending")}</Text></View> : null}
        <Text style={styles.time}>{flat ? humanDayTime(tx.date.slice(0, 10)) : timeLabel(tx.date)}</Text>
      </View>
      {/* A folded transfer moved money and lost none: its amount without a sign. */}
      <AmountPill minor={tx.to_account ? Math.abs(tx.amount_minor) : tx.amount_minor} currency={tx.currency} neutral={!!tx.transfer_id} />
      {original ? <Text style={styles.original}>{original}</Text> : null}
    </View>
  );
  return (
    <View style={styles.cell}
      ref={(v) => { if (v) mode.cells.current.set(tx.id, v); else mode.cells.current.delete(tx.id); }}
      onTouchMove={(e) => mode.drag.current?.move(e.nativeEvent.pageY)}
      onTouchEnd={() => mode.drag.current?.end()} onTouchCancel={() => mode.drag.current?.end()}>
    <Pressable
      onPress={() => mode.on.current ? onToggle?.(tx.id) : router.push(tx.transfer_id ? { pathname: "/transfer/[id]", params: { id: tx.transfer_id } }
        : tx.person_id ? (tx.share_of ? { pathname: "/shares/[id]", params: { id: tx.share_of } } : { pathname: "/person/[id]", params: { id: tx.person_id } }) 
        // A saved entry opens as its receipt, read-only until Edit; one waiting in Pending opens to be dealt with.
        : tx.pending ? { pathname: "/transaction/[id]", params: { id: tx.id } } : { pathname: "/receipt/[id]", params: { id: tx.id } })}
      // Touch and hold starts selecting, with this row chosen, and sliding from there selects more
      // (useDragSelect); while selecting a hold toggles it like a tap. Half a second, as iOS holds
      // are: at 350 ms a slow tap or the start of a scroll selected a row (2026-12-03).
      onLongPress={onSelect ? () => {
        const drag = mode.drag.current;
        if (drag) drag.start(tx.id);
        else if (mode.on.current) onToggle?.(tx.id);
        else { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); onSelect(tx.id); }
      } : undefined}
      delayLongPress={500}
      accessibilityActions={onSelect && !a11ySelecting ? [{ name: "select", label: t("transactions.select") }] : undefined}
      onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === "select") onSelect?.(tx.id); }}
      accessibilityHint={onSelect && !a11ySelecting ? t("transactions.list.selectHint") : undefined}
      style={[styles.item, first && styles.first, last && styles.last, !first && styles.divider]}
      accessibilityRole={a11ySelecting ? "checkbox" : "button"} accessibilityState={a11ySelecting ? { checked: on } : undefined} accessibilityLabel={`${title}, ${formatMinor(tx.amount_minor, tx.currency)} ${tx.currency}, ${a11yBits}`}>
      {({ pressed }) => (<>
      {/* Tints lie over the solid face, so the extrusion behind it never shows through. */}
      {tx.pending ? <View style={[StyleSheet.absoluteFill, styles.pendingBg]} /> : null}
      {pressed || on ? <View style={[StyleSheet.absoluteFill, styles.pressedBg]} /> : null}
      {tx.pending ? <View style={styles.pendingBar} /> : null}
      <View style={styles.iconSlot}>
        <Animated.View style={slide.icon}>
          {tx.transfer_id ? <View style={styles.transferIcon}><SymbolView name="arrow.left.arrow.right" size={15} tintColor={C.secondary} /></View>
            : tx.person_id ? <PersonAvatar person={{ id: tx.person_id, name: tx.person_name ?? "?", color: tx.person_color }} size={34} />
            : <CategoryIcon name={tx.category_name ?? tx.parent_name ?? "?"} icon={tx.cat_icon ?? tx.parent_icon ?? (tx.debt_id && !tx.category_id ? "creditcard.and.123" : null)} color={tx.cat_color ?? tx.parent_color} size={34} />}
          {/* A photo is attached: a badge on the icon's corner, where the eye lands first. */}
          {tx.photo ? <View style={styles.photoBadge} pointerEvents="none"><SymbolView name="camera.fill" size={9} tintColor="white" /></View> : null}
        </Animated.View>
        <Animated.View style={[styles.check, slide.check]} pointerEvents="none" importantForAccessibility="no-hide-descendants"><SymbolView name={on ? "checkmark.circle.fill" : "circle"} size={26} tintColor={on ? C.tint : C.tertiary} /></Animated.View>
      </View>
      <View style={styles.text}>
        <Text style={styles.title}>{title}</Text>
        {sub ? <Text style={styles.sub}>{sub}</Text> : null}
        {tags.length ? <View style={styles.tagRow}>{tags.map((tag) => <TagPill key={tag.id} name={tag.name} color={tag.color} />)}</View> : null}
        {returned ? <Text style={[styles.sub, { color: C.green as unknown as string }]}>↩ {returned}</Text> : null}
        {stacked ? right : null}
      </View>
      {stacked ? null : right}
      <Animated.View style={[styles.slot, slide.chevron]} importantForAccessibility="no-hide-descendants"><SymbolView name="chevron.right" size={12} tintColor={C.tertiary} /></Animated.View>
      </>)}
    </Pressable>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  sh: { fontFamily: Fonts.rounded, fontSize: 20, fontWeight: "700", color: C.label, paddingHorizontal: S.xl, paddingTop: S.lg, paddingBottom: S.sm },
  sum: { color: C.secondary, fontSize: 15, paddingHorizontal: S.xl, paddingTop: 6, paddingBottom: S.sm },
  sumVal: { fontFamily: Fonts.rounded, fontSize: 15, fontWeight: "600" },
  // The day's card: its rows stacked on one flat face, rounded at the ends.
  cell: { marginHorizontal: S.lg },
  item: { flexDirection: "row", alignItems: "center", gap: S.sm, paddingHorizontal: S.md, paddingVertical: 10, backgroundColor: C.card, position: "relative", overflow: "hidden" },
  first: { borderTopLeftRadius: R.card, borderTopRightRadius: R.card },
  last: { borderBottomLeftRadius: R.card, borderBottomRightRadius: R.card },
  pressedBg: { backgroundColor: C.fill },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  pendingBg: { backgroundColor: C.orangeSoft },
  pendingBar: { position: "absolute", left: 0, top: 0, bottom: 0, width: 3, backgroundColor: C.orange },
  text: { flex: 1, minWidth: 0, gap: 2 },
  transferIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: C.fill, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 17, color: C.label },
  sub: { fontSize: 13, color: C.secondary },
  tagRow: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 2 },
  right: { alignItems: "flex-end", gap: 4 },
  rightStacked: { alignItems: "flex-start", paddingTop: 4 },
  original: { fontSize: 12, color: C.tertiary, fontVariant: ["tabular-nums"] },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  pendingRow: { flexDirection: "row", alignItems: "center", gap: 2 },
  pendingText: { fontFamily: Fonts.rounded, fontSize: 12, fontWeight: "600", color: C.orange },
  time: { fontSize: 13, color: C.secondary },
  slot: { flexShrink: 0, width: 12, alignItems: "center" },
  // The category icon and, over it while selecting, the check circle: one fixed square either way.
  iconSlot: { width: 34, height: 34, flexShrink: 0 },
  photoBadge: { position: "absolute", right: -4, bottom: -4, width: 18, height: 18, borderRadius: R.pill, backgroundColor: C.tint, borderWidth: 2, borderColor: C.card, alignItems: "center", justifyContent: "center" },
  check: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  // The placeholder: the same row, its content as soft blocks of the fill colour.
  incoming: { flex: 1, flexDirection: "row", alignItems: "center", gap: S.sm, minHeight: 40 },
  ghostIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: C.fill },
  ghostLine: { height: 14, borderRadius: 7, backgroundColor: C.fill },
  ghostSub: { height: 11, marginTop: 4 },
  ghostPill: { width: 64, height: 26, borderRadius: R.pill, backgroundColor: C.fill },
}));
