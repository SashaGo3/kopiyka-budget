import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { Pressable, ScrollView, Share, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { router, useIsFocused, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ALL, ME, activeTrip, billFromReceipt, billText, budgetPeople, formatMinor, iconFor, itemsOf, listPeople, listRows, shareBill, splitAmounts, splitDraft, type BillItem, type Holder, type ShareItem, type SplitDraft, type SplitPart } from "@kopiyka/core";
import { useQuery } from "@/store";
import { newPickKey, resolvePick, usePickResult } from "@/store/pick";
import { ConfirmBar } from "@/components/Keypad";
import type { AmountPick } from "@/app/pick/amount";
import { ButtonText, Chip, ChipRow, ModalHeader, TagPill, Tap } from "@/components/ui";
import { BillChips, BillDrag, useDropZone } from "@/components/BillDrag";
import { usePhotoReading } from "@/lib/photoText";
import { PersonAvatar } from "@/components/PersonAvatar";
import { C, R, S, themed, Fonts } from "@/constants/theme";
import { useDirty, useDiscardGuard } from "@/lib/discard";
import { t } from "@/i18n";
import { reduceMotion } from "@/lib/motion";
import { catName } from "@/lib/names";

/** A part as the editor holds it: the payload plus a key React and the pickers can address it by. */
type Row = SplitPart & { key: string };

/**
 * A friend in the split. Their share is an equal part of whatever nobody claimed, plus their own
 * items — unless an amount was typed for them (`fixed`), which is then the whole of it.
 */
type Friend = { key: string; person_id: string; items: ShareItem[]; fixed: number | null };

export interface SplitResult {
  /** `note`: the entry's note as left here, when it was handed in (it can be edited on this screen). */
  main: { category_id: string | null; tag_ids: string[]; note?: string };
  /** Own parts first, then one per friend (with `person_id`): what the entry sheet writes. */
  parts: SplitPart[];
  /** A line for the entry's note saying who owes what: always written when friends are in. */
  noteLine?: string | null;
  /** The new total when a tip was added: what the entry is for now, tip included. */
  total?: number;
  /** "Later": nothing is split; the entry is saved marked to be split later (the To split queue). */
  later?: boolean;
  /** With "Later": what was worked out, kept on the entry until it is split (`split_draft`). */
  draft?: SplitDraft | null;
  /**
   * A friend paid the whole bill: nothing left your account, and your part is owed to them. The
   * entry becomes your part (`mine`, with what you had), and a row of theirs says they paid it.
   */
  paidBy?: string;
  mine?: number;
  mineItems?: ShareItem[];
}

/**
 * Splitting one entry into several, for the shop that sold you dinner and a lamp.
 *
 * The entry itself is the first row and is not editable here except for its category and tags: its
 * amount is whatever the other rows leave, so the total on the keypad stays the receipt total and
 * every part carved off makes the first row smaller (`splitAmounts`). Nothing is written from this
 * screen — it hands the parts back to the entry sheet, which saves the entry and creates them all
 * there and then, each with the same date, note, place, photo and account, and opens the list on
 * them. Cancelling leaves the entry as it was.
 *
 * Friends join the same card ("Split with friends"): each owes an equal share of what nobody
 * claimed, plus what was only theirs ("What they had"), or exactly what was typed for them. Their
 * rows are written as their shares (core/people.ts, DATA.md rule 23) — not your spending.
 *
 * With a receipt photographed, it fills the top of the screen, zoomable, and the calculator opens
 * without dimming it (`pick/split-amount`), so a line can be read and typed side by side. While a
 * picker is open over this screen its rows take no taps — the answer coming back is for the row
 * that opened it.
 *
 * One card, one row per part, the amounts in a column of their own down the right so they can be
 * read against each other. A part's row opens its calculator, which carries Category and Tags too;
 * the entry's own row has no amount to type, so it opens the two pickers directly.
 */
export default function SplitEditor() {
  const insets = useSafeAreaInsets();
  const p = useLocalSearchParams<{ key: string; currency: string; total: string; kind: string; main: string; parts: string; photo?: string; tips?: string; draft?: string }>();
  // What "Later" kept the last time this was opened: the friends, who paid, whose each line was.
  const [draft] = useState(() => splitDraft(p.draft));
  const focused = useIsFocused();
  const { height } = useWindowDimensions();
  const [receipt, setReceipt] = useState(!!p.photo);
  // Hiding the receipt folds it away rather than snapping it out, so the rows below glide up.
  const receiptH = Math.round(height * 0.38);
  const receiptShown = useSharedValue(p.photo ? 1 : 0);
  useEffect(() => {
    receiptShown.value = withTiming(receipt ? 1 : 0, { duration: reduceMotion() ? 0 : 300, easing: Easing.out(Easing.cubic) });
  }, [receipt, receiptShown]);
  const receiptStyle = useAnimatedStyle(() => ({ height: receiptShown.value * receiptH, opacity: receiptShown.value }));
  const currency = p.currency ?? "EUR";
  // A tip goes on top of what was typed on the entry and is shared like everything else: the equal
  // shares grow with it, a typed share stays what was typed, and the entry's amount becomes the sum.
  const [tip, setTip] = useState(0);
  const total = Math.abs(Number(p.total) || 0) + tip;
  const kindIsIncome = p.kind === "income";

  const [main, setMain] = useState<{ category_id: string | null; tag_ids: string[]; note?: string }>(() => {
    try { return JSON.parse(p.main) as { category_id: string | null; tag_ids: string[]; note?: string }; } catch { return { category_id: null, tag_ids: [] }; }
  });
  const [rows, setRows] = useState<Row[]>(() => {
    try { return (JSON.parse(p.parts) as SplitPart[]).filter((x) => !x.person_id).map((x) => ({ ...x, key: newPickKey("part") })); } catch { return []; }
  });
  const [friends, setFriends] = useState<Friend[]>(() => {
    if (draft?.friends.length) return draft.friends.map((f) => ({ ...f, key: newPickKey("friend") }));
    try {
      return (JSON.parse(p.parts) as SplitPart[]).filter((x) => x.person_id)
        .map((x) => ({ key: newPickKey("friend"), person_id: x.person_id!, items: x.items ?? [], fixed: x.amount_minor }));
    } catch { return []; }
  });
  // The receipt's lines, each yours, a friend's or everyone's; read from the photo the first time,
  // from the draft after that. Everyone's is where every line starts.
  const [bill, setBill] = useState<BillItem[]>(() => draft?.bill ?? []);
  const [payer, setPayer] = useState<string | null>(() => draft?.payer ?? null);
  const reading = usePhotoReading(draft?.bill.length ? null : p.photo);
  const seeded = useRef(!!draft?.bill.length);
  useEffect(() => {
    const r = reading.parse;
    if (seeded.current || !r?.items.length) return;
    seeded.current = true;
    setBill(billFromReceipt(r.items, r.total, total).map((it, i) => ({ ...it, key: `b${i}`, holder: ALL })));
  }, [reading.parse]); // eslint-disable-line react-hooks/exhaustive-deps
  const moveItem = useCallback((key: string, to: Holder) => setBill((list) => list.map((b) => (b.key === key ? { ...b, holder: to } : b))), []);
  // Closing with parts added or changed asks first (lib/discard.ts); keeping the split does not.
  const exit = useDiscardGuard(useDirty([tip, main, rows.map(({ key: _k, ...part }) => part), friends.map(({ key: _k, ...f }) => f), bill.map((b) => b.holder), payer]));

  // One handler per field rather than per row: rows come and go, and a hook cannot.
  const keys = useMemo(() => ({ cat: newPickKey("scat"), tags: newPickKey("stags"), amt: newPickKey("samt"), people: newPickKey("speople"), famt: newPickKey("sfamt"), items: newPickKey("sitems"), tip: newPickKey("stip"), note: newPickKey("snote") }), []);
  // The total itself can be changed — a tip on top, or a receipt read a few cents out. What is
  // stored is the difference from the entry's amount, and the parts are measured against the new one.
  usePickResult<number>(keys.tip, useCallback((v: number) => setTip(Math.abs(v) - Math.abs(Number(p.total) || 0)), [p.total]));
  const editingFriend = useRef<string | null>(null);
  const patchFriend = useCallback((change: (f: Friend) => Friend) => {
    const key = editingFriend.current;
    setFriends((list) => list.map((f) => (f.key === key ? change(f) : f)));
  }, []);
  usePickResult<number>(keys.famt, useCallback((v: number) => patchFriend((f) => ({ ...f, fixed: Math.abs(v) })), [patchFriend]));
  usePickResult<ShareItem[]>(keys.items, useCallback((v: ShareItem[]) => patchFriend((f) => ({ ...f, items: v })), [patchFriend]));
  // Picking again keeps who was already in (with their items and typed amounts) and adds the rest.
  // A friend taken out hands their lines back to everyone, and stops being the one who paid.
  const setPeople = useCallback((ids: string[]) => {
    setFriends((list) => [
      ...list.filter((f) => ids.includes(f.person_id)),
      ...ids.filter((id) => !list.some((f) => f.person_id === id)).map((id) => ({ key: newPickKey("friend"), person_id: id, items: [], fixed: null })),
    ]);
    setBill((list) => list.map((b) => (b.holder !== ALL && b.holder !== ME && !ids.includes(b.holder) ? { ...b, holder: ALL } : b)));
    setPayer((x) => (x && ids.includes(x) ? x : null));
  }, []);
  usePickResult<string[]>(keys.people, setPeople);
  const editing = useRef<string | null>(null);   // the row being edited, or null for the entry itself
  const patch = useCallback((change: (r: SplitPart) => SplitPart) => {
    const key = editing.current;
    if (key === null) {
      setMain((m) => { const next = change({ ...m, amount_minor: 0 }); return { ...m, category_id: next.category_id, tag_ids: next.tag_ids, note: next.note ?? m.note }; });
      return;
    }
    setRows((list) => list.map((r) => (r.key === key ? { ...r, ...change(r) } : r)));
  }, []);
  const openCat = (key: string | null, selected: string | null) => {
    editing.current = key;
    router.push({ pathname: "/pick/category", params: { key: keys.cat, kind: kindIsIncome ? "income" : "expense", selected: selected ?? "" } });
  };
  const openTags = (key: string | null, selected: string[], category: string | null) => {
    editing.current = key;
    router.push({ pathname: "/pick/tags", params: { key: keys.tags, selected: selected.join(","), category: category ?? "" } });
  };
  usePickResult<string | null>(keys.cat, useCallback((v) => patch((r) => ({ ...r, category_id: v })), [patch]));
  usePickResult<string[]>(keys.tags, useCallback((v) => patch((r) => ({ ...r, tag_ids: v })), [patch]));
  // Each part may say what it was ("the lamp"); one left without a note shares the entry's.
  usePickResult<string>(keys.note, useCallback((v: string) => patch((r) => ({ ...r, note: v })), [patch]));
  const openNote = (key: string | null, value: string | null | undefined) => {
    editing.current = key;
    router.push({ pathname: "/pick/text", params: { key: keys.note, title: t("transaction.split.note"), value: value ?? "", multiline: "1" } });
  };
  // The keypad a part opens carries the Category and Tags keys itself, so one screen answers how
  // much and what of; the rows on the card stay tappable for changing either afterwards.
  usePickResult<AmountPick>(keys.amt, useCallback((v: AmountPick) =>
    patch((r) => ({ ...r, amount_minor: Math.abs(v.minor), category_id: v.category_id, tag_ids: v.tag_ids, note: v.note ?? null })), [patch]));

  const catNames = useQuery((d) => new Map(listRows(d, "categories", "deleted=0").map((c) => [c.id, c])), []);
  const tagRows = useQuery((d) => new Map(listRows(d, "tags", "deleted=0").map((x) => [x.id, x])), []);
  const people = useQuery((d) => new Map(listPeople(d, { archived: true }).map((x) => [x.id, x])), []);
  // A trip or an event with people on it: the friends are probably the same ones.
  const eventPeople = useQuery((d) => budgetPeople(activeTrip(d)?.people).filter((id) => people.has(id)), [people]);

  // The receipt's lines only count once friends are in: sorting lines is what splitting with them is.
  const lines = friends.length ? bill : [];
  const shares = shareBill(total, lines, friends, rows.reduce((a, r) => a + r.amount_minor, 0));
  const owed = shares?.friends ?? null;
  const friendItems = (f: Friend) => itemsOf(lines, f.person_id, f.items);
  const friendParts: SplitPart[] = owed ? friends.map((f, i) => ({ amount_minor: owed[i]!, category_id: null, tag_ids: [], person_id: f.person_id, items: friendItems(f) })) : [];
  const allParts = [...rows.map(({ key: _k, ...part }) => part), ...friendParts];
  const amounts = owed ? splitAmounts(total, allParts.map((r) => r.amount_minor)) : null;
  const rest = amounts?.[0] ?? total - allParts.reduce((a, r) => a + r.amount_minor, 0);
  const uncategorised = !main.category_id || rows.some((r) => !r.category_id);
  const ready = !!amounts && !uncategorised;
  const hint = !allParts.length ? t("transaction.split.hint.addPart")
    : !amounts ? (rows.some((r) => !r.amount_minor) || friendParts.some((f) => !f.amount_minor) ? t("transaction.split.hint.needAmount") : t("transaction.split.hint.tooMuch"))
      : t("transaction.split.hint.needCategory");
  const personName = (id: string) => people.get(id)?.name ?? "?";
  const money2 = (minor: number) => `${formatMinor(minor, currency)} ${currency}`;
  const list = friends.map((f, i) => `${personName(f.person_id)} ${money2(owed?.[i] ?? 0)}`).join(", ");
  const noteLine = friends.length && owed
    ? payer ? t("people.split.paidNoteLine", { name: personName(payer), total: money2(total), list: `${list}, ${t("people.split.youLower")} ${money2(shares!.me)}` })
      : t("people.split.noteLine", { list })
    : null;
  const draftNow: SplitDraft = { friends: friends.map(({ key: _k, ...f }) => f), bill, payer };
  // The entry sheet saves and leaves from here, taking this screen with it. When a friend paid, the
  // entry is only your part, and nothing of anyone else's is written: what they owe each other is theirs.
  const done = () => exit(() => resolvePick(p.key, payer && shares
    ? { main, parts: [], noteLine, paidBy: payer, mine: shares.me, mineItems: itemsOf(lines, ME), ...(tip ? { total } : {}) } satisfies SplitResult
    : { main, parts: allParts, noteLine, ...(tip ? { total } : {}) } satisfies SplitResult));
  // The whole bill as text, for the share sheet: who owes what, and what for.
  const shareBillText = () => {
    if (!shares) return;
    const mine = itemsOf(lines, ME);
    const text = billText({
      title: t("people.bill.shareTitle"), total: money2(total), paidBy: payer ? t("people.bill.paidBy", { name: personName(payer) }) : null,
      // Everyone on an equal share gets the line saying so; a typed amount is the whole of it.
      lines: [
        { name: t("people.split.youName"), amount: money2(shares.me), items: mine.map((it) => `${it.name} ${money2(it.amount_minor)}`), equal: true },
        ...friends.map((f, i) => ({ name: personName(f.person_id), amount: money2(owed?.[i] ?? 0), items: friendItems(f).map((it) => `${it.name} ${money2(it.amount_minor)}`), equal: f.fixed === null })),
      ].map(({ equal, ...l }) => (equal && shares.pool > 0 ? { ...l, items: [...l.items, t("people.bill.sharedPart", { amount: money2(Math.round(shares.pool / shares.ways)) })] } : l)),
    });
    void Share.share({ message: text });
  };
  const openTip = () => router.push({ pathname: "/pick/split-amount", params: { key: keys.tip, title: t("transaction.split.total"), currency, value: String(total) } });
  const openPeople = () => router.push({ pathname: "/pick/people", params: { key: keys.people, selected: friends.map((f) => f.person_id).join(",") } });
  // Typing one friend's amount takes them out of the equal share and leaves everyone else on it: the
  // rest is divided again between you and the others (friendAmounts), so nobody else needs editing.
  // The keypad is told what there is to divide and between how many, and says what the others come
  // to while the number is typed.
  const openFriendAmount = (f: Friend, amount: number) => {
    editingFriend.current = f.key;
    const others = friends.filter((x) => x.key !== f.key);
    const pool = total - rows.reduce((a, r) => a + r.amount_minor, 0) - itemsOf(lines, ME).reduce((a, it) => a + it.amount_minor, 0)
      - others.reduce((a, x) => a + (x.fixed ?? friendItems(x).reduce((b, it) => b + it.amount_minor, 0)), 0);
    // The most it can be is the whole pool less a minor unit for each share still divided equally
    // (yours included): those shrink to make room, but none of them may reach zero.
    const ways = 1 + others.filter((x) => x.fixed === null).length;
    router.push({ pathname: "/pick/split-amount", params: {
      key: keys.famt, title: t("people.split.howMuch", { name: personName(f.person_id) }), currency, value: String(amount),
      available: String(Math.max(pool, 0)), max: String(Math.max(pool - ways, 0)),
      pool: String(pool), ways: String(ways),
    } });
  };
  const openItems = (f: Friend) => {
    editingFriend.current = f.key;
    router.push({ pathname: "/pick/items", params: { key: keys.items, name: personName(f.person_id), currency, items: JSON.stringify(f.items) } });
  };

  // A part can only ever be worth what the entry still has: the rest of it, plus whatever this part
  // is already holding, since editing it hands that back first. The ceiling is a minor unit under
  // that, because the entry has to keep something to still be an entry — but what is printed is the
  // round figure it is a unit under, not the ceiling itself.
  const openAmount = (row: Row) => {
    editing.current = row.key;
    const available = Math.max(rest + row.amount_minor, 0);
    router.push({ pathname: "/pick/split-amount", params: {
      key: keys.amt, title: t("transaction.split.howMuch"), currency, value: String(row.amount_minor),
      available: String(available), max: String(Math.max(available - 1, 0)),
      kind: kindIsIncome ? "income" : "expense", category: row.category_id ?? "", tags: row.tag_ids.join(","), note: row.note ?? "",
    } });
  };
  // A new part opens on its amount: that is the question being asked, and a row sitting at zero is
  // the one thing that stops the split being saved.
  const add = () => {
    const row: Row = { key: newPickKey("part"), amount_minor: 0, category_id: null, tag_ids: [] };
    setRows((list) => [...list, row]);
    openAmount(row);
  };

  const tagLine = (tagIds: string[]) => tagIds.length
    ? <View style={styles.tags}>{tagIds.map((x) => { const tag = tagRows.get(x); return tag ? <TagPill key={x} name={tag.name} color={tag.color} /> : null; })}</View>
    : null;
  const catIcon = (categoryId: string | null) => {
    const cat = categoryId ? catNames.get(categoryId) : null;
    const icon = cat ? iconFor(cat.name, { icon: cat.icon, color: cat.color }) : null;
    return { cat, view: (
      <View style={[styles.catIcon, { backgroundColor: icon?.color ?? (C.fill as unknown as string) }]}>
        <SymbolView name={(icon?.icon as SFSymbol) ?? "folder.badge.plus"} size={15} tintColor={icon ? "white" : C.secondary} />
      </View>
    ) };
  };
  const money = (minor: number, missing: boolean, red?: boolean) => (
    <ButtonText fit={1} style={[styles.amount, missing && styles.missing, red && { color: C.red }]}>
      {formatMinor(minor, currency)} <Text style={styles.cur}>{currency}</Text>
    </ButtonText>
  );
  const mainIcon = catIcon(main.category_id);

  const mineLines = lines.filter((b) => b.holder === ME);
  const sharedLines = lines.filter((b) => b.holder === ALL);
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: C.bgGrouped }}>
    <BillDrag currency={currency} onMove={moveItem}>
      <ModalHeader title={t("transaction.split.title")} left={{ label: t("common.cancel"), onPress: () => router.back() }}
        right={{ label: t("people.toSplit.later"), onPress: () => exit(() => resolvePick(p.key, { main, parts: [], later: true, draft: draftNow } satisfies SplitResult)) }} />
      {p.photo ? (
        <Animated.View style={[{ overflow: "hidden" }, receiptStyle]} pointerEvents={receipt ? "auto" : "none"}>
          <ScrollView style={[styles.receipt, { height: receiptH }]} contentContainerStyle={{ flexGrow: 1 }}
            maximumZoomScale={5} minimumZoomScale={1} bouncesZoom centerContent showsVerticalScrollIndicator={false}
            accessible={receipt} accessibilityElementsHidden={!receipt} accessibilityLabel={t("people.split.receiptA11y")}>
            <Image source={{ uri: p.photo }} style={{ width: "100%", height: receiptH }} contentFit="contain" accessibilityIgnoresInvertColors />
          </ScrollView>
        </Animated.View>
      ) : null}
      {p.photo ? (
        <Tap onPress={() => setReceipt((v) => !v)} style={styles.receiptToggle} accessibilityRole="button" accessibilityLabel={receipt ? t("people.split.hideReceipt") : t("people.split.showReceipt")}>
          <SymbolView name={receipt ? "chevron.up" : "doc.text.image"} size={13} tintColor={C.tint} />
          <ButtonText style={styles.receiptToggleText}>{receipt ? t("people.split.hideReceipt") : t("people.split.showReceipt")}</ButtonText>
        </Tap>
      ) : null}
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" pointerEvents={focused ? "auto" : "none"}>
        {/* What is being divided: the receipt's total, which every row below adds up to. */}
        <View>
          <Tap onPress={p.tips ? openTip : undefined} disabled={!p.tips} style={styles.total} accessibilityRole={p.tips ? "button" : undefined}
            accessibilityLabel={`${t("transaction.split.total")}: ${formatMinor(total, currency)} ${currency}`} accessibilityHint={p.tips ? t("transaction.split.changeTotal") : undefined}>
            <Text style={styles.headerText}>{t("transaction.split.total")}</Text>
            <View style={styles.totalRight}>
              <Text style={styles.totalAmount}>{formatMinor(total, currency)} <Text style={styles.cur}>{currency}</Text></Text>
              {p.tips ? <SymbolView name="pencil" size={14} tintColor={C.tint} /> : null}
            </View>
          </Tap>
          {tip ? (
            <Text style={styles.tipText}>{t("transaction.split.wasTotal", { amount: formatMinor(Math.abs(Number(p.total) || 0), currency), currency })}</Text>
          ) : null}
        </View>

        {/* Who paid the bill. You, as a rule; when a friend did, your part is what you owe them, and
            the others' parts are shown only so the whole bill can be sent round. */}
        {friends.length ? (
          <View>
            <View style={styles.header} accessibilityRole="header"><Text style={styles.headerText}>{t("people.split.whoPaid")}</Text></View>
            <ChipRow>
              <Chip label={t("people.split.youName")} active={!payer} onPress={() => setPayer(null)} />
              {friends.map((f) => <Chip key={f.key} label={personName(f.person_id)} active={payer === f.person_id} onPress={() => setPayer(f.person_id)} />)}
            </ChipRow>
          </View>
        ) : null}

        {/* The receipt's lines nobody has taken: shared equally. Each is dragged (or tapped) onto
            whoever had it, below. */}
        {lines.length ? (
          <Zone holder={ALL} label={t("people.bill.shared")}>
            <View style={styles.header}><Text style={styles.headerText} accessibilityRole="header">{t("people.bill.shared")}</Text></View>
            <View style={[styles.card, styles.zoneCard]}>
              {sharedLines.length ? <BillChips items={sharedLines} /> : <Text style={styles.caption}>{t("people.bill.sharedEmpty")}</Text>}
              <Text style={styles.caption}>{t("people.bill.hint")}</Text>
            </View>
          </Zone>
        ) : null}

        {/* The explanation is for the empty screen; once there is something on it, the rows say it. */}
        {!rows.length && !friends.length ? <Text style={styles.intro}>{t("transaction.split.intro")}</Text> : null}

        <Zone holder={ME} label={t("people.split.youName")}>
          {friends.length ? <View style={styles.header} accessibilityRole="header"><Text style={styles.headerText}>{payer ? t("people.split.youOwe", { name: personName(payer) }) : t("people.split.you")}</Text></View> : null}
          <View style={styles.card}>
            <View style={styles.row}>
              {mainIcon.view}
              <View style={styles.middle}>
                <Tap onPress={() => openCat(null, main.category_id)} hitSlop={4} accessibilityRole="button"
                  accessibilityLabel={mainIcon.cat ? t("transaction.split.restCategoryA11y", { name: catName(mainIcon.cat) }) : t("transaction.split.chooseRestCategory")}>
                  <Text style={[styles.catText, !mainIcon.cat && styles.missing]}>{mainIcon.cat ? catName(mainIcon.cat) : t("transaction.split.chooseCategory")}</Text>
                </Tap>
                <Tap onPress={() => openTags(null, main.tag_ids, main.category_id)} hitSlop={4} accessibilityRole="button"
                  accessibilityLabel={main.tag_ids.length ? t("transaction.split.restTagsA11y", { names: main.tag_ids.map((x) => tagRows.get(x)?.name ?? "").filter(Boolean).join(", ") }) : t("transaction.split.addRestTags")}>
                  {tagLine(main.tag_ids) ?? <Text style={styles.tagHint}>{t("transaction.split.addTags")}</Text>}
                </Tap>
                {main.note !== undefined ? (
                <Tap onPress={() => openNote(null, main.note)} hitSlop={4} accessibilityRole="button" accessibilityLabel={main.note ? t("transaction.split.noteA11y", { note: main.note }) : t("transaction.split.addNote")}>
                  {main.note ? <Text style={styles.noteText} numberOfLines={3}>{main.note}</Text> : <Text style={styles.tagHint}>{t("transaction.split.addNote")}</Text>}
                </Tap>
                ) : null}
                {friends.length && mineLines.length ? <BillChips items={mineLines} /> : null}
              </View>
              <View style={styles.right}>
                {money(rest, false, rest <= 0)}
                {rows.length && !friends.length ? <Text style={styles.caption}>{t("transaction.split.rest")}</Text> : null}
              </View>
              <View style={styles.remove} />
            </View>

            {rows.map((r, i) => {
              const icon = catIcon(r.category_id);
              return (
                <Pressable key={r.key} onPress={() => openAmount(r)} style={({ pressed }) => [styles.row, styles.divider, pressed && { backgroundColor: C.fill }]}
                  accessibilityRole="button" accessibilityLabel={t("transaction.split.partA11y", { n: i + 2, amount: formatMinor(r.amount_minor, currency), currency, category: icon.cat ? catName(icon.cat) : t("transaction.split.noCategory") })}>
                  {icon.view}
                  <View style={styles.middle}>
                    <Text style={[styles.catText, !icon.cat && styles.missing]}>{icon.cat ? catName(icon.cat) : t("transaction.split.chooseCategory")}</Text>
                    {tagLine(r.tag_ids)}
                    <Tap onPress={() => openNote(r.key, r.note)} hitSlop={4} accessibilityRole="button" accessibilityLabel={r.note ? t("transaction.split.noteA11y", { note: r.note }) : t("transaction.split.addNote")}>
                  {r.note ? <Text style={styles.noteText} numberOfLines={3}>{r.note}</Text> : <Text style={styles.tagHint}>{t("transaction.split.addNote")}</Text>}
                </Tap>
                  </View>
                  <View style={styles.right}>{money(r.amount_minor, !r.amount_minor)}</View>
                  <Tap onPress={() => setRows((list) => list.filter((x) => x.key !== r.key))} hitSlop={10}
                    accessibilityRole="button" accessibilityLabel={t("transaction.split.removePart", { n: i + 2 })} style={styles.remove}>
                    <SymbolView name="minus.circle.fill" size={20} tintColor={C.tertiary} />
                  </Tap>
                </Pressable>
              );
            })}

            {/* Split with friends, the bill is the friends' and yours: no parts of your own on top. */}
            {friends.length ? null : (
              <Pressable onPress={add} style={({ pressed }) => [styles.add, styles.divider, pressed && { backgroundColor: C.fill }]} accessibilityRole="button" accessibilityLabel={t("transaction.split.addPart")}>
                <SymbolView name="plus.circle.fill" size={20} tintColor={C.tint} />
                <ButtonText style={styles.addText}>{t("transaction.split.addPart")}</ButtonText>
              </Pressable>
            )}
          </View>
        </Zone>

        {/* Two ways to split, and the first step picks one: parts of your own spending, or the bill
            shared with friends. Once a part of your own is added the split is about your spending,
            so the friends button goes, and once a friend is in, Add a part goes; it is its own
            button so the two are not read as one list. */}
        {!friends.length && !rows.length ? (
          <Pressable onPress={openPeople} style={({ pressed }) => [styles.friendsButton, pressed && { backgroundColor: C.fill }]} accessibilityRole="button" accessibilityLabel={t("people.split.withFriends")}>
            <SymbolView name="person.2.fill" size={18} tintColor={C.tint} />
            <ButtonText style={styles.addText}>{t("people.split.withFriends")}</ButtonText>
          </Pressable>
        ) : null}
        {!friends.length && !rows.length && eventPeople.length ? (
          <Tap onPress={() => setPeople(eventPeople)} style={styles.suggest} accessibilityRole="button" accessibilityLabel={t("people.split.withEvent", { names: eventPeople.map(personName).join(", ") })}>
            <SymbolView name="person.2.fill" size={15} tintColor={C.tint} />
            <ButtonText style={styles.suggestText}>{t("people.split.withEvent", { names: eventPeople.map(personName).join(", ") })}</ButtonText>
          </Tap>
        ) : null}

        {/* Friends: a name and what they owe. What they had sits under the name only once there is
            some; the list button adds it. Adding or removing friends is the picker's job (Edit). */}
        {friends.length ? (
          <View>
            <View style={styles.header}>
              <Text style={styles.headerText} accessibilityRole="header">{payer ? t("people.split.others") : t("people.split.owes")}</Text>
              <Tap onPress={openPeople} hitSlop={10} accessibilityRole="button" accessibilityLabel={t("people.split.edit")}><ButtonText style={styles.headerLink}>{t("people.split.edit")}</ButtonText></Tap>
            </View>
            <View style={styles.card}>
              {friends.map((f, i) => {
                const person = people.get(f.person_id);
                const amount = owed?.[i] ?? 0;
                const name = personName(f.person_id);
                const remove = () => setFriends((list) => list.filter((x) => x.key !== f.key));
                const theirLines = lines.filter((b) => b.holder === f.person_id);
                return (
                  <Zone key={f.key} holder={f.person_id} label={name}>
                  <Pressable onPress={() => openFriendAmount(f, amount)} style={({ pressed }) => [styles.row, i > 0 && styles.divider, pressed && { backgroundColor: C.fill }]}
                    accessibilityRole="button" accessibilityLabel={t("people.split.friendA11y", { name, amount: formatMinor(amount, currency), currency })}
                    accessibilityActions={[{ name: "items", label: t("people.split.addItems") }, { name: "remove", label: t("people.split.removeFriend", { name }) }]}
                    onAccessibilityAction={(e) => (e.nativeEvent.actionName === "remove" ? remove() : openItems(f))}>
                    {person ? <PersonAvatar person={person} /> : <View style={styles.catIcon} />}
                    <View style={styles.middle}>
                      <Text style={styles.catText}>{name}</Text>
                      {f.items.length ? <Text style={styles.itemsText}>{f.items.map((it) => it.name).join(", ")}</Text> : null}
                      {payer === f.person_id ? <Text style={styles.caption}>{t("people.split.paidAll")}</Text> : null}
                      <BillChips items={theirLines} />
                    </View>
                    <View style={styles.right}>
                      {money(amount, !amount)}
                      {f.fixed !== null ? (
                        <Tap onPress={() => setFriends((list) => list.map((x) => (x.key === f.key ? { ...x, fixed: null } : x)))} hitSlop={8}
                          accessibilityRole="button" accessibilityLabel={t("people.split.equalA11y")} style={styles.equal}>
                          <Text style={styles.caption}>{t("people.split.fixed")}</Text>
                          <SymbolView name="equal.circle" size={13} tintColor={C.tint} />
                        </Tap>
                      ) : null}
                    </View>
                    {/* What they had: a basket, filled once there is something in it. A bare list glyph
                        read as a menu or a drag handle. */}
                    <Tap onPress={() => openItems(f)} hitSlop={6} accessibilityRole="button" accessibilityLabel={t("people.split.addItems")}
                      style={[styles.remove, styles.items, f.items.length ? styles.itemsOn : null]}>
                      <SymbolView name={f.items.length ? "basket.fill" : "basket"} size={19} tintColor={f.items.length ? C.onTint : C.tint} />
                    </Tap>
                  </Pressable>
                  </Zone>
                );
              })}
            </View>
            {shares ? (
              <Tap onPress={shareBillText} style={styles.shareLink} accessibilityRole="button" accessibilityLabel={t("people.bill.share")}>
                <SymbolView name="square.and.arrow.up" size={15} tintColor={C.tint} />
                <ButtonText style={styles.suggestText}>{t("people.bill.share")}</ButtonText>
              </Tap>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
      <View style={{ paddingBottom: Math.max(insets.bottom, S.md), paddingTop: S.sm, backgroundColor: C.bgGrouped }}>
        <ConfirmBar
          amount={amounts ? t("transaction.split.entries", { count: amounts.length }) : t("transaction.split.notYet")}
          label={ready ? t("transaction.split.save") : hint}
          disabled={!ready} onPress={done} />
      </View>
    </BillDrag>
    </GestureHandlerRootView>
  );
}

/** A place a receipt line can be dropped (components/BillDrag.tsx); it lights up while one is held over it. */
function Zone({ holder, label, children }: { holder: Holder; label: string; children: ReactNode }) {
  const { attach, active } = useDropZone(holder, label);
  return <View ref={attach} collapsable={false} style={active ? styles.zoneOn : null}>{children}</View>;
}

const styles = themed(() => StyleSheet.create({
  zoneOn: { borderRadius: R.card, backgroundColor: C.fill },
  zoneCard: { paddingVertical: S.md, gap: S.sm },
  shareLink: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: S.sm, minHeight: 44, marginTop: S.sm },
  content: { padding: S.md, gap: S.md },
  intro: { fontSize: 15, lineHeight: 20, color: C.secondary, paddingHorizontal: S.xs },
  card: { backgroundColor: C.card, borderRadius: R.card, paddingHorizontal: S.md },
  row: { flexDirection: "row", alignItems: "center", gap: S.md, minHeight: 64, paddingVertical: S.sm },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  catIcon: { width: 32, height: 32, borderRadius: R.sm, alignItems: "center", justifyContent: "center" },
  middle: { flex: 1, gap: 4 },
  catText: { fontSize: 17, color: C.label },
  missing: { color: C.tertiary },
  tags: { flexDirection: "row", alignItems: "center", gap: 4, flexWrap: "wrap" },
  noteText: { fontSize: 15, color: C.secondary },
  tagHint: { fontSize: 15, color: C.tint },
  // The amounts are one column: right-aligned, same width of figure, whatever sits beside them.
  right: { alignItems: "flex-end", flexShrink: 0 },
  amount: { fontFamily: Fonts.rounded, fontSize: 17, fontWeight: "600", color: C.label, fontVariant: ["tabular-nums"], textAlign: "right" },
  cur: { fontSize: 15, fontWeight: "500", color: C.secondary },
  caption: { fontSize: 13, color: C.secondary },
  remove: { width: 36, alignItems: "center", justifyContent: "center" },
  items: { height: 36, borderRadius: R.pill, backgroundColor: C.fill },
  itemsOn: { backgroundColor: C.tint },
  add: { flexDirection: "row", alignItems: "center", gap: S.md, minHeight: 50, paddingLeft: 5 },
  addText: { fontFamily: Fonts.rounded, fontSize: 17, fontWeight: "600", color: C.tint },
  receipt: { flexGrow: 0, backgroundColor: C.card },
  receiptToggle: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 36 },
  receiptToggleText: { fontFamily: Fonts.rounded, fontSize: 15, fontWeight: "600", color: C.tint },
  itemsText: { fontSize: 15, color: C.secondary },
  equal: { flexDirection: "row", alignItems: "center", gap: 3 },
  suggest: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: S.sm, minHeight: 44, paddingHorizontal: S.md, borderRadius: R.pill, backgroundColor: C.card, alignSelf: "center" },
  suggestText: { fontFamily: Fonts.rounded, fontSize: 17, fontWeight: "600", color: C.tint, flexShrink: 1 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", paddingHorizontal: S.xs, paddingBottom: 6 },
  headerText: { fontSize: 15, color: C.secondary, textTransform: "uppercase", letterSpacing: 0.4 },
  friendsButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: S.sm, minHeight: 50, borderRadius: R.md, backgroundColor: C.card },
  headerLink: { fontSize: 17, color: C.tint },
  // Flush with the screen's edges, the same inset both sides as the section headers below it.
  total: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", paddingHorizontal: S.xs },
  tip: { flexDirection: "row", alignItems: "center", gap: 5, alignSelf: "flex-end", marginRight: S.xs, minHeight: 30 },
  tipText: { fontSize: 13, color: C.secondary, textAlign: "right", marginRight: S.xs },
  totalRight: { flexDirection: "row", alignItems: "center", gap: 6 },
  totalAmount: { fontFamily: Fonts.rounded, fontSize: 26, fontWeight: "700", color: C.label, fontVariant: ["tabular-nums"] },
}));
