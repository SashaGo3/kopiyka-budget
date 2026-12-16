import { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { pairTransfers } from "@/lib/transferRows";
import { SectionList, type SectionListRef } from "@legendapp/list/section-list";
import { Pressable, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import * as Haptics from "expo-haptics";
import Animated, { FadeIn, FadeInLeft, FadeInRight, interpolate, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withTiming, type SharedValue } from "react-native-reanimated";
import { ENTER_MS, ENTER_WINDOW_MS } from "@/lib/listMotion";
import { rangePick } from "@/lib/rangePick";
import { FRIENDS_OF_ROW, NOT_FOLDED_SHARE, NOT_REPAYMENT, billMinor, foldSplits, formatMinor, iconFor, jsonIds, listPeople, paidAmountMinor, shopName, type Person, type Transaction } from "@kopiyka/core";
import { useQuery, useFreshOnFocus } from "@/store";
import { useCloudRefresh } from "@/lib/backup";
import { AmountPill, CategoryIcon, CategoryIconGrid, Empty, Money, TagPill, useLargeText } from "@/components/ui";
import { C, R, S, themed, Fonts, userTone } from "@/constants/theme";
import { dayLabel, humanDayTime, timeLabel, todayLocal } from "@/lib/dates";
import { useIncoming } from "@/lib/incoming";
import { t } from "@/i18n";
import { catName, acctName } from "@/lib/names";
import { rowText } from "@/lib/rowText";
import { AvatarStack, PersonAvatar } from "@/components/PersonAvatar";

interface TagRef { id: string; name: string; color: string | null }

export interface TxRow extends Transaction { currency: string; account_name: string; category_name: string | null; parent_name: string | null; cat_preset: string | null; parent_preset: string | null; cat_names: string | null; parent_names: string | null; cat_icon: string | null; cat_color: string | null; parent_icon: string | null; parent_color: string | null; source: string | null;
  debt_person: string | null;
  person_name: string | null; person_color: string | null;
  friends_minor: number; friends_ids: string | null;
  parts?: TxRow[];
  to_account?: string; to_amount?: number; to_currency?: string }

export function useTransactions(where: string, params: (string | number)[] = [], limit = 500) {
  useFreshOnFocus();
  return useQuery((db) => db.all(
    `SELECT t.*, a.currency, a.name AS account_name, c.name AS category_name, p.name AS parent_name, c.preset AS cat_preset, p.preset AS parent_preset, c.names AS cat_names, p.names AS parent_names, c.icon AS cat_icon, c.color AS cat_color, p.icon AS parent_icon, p.color AS parent_color, d.person AS debt_person, pp.name AS person_name, pp.color AS person_color, ${FRIENDS_OF_ROW}
     FROM transactions t JOIN accounts a ON a.id=t.account_id
     LEFT JOIN categories c ON c.id=t.category_id LEFT JOIN categories p ON p.id=c.parent_id LEFT JOIN debts d ON d.id=t.debt_id LEFT JOIN people pp ON pp.id=t.person_id
     WHERE t.deleted=0 AND ${NOT_REPAYMENT} AND ${NOT_FOLDED_SHARE} AND ${where} ORDER BY t.date DESC, t.rowid DESC LIMIT ${limit}`, params) as unknown as TxRow[], [where, ...params]);
}

export function rowCategory(tx: Pick<TxRow, "category_name" | "parent_name" | "cat_preset" | "parent_preset"> & Partial<Pick<TxRow, "cat_names" | "parent_names">>): { name: string | null; parent: string | null } {
  return {
    name: tx.category_name ? catName({ name: tx.category_name, preset: tx.cat_preset, names: tx.cat_names }) : null,
    parent: tx.parent_name ? catName({ name: tx.parent_name, preset: tx.parent_preset, names: tx.parent_names }) : null,
  };
}

export function groupByDay(rows: TxRow[]) {
  const map = new Map<string, TxRow[]>();
  for (const r of rows) { const d = r.date.slice(0, 10); (map.get(d) ?? map.set(d, []).get(d)!).push(r); }
  return [...map].map(([day, data]) => ({ title: dayLabel(day), day, data, total: data.filter((r) => !r.transfer_id).reduce((a, r) => a + billMinor(r), 0), currency: data[0]?.currency ?? "" }));
}

export const TX_SORTS = ["date", "oldest", "amount", "smallest", "name"] as const;
export type TxSort = (typeof TX_SORTS)[number];
export const sortIsFlat = (s: TxSort) => s !== "date" && s !== "oldest";

export function sortRows(rows: TxRow[], sort: TxSort): TxRow[] {
  switch (sort) {
    case "date": return rows;
    case "oldest": return [...rows].reverse();
    case "amount": return sortByAmount(rows);
    case "smallest": { const rank = (t: TxRow) => (t.transfer_id ? 1 : 0); return [...rows].sort((a, b) => rank(a) - rank(b) || Math.abs(billMinor(a)) - Math.abs(billMinor(b))); }
    case "name": {
      const key = (t: TxRow) => (t.payee || t.notes || "").trim().toLocaleLowerCase();
      return [...rows].sort((a, b) => { const x = key(a), y = key(b); return x === y ? 0 : !x ? 1 : !y ? -1 : x.localeCompare(y); });
    }
  }
}

export function sortByAmount(rows: TxRow[]): TxRow[] {
  const rank = (t: TxRow) => (t.transfer_id ? 2 : t.amount_minor >= 0 ? 0 : 1);
  return [...rows].sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? billMinor(b) - billMinor(a) : Math.abs(billMinor(b)) - Math.abs(billMinor(a))));
}

export function TransactionList({ rows, header, footer, empty, resetKey, flat, onScroll, selected, onToggle, onSelect, onSelectMany, keyboardDismissMode, incoming, enterFrom, scrollEnabled = true, flash, onFlashed }: {
  rows: TxRow[]; header?: React.ReactElement; footer?: React.ReactElement; empty?: React.ReactElement; resetKey?: string; flat?: boolean; onScroll?: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
  selected?: Set<string>; onToggle?: (id: string) => void; onSelect?: (id: string) => void;
  onSelectMany?: (ids: Set<string>) => void;
  keyboardDismissMode?: "none" | "on-drag" | "interactive";
  incoming?: boolean;
  enterFrom?: "left" | "right" | null;
  scrollEnabled?: boolean;
  flash?: string | null;
  onFlashed?: () => void;
}) {
  const still = useReducedMotion();
  const [track, setTrack] = useState({ rows, key: resetKey, fresh: new Set<string>(), fade: false });
  if (track.rows !== rows || track.key !== resetKey) {
    const before = new Set(track.rows.map((r) => r.id));
    const same = track.key === resetKey;
    setTrack({ rows, key: resetKey, fresh: same ? new Set(rows.filter((r) => !before.has(r.id)).map((r) => r.id)) : new Set(), fade: same ? track.fade : !enterFrom });
  }
  useEffect(() => {
    if (!track.fade) return;
    const id = setTimeout(() => setTrack((cur) => ({ ...cur, fade: false })), ENTER_WINDOW_MS);
    return () => clearTimeout(id);
  }, [track.fade, track.key]);
  const entering = still ? undefined : enterFrom ? (enterFrom === "right" ? FadeInRight : FadeInLeft).duration(ENTER_MS) : track.fade ? FadeIn.duration(ENTER_MS) : undefined;
  const reading = useIncoming() && !!incoming && !flat && !selected;
  const shown = useMemo(() => (selected ? rows : foldSplits(rows)), [rows, selected]);
  const sections = useMemo(() => {
    const paired = pairTransfers(shown);
    const out = flat ? [{ title: "", day: "", data: paired, total: 0, currency: "" }] : groupByDay(paired);
    if (!reading) return out;
    const today = todayLocal();
    if (out[0]?.day === today) return [{ ...out[0], data: [INCOMING, ...out[0].data] }, ...out.slice(1)];
    return [{ title: dayLabel(today), day: today, data: [INCOMING], total: 0, currency: "" }, ...out];
  }, [shown, flat, reading]);
  const selecting = !!selected;
  const progress = useSharedValue(selecting ? 1 : 0);
  const on = useRef(selecting);
  const scroller = useMemo<DragScroller>(() => ({
    offset: () => held.offset(),
    scrollTo: (y) => held.listRef.current?.scrollToOffset({ offset: y, animated: false }),
    frame: () => {
      let f: { top: number; bottom: number } | null = null;
      scrollNode(held.listRef.current)?.measureInWindow((_x, y, _w, h) => { f = { top: y, bottom: y + h }; });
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
  const held = useHeldScroll(selecting, resetKey, top, onScroll);
  const { listRef, onListScroll, holdHandlers } = held;
  const { refreshing, onRefresh } = useCloudRefresh();
  useEffect(() => {
    if (!flash) return;
    const sectionIndex = sections.findIndex((x) => x.data.some((r) => r.id === flash || r.parts?.some((p) => p.id === flash)));
    if (sectionIndex < 0) return;
    const itemIndex = sections[sectionIndex]!.data.findIndex((r) => r.id === flash || r.parts?.some((p) => p.id === flash));
    const frame = requestAnimationFrame(() => listRef.current?.scrollToLocation({ sectionIndex, itemIndex, viewPosition: 0.35, animated: !still }));
    const done = setTimeout(() => onFlashed?.(), FLASH_MS);
    return () => { cancelAnimationFrame(frame); clearTimeout(done); };
  }, [flash, sections]); // eslint-disable-line react-hooks/exhaustive-deps -- onFlashed and listRef are read when called
  const tagsById = useQuery((db) => new Map(db.all<{ id: string; name: string; color: string | null }>(
    `SELECT id, name, color FROM tags WHERE deleted=0`).map((r) => [r.id, { name: r.name, color: r.color }])));
  const tagsFor = useMemo(() => {
    const map = new Map<string, TagRef[]>();
    for (const tx of shown) map.set(tx.id, jsonIds(tx.tag_ids).flatMap((id) => { const tag = tagsById.get(id); return tag ? [{ id, name: tag.name, color: tag.color }] : []; }));
    return map;
  }, [shown, tagsById]);
  const peopleById = useQuery((db) => new Map(listPeople(db, { archived: true }).map((p) => [p.id, p])));
  const friendsFor = useMemo(() => {
    const map = new Map<string, Person[]>();
    for (const tx of shown) if (tx.friends_ids) map.set(tx.id, tx.friends_ids.split(",").flatMap((id) => { const p = peopleById.get(id); return p ? [p] : []; }));
    return map;
  }, [shown, peopleById]);
  return (
    <SectionList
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
      refreshing={refreshing}
      onRefresh={onRefresh}
      recycleItems
      estimatedItemSize={ROW_ESTIMATE}
      drawDistance={DRAW_DISTANCE}
      contentContainerStyle={{ paddingBottom: 220 }}
      ListHeaderComponent={<><View ref={top} collapsable={false} />{header}</>}
      ListFooterComponent={footer}
      ListEmptyComponent={<Animated.View key={resetKey} entering={entering}>{empty ?? <Empty title={t("transactions.empty.title")} hint={t("transactions.list.emptyHint")} />}</Animated.View>}
      stickySectionHeadersEnabled={false}
      renderSectionHeader={({ section }) => section.title ? <Animated.Text key={resetKey} entering={entering} style={styles.sh}>{section.title}</Animated.Text> : <View style={{ height: S.sm }} />}
      renderSectionFooter={({ section }) => section.total !== 0 ? <Text style={styles.sum}>{t("transactions.list.sum")} <Money minor={section.total} currency={section.currency} style={[styles.sumVal, { color: section.total < 0 ? C.red : C.green }]} /></Text> : <View style={{ height: S.sm }} />}
      renderItem={({ item: tx, index, section }) => tx === INCOMING ? <IncomingRow first={index === 0} last={index === section.data.length - 1} /> : (
        <Animated.View key={resetKey} entering={entering ?? (track.fresh.has(tx.id) ? NEW_ROW : undefined)}>
          <TxItem tx={tx} tags={tagsFor.get(tx.id) ?? EMPTY_TAGS} friends={friendsFor.get(tx.id) ?? EMPTY_PEOPLE} flash={!!flash && (tx.id === flash || !!tx.parts?.some((p) => p.id === flash))} flat={!!flat} first={index === 0} last={index === section.data.length - 1}
            mode={mode} a11ySelecting={a11ySelecting} on={selected?.has(tx.id) ?? false} onToggle={onToggle} onSelect={onSelect} />
        </Animated.View>
      )}
    />
  );
}

const EMPTY_TAGS: TagRef[] = [];
const FLASH_MS = 1800;
const EMPTY_PEOPLE: Person[] = [];
const NEW_ROW = FadeIn.duration(260);
const INCOMING = { id: "__incoming__", date: "", amount_minor: 0, transfer_id: null } as unknown as TxRow;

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
const ROW_ESTIMATE = 64;
const DRAW_DISTANCE = 600;

function sameItem(a: Parameters<typeof TxItemView>[0], b: Parameters<typeof TxItemView>[0]): boolean {
  for (const k of Object.keys(a) as (keyof typeof a)[]) {
    if (k === "tx") continue;
    if (k === "tags") {
      if (a.tags.length !== b.tags.length || a.tags.some((x, i) => x.id !== b.tags[i]!.id || x.name !== b.tags[i]!.name || x.color !== b.tags[i]!.color)) return false;
      continue;
    }
    if (k === "friends") {
      if (a.friends.length !== b.friends.length || a.friends.some((x, i) => x.id !== b.friends[i]!.id || x.name !== b.friends[i]!.name || x.color !== b.friends[i]!.color)) return false;
      continue;
    }
    if (a[k] !== b[k]) return false;
  }
  if (a.tx === b.tx) return true;
  const ka = Object.keys(a.tx) as (keyof TxRow)[];
  if (ka.length !== Object.keys(b.tx).length) return false;
  return ka.every((k) => k === "parts" ? sameParts(a.tx.parts, b.tx.parts) : a.tx[k] === b.tx[k]);
}

function sameParts(a: TxRow[] | undefined, b: TxRow[] | undefined): boolean {
  if (!a || !b) return a === b;
  return a.length === b.length && a.every((x, i) => x.id === b[i]!.id && x.amount_minor === b[i]!.amount_minor && x.category_id === b[i]!.category_id && x.cat_color === b[i]!.cat_color && x.cat_icon === b[i]!.cat_icon);
}

interface SelectMode { progress: SharedValue<number>; on: RefObject<boolean>; cells: RefObject<Map<string, View>>; drag: RefObject<DragHandlers | null> }

interface DragHandlers { start: (id: string) => void; move: (pageY: number) => void; end: () => void }

interface DragScroller { offset: () => number; scrollTo: (y: number) => void; frame: () => { top: number; bottom: number } | null; release: () => void }

const EDGE = 72;
const EDGE_SPEED = 14;

function useDragSelect(sections: { data: TxRow[] }[], selected: Set<string> | undefined, scroller: DragScroller, onSelectMany?: (ids: Set<string>) => void) {
  const [active, setActive] = useState(false);
  const cells = useRef(new Map<string, View>());
  const handlers = useRef<DragHandlers | null>(null);
  useLayoutEffect(() => {
    if (!onSelectMany) { handlers.current = null; return; }
    type St = { anchor: string; last: string; base: Set<string>; target: boolean; y: number; edge: { top: number; bottom: number } | null; timer: ReturnType<typeof setInterval> | null };
    const prev = handlers.current as (DragHandlers & { state?: () => St | null }) | null;
    let st: St | null = prev?.state?.() ?? null;
    const order = () => sections.flatMap((x) => x.data).filter((r) => r !== INCOMING).map((r) => r.id);
    const hitAt = (pageY: number): string | null => {
      let id: string | null = null;
      for (const [cid, v] of cells.current) v.measureInWindow((_x, y, _w, h) => { if (pageY >= y && pageY < y + h) id = cid; });
      return id;
    };
    const apply = (to: string) => {
      if (!st) return;
      const next = rangePick(order(), st.base, st.anchor, to, st.target);
      if (next !== st.base) onSelectMany(next);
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

function useSelectStyles(progress: SharedValue<number>) {
  const check = useAnimatedStyle(() => ({ opacity: progress.value, transform: [{ scale: interpolate(progress.value, [0, 1], [0.6, 1]) }] }));
  const fade = useAnimatedStyle(() => ({ opacity: 1 - progress.value }));
  return { check, icon: fade, chevron: fade };
}

function scrollNode(list: SectionListRef | null): View | null {
  return (list?.getNativeScrollRef() ?? null) as unknown as View | null;
}

const HOLD_MS = 600;

function useHeldScroll(key: boolean, list: string | undefined, top: RefObject<View | null>, onScroll?: (e: NativeSyntheticEvent<NativeScrollEvent>) => void) {
  const listRef = useRef<SectionListRef>(null);
  const y = useRef<number | null>(null);
  const resting = () => {
    let at: number | null = null;
    scrollNode(listRef.current)?.measureInWindow((_x, listY) => {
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
    listRef.current?.scrollToOffset({ offset: h.y, animated: false });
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
    offset: () => y.current ?? 0,
    release: () => { hold.current = null; },
  };
}

const TxItem = memo(TxItemView, sameItem);

function TxItemView({ tx, tags, friends, flash, flat, first, last, mode, a11ySelecting, on, onToggle, onSelect }: {
  tx: TxRow; tags: TagRef[]; friends: Person[]; flash: boolean; flat: boolean; first: boolean; last: boolean; mode: SelectMode; a11ySelecting: boolean; on: boolean; onToggle?: (id: string) => void; onSelect?: (id: string) => void;
}) {
  const slide = useSelectStyles(mode.progress);
  const glow = useSharedValue(0);
  useEffect(() => {
    if (!flash) return;
    glow.set(withDelay(250, withRepeat(withSequence(withTiming(1, { duration: 320 }), withTiming(0, { duration: 420 })), 2, false)));
  }, [flash, glow]);
  const glowStyle = useAnimatedStyle(() => ({ opacity: glow.value * 0.22 }));
  const stacked = useLargeText();
  const text = rowText(tx);
  const names = rowCategory(tx);
  const debtLabel = tx.debt_id ? t("transactions.list.debt", { person: tx.debt_person ?? "?" })
    : tx.person_id ? t(tx.amount_minor < 0 ? "people.row.share" : "people.row.repaid", { name: tx.person_name ?? "?" }) : null;
  const note = tx.notes?.trim() && tx.notes.trim() !== tx.payee ? tx.notes.trim() : null;
  const title = tx.transfer_id
    ? (note ? t("transactions.list.transferNote", { note: note.split("\n")[0] ?? "" }) : t("transactions.list.transfer"))
    : (text.title ? shopName(text.title) : null) || names.name || names.parent || debtLabel || t("common.noCategory");
  const parts = tx.parts && tx.parts.length > 1 ? tx.parts : null;
  const partNames = parts ? [...new Set(parts.map((x) => { const n = rowCategory(x); return n.name ?? n.parent ?? t("common.noCategory"); }))] : null;
  const category = partNames ? (partNames.length > 3 ? t("transactions.list.splitCategories", { names: partNames.slice(0, 2).join(" · "), count: partNames.length - 2 }) : partNames.join(" · "))
    : names.name ?? names.parent ?? debtLabel;
  const shopUnderNote = note && !tx.transfer_id && tx.payee?.trim() ? shopName(tx.payee) : null;
  const transferSub = tx.to_account ? `${acctName({ name: tx.account_name })} → ${acctName({ name: tx.to_account })}` : null;
  const sub = transferSub ?? ([category, shopUnderNote].filter(Boolean).join(" · ") || null);
  const catInk = !parts && !transferSub && !tx.person_id && (names.name ?? names.parent)
    ? userTone(iconFor(tx.category_name ?? tx.parent_name ?? "?", { icon: tx.cat_icon ?? tx.parent_icon ?? null, color: tx.cat_color ?? tx.parent_color ?? null }).color).ink : null;
  const original = tx.to_currency && tx.to_currency !== tx.currency && tx.to_amount != null ? `→ ${formatMinor(Math.abs(tx.to_amount), tx.to_currency)} ${tx.to_currency}`
    : tx.entered_currency && tx.entered_currency !== tx.currency && tx.entered_amount_minor
    ? `${formatMinor(Math.abs(tx.entered_amount_minor), tx.entered_currency)} ${tx.entered_currency}` : null;
  const returned = tx.refunded_minor ? t("transactions.list.returned", { paid: formatMinor(Math.abs(paidAmountMinor(tx)), tx.currency), back: formatMinor(Math.abs(tx.refunded_minor), tx.currency) }) : null;
  const friendNames = friends.map((p) => p.name);
  const splitWith = tx.friends_minor && friendNames.length ? t("people.row.splitWith", {
    names: friendNames.length > 3 ? t("people.row.andMore", { names: friendNames.slice(0, 2).join(", "), count: friendNames.length - 2 }) : friendNames.join(", "),
  }) : null;
  const a11yBits = [sub, splitWith, tags.length ? t("transactions.list.tagsA11y", { names: tags.map((x) => x.name).join(", ") }) : null, tx.pending ? t("transactions.list.pendingA11y") : null, tx.photo ? t("photo.attached") : null].filter(Boolean).join(", ");
  const right = (
    <View style={[styles.right, stacked && styles.rightStacked]}>
      <View style={styles.metaRow}>
        {tx.recurring_id ? <SymbolView name="repeat" size={12} tintColor={C.secondary} /> : null}
        {tx.pending ? <View style={styles.pendingRow}><SymbolView name="clock" size={12} tintColor={C.orange} /><Text style={styles.pendingText}>{t("transactions.list.pending")}</Text></View> : null}
        <Text style={styles.time}>{flat ? humanDayTime(tx.date.slice(0, 10)) : timeLabel(tx.date)}</Text>
      </View>
      <AmountPill minor={tx.to_account ? Math.abs(tx.amount_minor) : billMinor(tx)} currency={tx.currency} neutral={!!tx.transfer_id} />
      {tx.friends_minor ? <Text style={styles.original}>{t("people.row.yourPart", { amount: formatMinor(Math.abs(tx.amount_minor), tx.currency) })}</Text> : null}
      {original ? <Text style={styles.original}>{original}</Text> : null}
    </View>
  );
  return (
    <View style={styles.cell}
      ref={(v) => { if (v) mode.cells.current.set(tx.id, v); else mode.cells.current.delete(tx.id); }}
      onTouchMove={(e) => mode.drag.current?.move(e.nativeEvent.pageY)}
      onTouchEnd={() => mode.drag.current?.end()} onTouchCancel={() => mode.drag.current?.end()}>
    <Pressable
      onPress={() => mode.on.current ? onToggle?.(tx.id) : router.push(tx.transfer_id ? (tx.pending ? { pathname: "/transfer/[id]", params: { id: tx.transfer_id } } : { pathname: "/receipt/[id]", params: { id: tx.id } })
        : tx.person_id ? (tx.share_of ? { pathname: "/receipt/[id]", params: { id: tx.share_of } } : { pathname: "/person/[id]", params: { id: tx.person_id } }) 
        : tx.pending ? { pathname: "/transaction/[id]", params: { id: tx.id } } : { pathname: "/receipt/[id]", params: { id: tx.id } })}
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
      accessibilityRole={a11ySelecting ? "checkbox" : "button"} accessibilityState={a11ySelecting ? { checked: on } : undefined} accessibilityLabel={`${title}, ${formatMinor(billMinor(tx), tx.currency)} ${tx.currency}, ${a11yBits}`}>
      {({ pressed }) => (<>
      {tx.pending ? <View style={[StyleSheet.absoluteFill, styles.pendingBg]} /> : null}
      {pressed || on ? <View style={[StyleSheet.absoluteFill, styles.pressedBg]} /> : null}
      {flash ? <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.flashBg, glowStyle]} /> : null}
      {tx.pending ? <View style={styles.pendingBar} /> : null}
      <View style={styles.iconSlot}>
        <Animated.View style={slide.icon}>
          {parts ? <CategoryIconGrid items={parts.map((x) => ({ name: x.category_name ?? x.parent_name ?? "?", icon: x.cat_icon ?? x.parent_icon, color: x.cat_color ?? x.parent_color }))} size={34} />
            : tx.transfer_id ? <View style={styles.transferIcon}><SymbolView name="arrow.left.arrow.right" size={15} tintColor={C.secondary} /></View>
            : tx.person_id ? <PersonAvatar person={{ id: tx.person_id, name: tx.person_name ?? "?", color: tx.person_color }} size={34} />
            : <CategoryIcon name={tx.category_name ?? tx.parent_name ?? "?"} icon={tx.cat_icon ?? tx.parent_icon ?? (tx.debt_id && !tx.category_id ? "creditcard.and.123" : null)} color={tx.cat_color ?? tx.parent_color} size={34} />}
          {tx.photo ? <View style={styles.photoBadge} pointerEvents="none"><SymbolView name="camera.fill" size={9} tintColor="white" /></View> : null}
        </Animated.View>
        <Animated.View style={[styles.check, slide.check]} pointerEvents="none" importantForAccessibility="no-hide-descendants"><SymbolView name={on ? "checkmark.circle.fill" : "circle"} size={26} tintColor={on ? C.tint : C.tertiary} /></Animated.View>
      </View>
      <View style={styles.text}>
        <Text style={styles.title}>{title}</Text>
        {parts ? (
          <View style={styles.partBar} accessible={false}>
            {parts.map((x) => <View key={x.id} style={[styles.partSeg, { flexGrow: Math.abs(x.amount_minor), backgroundColor: userTone(iconFor(x.category_name ?? x.parent_name ?? "?", { icon: x.cat_icon ?? x.parent_icon ?? null, color: x.cat_color ?? x.parent_color ?? null }).color).ink as unknown as string }]} />)}
          </View>
        ) : null}
        {transferSub ? <Text style={styles.sub}>{transferSub}</Text>
          : category ? <Text style={styles.sub}><Text style={catInk ? [styles.cat, { color: catInk as unknown as string }] : styles.cat}>{category}</Text>{shopUnderNote ? ` · ${shopUnderNote}` : ""}</Text>
          : shopUnderNote ? <Text style={styles.sub}>{shopUnderNote}</Text> : null}
        {splitWith ? <View style={styles.splitRow}><AvatarStack people={friends} size={18} cutout={C.card} moreColor={C.fill} moreText={C.secondary} /><Text style={[styles.sub, { flexShrink: 1 }]}>{splitWith}</Text></View> : null}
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
  cell: { marginHorizontal: S.lg },
  item: { flexDirection: "row", alignItems: "center", gap: S.sm, paddingHorizontal: S.md, paddingVertical: 10, backgroundColor: C.card, position: "relative", overflow: "hidden" },
  first: { borderTopLeftRadius: R.card, borderTopRightRadius: R.card },
  last: { borderBottomLeftRadius: R.card, borderBottomRightRadius: R.card },
  pressedBg: { backgroundColor: C.fill },
  flashBg: { backgroundColor: C.tintFill },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  pendingBg: { backgroundColor: C.orangeSoft },
  pendingBar: { position: "absolute", left: 0, top: 0, bottom: 0, width: 3, backgroundColor: C.orange },
  text: { flex: 1, minWidth: 0, gap: 2 },
  transferIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: C.fill, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: Fonts.rounded, fontSize: 17, color: C.label },
  sub: { fontSize: 13, color: C.secondary },
  cat: { fontWeight: "500" },
  tagRow: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 2 },
  splitRow: { flexDirection: "row", alignItems: "center", gap: S.xs, marginTop: 2 },
  partBar: { flexDirection: "row", height: 4, gap: 2, borderRadius: R.pill, overflow: "hidden", marginVertical: 2 },
  partSeg: { flexBasis: 3, minWidth: 3 },
  right: { alignItems: "flex-end", gap: 4 },
  rightStacked: { alignItems: "flex-start", paddingTop: 4 },
  original: { fontSize: 12, color: C.tertiary, fontVariant: ["tabular-nums"] },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  pendingRow: { flexDirection: "row", alignItems: "center", gap: 2 },
  pendingText: { fontFamily: Fonts.rounded, fontSize: 12, fontWeight: "600", color: C.orange },
  time: { fontSize: 13, color: C.secondary },
  slot: { flexShrink: 0, width: 12, alignItems: "center" },
  iconSlot: { width: 34, height: 34, flexShrink: 0 },
  photoBadge: { position: "absolute", right: -4, bottom: -4, width: 18, height: 18, borderRadius: R.pill, backgroundColor: C.tintFill, borderWidth: 2, borderColor: C.card, alignItems: "center", justifyContent: "center" },
  check: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  incoming: { flex: 1, flexDirection: "row", alignItems: "center", gap: S.sm, minHeight: 40 },
  ghostIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: C.fill },
  ghostLine: { height: 14, borderRadius: 7, backgroundColor: C.fill },
  ghostSub: { height: 11, marginTop: 4 },
  ghostPill: { width: 64, height: 26, borderRadius: R.pill, backgroundColor: C.fill },
}));
