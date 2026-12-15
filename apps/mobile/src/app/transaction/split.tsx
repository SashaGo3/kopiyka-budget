import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { Pressable, ScrollView, Share, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { GestureHandlerRootView, ScrollView as GestureScrollView } from "react-native-gesture-handler";
import { router, useIsFocused, useLocalSearchParams } from "expo-router";
import { openOnce } from "@/lib/nav";
import { Image } from "expo-image";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ALL, ME, activeTrip, shareRepayments, type ItemOrder, billFromReceipt, byAmount, billText, budgetPeople, formatMinor, iconFor, itemsOf, listPeople, listRows, partsFromLines, shareBill, splitAmounts, splitDraft, type BillItem, type Holder, type ShareItem, type SplitDraft, type SplitPart } from "@kopiyka/core";
import { useQuery } from "@/store";
import { newPickKey, resolvePick, usePickResult } from "@/store/pick";
import { ConfirmBar } from "@/components/Keypad";
import type { AmountPick } from "@/app/pick/amount";
import { ButtonText, Chip, ChipRow, ModalHeader, TagPill, Tap, useLargeText } from "@/components/ui";
import { BillChips, BillDrag, BillHint, SelectAll, SelectSpace, useBillScroll, useBillSliding, useDropZone } from "@/components/BillDrag";
import { OrderToggle } from "@/components/OrderToggle";
import { Alert } from "@/kit/Dialog";
import { db } from "@/db";
import { usePhotoReading } from "@/lib/photoText";
import { PersonAvatar } from "@/components/PersonAvatar";
import { C, R, S, themed, Fonts, Type } from "@/constants/theme";
import { useDirty, useDiscardGuard } from "@/lib/discard";
import { t } from "@/i18n";
import { reduceMotion } from "@/lib/motion";
import { catName } from "@/lib/names";

type Row = SplitPart & { key: string };

type Friend = { key: string; id?: string; person_id: string; items: ShareItem[]; fixed: number | null };

export interface SplitResult {
  main: { category_id: string | null; tag_ids: string[]; note?: string };
  parts: SplitPart[];
  noteLine?: string | null;
  total?: number;
  later?: boolean;
  draft?: SplitDraft | null;
  paidBy?: string;
  mine?: number;
  mineItems?: ShareItem[];
  owes?: { person_id: string; amount_minor: number; items: ShareItem[] }[];
}

export default function SplitEditor() {
  const insets = useSafeAreaInsets();
  const large = useLargeText();
  const p = useLocalSearchParams<{ key: string; currency: string; total: string; kind: string; main: string; parts: string; photo?: string; tips?: string; draft?: string; payer?: string; joined?: string; people?: string; bill?: string; receiptTotal?: string; ask?: string }>();
  const canPayer = p.payer === "1";
  const [draft] = useState(() => splitDraft(p.draft));
  const focused = useIsFocused();
  const { height } = useWindowDimensions();
  const [receipt, setReceipt] = useState(!!p.photo);
  const receiptH = Math.round(height * 0.38);
  const receiptShown = useSharedValue(p.photo ? 1 : 0);
  useEffect(() => {
    receiptShown.value = withTiming(receipt ? 1 : 0, { duration: reduceMotion() ? 0 : 300, easing: Easing.out(Easing.cubic) });
  }, [receipt, receiptShown]);
  const receiptStyle = useAnimatedStyle(() => ({ height: receiptShown.value * receiptH, opacity: receiptShown.value }));
  const currency = p.currency ?? "EUR";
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
    let saved: SplitPart[] = [];
    try { saved = (JSON.parse(p.parts) as SplitPart[]).filter((x) => x.person_id); } catch { saved = []; }
    const idOf = (personId: string) => saved.find((x) => x.person_id === personId)?.id;
    if (draft?.friends.length) return draft.friends.map((f) => ({ ...f, key: newPickKey("friend"), id: idOf(f.person_id) }));
    if (!saved.length && p.people) return p.people.split(",").filter(Boolean).map((id) => ({ key: newPickKey("friend"), person_id: id, items: [], fixed: null }));
    return saved.map((x) => ({ key: newPickKey("friend"), id: x.id, person_id: x.person_id!, items: x.items ?? [], fixed: x.amount_minor }));
  });
  const [order, setOrder] = useState<ItemOrder>("receipt");
  const [bill, setBill] = useState<BillItem[]>(() => {
    const held = new Set([ALL, ME, ...(draft?.friends ?? []).map((f) => f.person_id)]);
    if (!draft?.bill.length && p.bill) {
      try {
        const lines = JSON.parse(p.bill) as { name: string; price: number }[];
        return billFromReceipt(lines, Number(p.receiptTotal) || 0, Math.abs(Number(p.total) || 0)).map((it, i) => ({ ...it, key: `b${i}`, holder: ALL }));
      } catch { return []; }
    }
    return (draft?.bill ?? []).map((b) => (held.has(b.holder) ? b : { ...b, holder: ALL }));
  });
  const [payer, setPayer] = useState<string | null>(() => (p.payer === "1" ? draft?.payer ?? null : null));
  const [mineFixed, setMineFixed] = useState<number | null>(() => draft?.mine ?? null);
  const reading = usePhotoReading(draft?.bill.length || p.bill ? null : p.photo);
  const seeded = useRef(!!draft?.bill.length || bill.length > 0);
  useEffect(() => {
    const r = reading.parse;
    if (seeded.current || !r?.items.length) return;
    seeded.current = true;
    setBill(billFromReceipt(r.items, r.total, total).map((it, i) => ({ ...it, key: `b${i}`, holder: ALL })));
  }, [reading.parse]); // eslint-disable-line react-hooks/exhaustive-deps
  const moveItem = useCallback((key: string, to: Holder) => setBill((list) => list.map((b) => (b.key === key ? { ...b, holder: to } : b))), []);
  const exit = useDiscardGuard(useDirty([tip, main, rows.map(({ key: _k, ...part }) => part), friends.map(({ key: _k, ...f }) => f), bill.map((b) => b.holder), payer, mineFixed]));

  const keys = useMemo(() => ({ cat: newPickKey("scat"), tags: newPickKey("stags"), amt: newPickKey("samt"), people: newPickKey("speople"), famt: newPickKey("sfamt"), items: newPickKey("sitems"), tip: newPickKey("stip"), note: newPickKey("snote"), mine: newPickKey("smine") }), []);
  usePickResult<number>(keys.mine, useCallback((v: number) => setMineFixed(Math.abs(v)), []));
  usePickResult<number>(keys.tip, useCallback((v: number) => setTip(Math.abs(v) - Math.abs(Number(p.total) || 0)), [p.total]));
  const editingFriend = useRef<string | null>(null);
  const patchFriend = useCallback((change: (f: Friend) => Friend) => {
    const key = editingFriend.current;
    setFriends((list) => list.map((f) => (f.key === key ? change(f) : f)));
  }, []);
  usePickResult<number>(keys.famt, useCallback((v: number) => patchFriend((f) => ({ ...f, fixed: Math.abs(v) })), [patchFriend]));
  usePickResult<ShareItem[]>(keys.items, useCallback((v: ShareItem[]) => patchFriend((f) => ({ ...f, items: v })), [patchFriend]));
  const setPeople = useCallback((ids: string[]) => {
    setFriends((list) => [
      ...list.filter((f) => ids.includes(f.person_id)),
      ...ids.filter((id) => !list.some((f) => f.person_id === id)).map((id) => ({ key: newPickKey("friend"), person_id: id, items: [], fixed: null })),
    ]);
    setBill((list) => list.map((b) => (b.holder !== ALL && b.holder !== ME && !ids.includes(b.holder) ? { ...b, holder: ALL } : b)));
    setPayer((x) => (x && ids.includes(x) ? x : null));
  }, []);
  const friendsNow = useRef(friends);
  friendsNow.current = friends;
  usePickResult<string[]>(keys.people, useCallback((ids: string[]) => {
    const leaving = friendsNow.current.filter((f) => !ids.includes(f.person_id) && f.id);
    const repaid = leaving.reduce((a, f) => a + shareRepayments(db, f.id!), 0);
    if (!repaid) { setPeople(ids); return; }
    const names = leaving.map((f) => people.get(f.person_id)?.name ?? "?").join(", ");
    Alert.alert(t("people.split.removePaidTitle", { name: names }), t("people.split.removePaidBody", { name: names, amount: `${formatMinor(repaid, currency)} ${currency}` }), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("people.split.removePaidAction", { name: names }), style: "destructive", onPress: () => setPeople(ids) },
    ]);
  }, [setPeople, currency])); // eslint-disable-line react-hooks/exhaustive-deps
  const editing = useRef<string | null>(null);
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
    const taken = [key === null ? null : main.category_id, ...rows.filter((x) => x.key !== key).map((x) => x.category_id)].filter((x): x is string => !!x && x !== selected);
    router.push({ pathname: "/pick/category", params: { key: keys.cat, kind: kindIsIncome ? "income" : "expense", selected: selected ?? "", taken: taken.join(",") } });
  };
  const openTags = (key: string | null, selected: string[], category: string | null) => {
    editing.current = key;
    router.push({ pathname: "/pick/tags", params: { key: keys.tags, selected: selected.join(","), category: category ?? "" } });
  };
  usePickResult<string | null>(keys.cat, useCallback((v) => patch((r) => ({ ...r, category_id: v })), [patch]));
  usePickResult<string[]>(keys.tags, useCallback((v) => patch((r) => ({ ...r, tag_ids: v })), [patch]));
  usePickResult<string>(keys.note, useCallback((v: string) => patch((r) => ({ ...r, note: v })), [patch]));
  const openNote = (key: string | null, value: string | null | undefined) => {
    editing.current = key;
    router.push({ pathname: "/pick/text", params: { key: keys.note, title: t("transaction.split.note"), value: value ?? "", multiline: "1" } });
  };
  usePickResult<AmountPick>(keys.amt, useCallback((v: AmountPick) =>
    patch((r) => ({ ...r, amount_minor: Math.abs(v.minor), category_id: v.category_id, tag_ids: v.tag_ids, note: v.note ?? null })), [patch]));

  const catNames = useQuery((d) => new Map(listRows(d, "categories", "deleted=0").map((c) => [c.id, c])), []);
  const tagRows = useQuery((d) => new Map(listRows(d, "tags", "deleted=0").map((x) => [x.id, x])), []);
  const people = useQuery((d) => new Map(listPeople(d, { archived: true }).map((x) => [x.id, x])), []);
  const eventPeople = useQuery((d) => budgetPeople(activeTrip(d)?.people).filter((id) => people.has(id)), [people]);

  const byCategory = !friends.length && bill.length > 0;
  const lines = friends.length ? bill : [];
  const shown = byCategory ? bill : lines;
  const parts = byCategory ? partsFromLines(rows, bill) : rows;
  const ownParts = parts.reduce((a, r) => a + r.amount_minor, 0);
  const shares = shareBill(total, lines, friends, ownParts, friends.length ? mineFixed : null);
  const owed = shares?.friends ?? null;
  const friendItems = (f: Friend) => itemsOf(lines, f.person_id, f.items);
  const friendParts: SplitPart[] = owed ? friends.map((f, i) => ({ ...(f.id ? { id: f.id } : {}), amount_minor: owed[i]!, category_id: null, tag_ids: [], person_id: f.person_id, items: friendItems(f) })) : [];
  const allParts = [...parts.map(({ key: _k, ...part }) => part), ...friendParts];
  const amounts = owed ? splitAmounts(total, allParts.map((r) => r.amount_minor)) : null;
  const rest = amounts?.[0] ?? total - allParts.reduce((a, r) => a + r.amount_minor, 0);
  const uncategorised = !main.category_id || rows.some((r) => !r.category_id);
  const unsplit = p.joined === "1" && !allParts.length && !friends.length && !!main.category_id;
  const ready = (!!amounts && !uncategorised) || unsplit;
  const needsCategory = !ready && !!amounts && uncategorised;
  const chooseMissing = () => {
    if (!main.category_id) { openCat(null, null); return; }
    const row = rows.find((r) => !r.category_id);
    if (row) openCat(row.key, null);
  };
  const hint = !allParts.length ? t("transaction.split.hint.addPart")
    : !amounts ? (rows.some((r) => !r.amount_minor) || friendParts.some((f) => !f.amount_minor) ? t("transaction.split.hint.needAmount") : t("transaction.split.hint.tooMuch"))
      : t("transaction.split.hint.needCategory");
  const personName = (id: string) => people.get(id)?.name ?? "?";
  const money2 = (minor: number) => `${formatMinor(minor, currency)} ${currency}`;
  const list = friends.map((f, i) => `${personName(f.person_id)} ${money2(owed?.[i] ?? 0)}`).join(", ");
  const noteLine = friends.length && owed && payer
    ? t("people.split.paidNoteLine", { name: personName(payer), total: money2(total), list: `${list}, ${t("people.split.youLower")} ${money2(shares!.me)}` })
    : null;
  const draftNow: SplitDraft = { friends: friends.map(({ key: _k, ...f }) => f), bill, payer, ...(mineFixed !== null ? { mine: mineFixed } : {}) };
  const done = () => exit(() => resolvePick(p.key, payer && shares
    ? { main, parts: [], noteLine, paidBy: payer, mine: shares.me, mineItems: itemsOf(lines, ME), ...(tip ? { total } : {}),
      owes: friends.map((f, i) => ({ person_id: f.person_id, amount_minor: owed?.[i] ?? 0, items: friendItems(f) })).filter((o) => o.person_id !== payer && o.amount_minor > 0) } satisfies SplitResult
    : { main, parts: allParts, noteLine, ...(tip ? { total } : {}), ...(friends.length ? { draft: draftNow, mineItems: itemsOf(lines, ME) } : {}), ...(byCategory ? { mineItems: [...itemsOf(bill, ME), ...itemsOf(bill, ALL)] } : {}) } satisfies SplitResult));
  const shareBillText = () => {
    if (!shares) return;
    const mine = itemsOf(lines, ME);
    const common = byAmount(itemsOf(lines, ALL), (it) => it.amount_minor);
    const text = billText({
      title: t("people.bill.shareTitle"), total: money2(total), paidBy: payer ? t("people.bill.paidBy", { name: personName(payer) }) : null,
      lines: [
        { name: t("people.split.youName"), amount: money2(shares.me), items: mine.map((it) => `${it.name} ${money2(it.amount_minor)}`), equal: true },
        ...friends.map((f, i) => ({ name: personName(f.person_id), amount: money2(owed?.[i] ?? 0), items: friendItems(f).map((it) => `${it.name} ${money2(it.amount_minor)}`), equal: f.fixed === null })),
      ].map(({ equal, ...l }) => (equal && shares.pool > 0 ? { ...l, items: [...l.items, t("people.bill.sharedPart", { amount: money2(Math.round(shares.pool / shares.ways)) })] } : l))
        .concat(common.length && shares.pool > 0 ? [{ name: t("people.bill.shared"), amount: money2(shares.pool), items: common.map((it) => `${it.name} ${money2(it.amount_minor)}`) }] : []),
    });
    void Share.share({ message: text });
  };
  const openTip = () => router.push({ pathname: "/pick/split-amount", params: { key: keys.tip, title: t("transaction.split.total"), currency, value: String(total) } });
  const openPeople = () => router.push({ pathname: "/pick/people", params: { key: keys.people, selected: friends.map((f) => f.person_id).join(",") } });
  useEffect(() => {
    if (p.ask !== "1" || friends.length) return;
    const id = setTimeout(() => openOnce(`speople:${p.key}`, openPeople), 400);
    return () => clearTimeout(id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const openFriendAmount = (f: Friend, amount: number) => {
    editingFriend.current = f.key;
    const others = friends.filter((x) => x.key !== f.key);
    const pool = total - ownParts - (mineFixed ?? itemsOf(lines, ME).reduce((a, it) => a + it.amount_minor, 0))
      - others.reduce((a, x) => a + (x.fixed ?? friendItems(x).reduce((b, it) => b + it.amount_minor, 0)), 0);
    const ways = (mineFixed === null ? 1 : 0) + others.filter((x) => x.fixed === null).length;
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

  const openMine = () => {
    const others = friends.reduce((a, x) => a + (x.fixed ?? friendItems(x).reduce((b, it) => b + it.amount_minor, 0)), 0);
    const pool = total - ownParts - others;
    const ways = 1 + friends.filter((x) => x.fixed === null).length;
    router.push({ pathname: "/pick/split-amount", params: {
      key: keys.mine, title: t("people.split.yourPart"), currency, value: String(shares?.me ?? 0),
      available: String(Math.max(pool, 0)), max: String(Math.max(pool, 0)), pool: String(pool), ways: String(ways),
    } });
  };
  const openAmount = (row: Row) => {
    editing.current = row.key;
    const available = Math.max(rest + row.amount_minor, 0);
    router.push({ pathname: "/pick/split-amount", params: {
      key: keys.amt, title: t("transaction.split.howMuch"), currency, value: String(row.amount_minor),
      available: String(available), max: String(Math.max(available - 1, 0)),
      kind: kindIsIncome ? "income" : "expense", category: row.category_id ?? "", tags: row.tag_ids.join(","), note: row.note ?? "",
    } });
  };
  const add = () => {
    const row: Row = { key: newPickKey("part"), amount_minor: 0, category_id: null, tag_ids: [] };
    setRows((list) => [...list, row]);
    if (byCategory) openCat(row.key, null); else openAmount(row);
  };
  const addWithLines = (keys: string[]) => {
    const row: Row = { key: newPickKey("part"), amount_minor: 0, category_id: null, tag_ids: [] };
    setRows((list) => [...list, row]);
    setBill((list) => list.map((b) => (keys.includes(b.key) ? { ...b, holder: row.key } : b)));
    openCat(row.key, null);
  };
  const removePart = (key: string) => {
    setRows((list) => list.filter((x) => x.key !== key));
    setBill((list) => list.map((b) => (b.holder === key ? { ...b, holder: ALL } : b)));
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

  const dockAvatar = (holder: string) => {
    const person = people.get(holder);
    if (person) return <PersonAvatar person={person} size={40} />;
    if (byCategory) return catIcon(holder === ME ? main.category_id : rows.find((r) => r.key === holder)?.category_id ?? null).view;
    return (
      <View style={styles.dockIcon}>
        <SymbolView name={holder === ALL ? "person.3.fill" : "person.fill"} size={holder === ALL ? 20 : 18} tintColor={C.onTint} />
      </View>
    );
  };
  const mineLines = shown.filter((b) => b.holder === ME);
  const sharedLines = shown.filter((b) => b.holder === ALL);
  const partName = (categoryId: string | null) => { const cat = categoryId ? catNames.get(categoryId) : null; return cat ? catName(cat) : t("transaction.split.noCategory"); };
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: C.bgGrouped }}>
    <BillDrag currency={currency} order={order} onMove={moveItem} avatar={dockAvatar}
      other={byCategory ? { label: t("transaction.split.otherCategory"), icon: <View style={[styles.catIcon, { backgroundColor: C.fill }]}><SymbolView name="plus" size={15} tintColor={C.tint} /></View>, onPick: addWithLines } : undefined}>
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
      <Scroller focused={focused}>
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

        {friends.length && canPayer ? (
          <View>
            <View style={styles.header} accessibilityRole="header"><Text style={styles.headerText}>{t("people.split.whoPaid")}</Text></View>
            <ChipRow>
              <Chip label={t("people.split.youName")} active={!payer} onPress={() => setPayer(null)} />
              {friends.map((f) => <Chip key={f.key} label={personName(f.person_id)} active={payer === f.person_id} onPress={() => setPayer(f.person_id)} />)}
            </ChipRow>
          </View>
        ) : null}

        {!rows.length && !friends.length ? <Text style={styles.intro}>{t("transaction.split.intro")}</Text> : null}

        <Zone holder={ME} label={byCategory ? partName(main.category_id) : t("people.split.youName")}>
          {friends.length ? <View style={styles.header} accessibilityRole="header"><Text style={styles.headerText}>{payer ? t("people.split.youOwe", { name: personName(payer) }) : t("people.split.you")}</Text></View> : null}
          <View style={styles.card}>
            <View style={[styles.row, large && styles.rowLarge]}>
              {mainIcon.view}
              <View style={[styles.middle, large && styles.middleLarge]}>
                {mainIcon.cat ? (
                  <Tap onPress={() => openCat(null, main.category_id)} hitSlop={4} accessibilityRole="button"
                    accessibilityLabel={t("transaction.split.restCategoryA11y", { name: catName(mainIcon.cat) })}>
                    <Text style={styles.catText}>{catName(mainIcon.cat)}</Text>
                  </Tap>
                ) : <View style={styles.pills}><Chip raised compact icon="square.grid.2x2" label={t("transaction.split.chooseCategory")} a11yLabel={t("transaction.split.chooseRestCategory")} onPress={() => openCat(null, null)} /></View>}
                {main.tag_ids.length ? (
                  <Tap onPress={() => openTags(null, main.tag_ids, main.category_id)} hitSlop={4} accessibilityRole="button"
                    accessibilityLabel={t("transaction.split.restTagsA11y", { names: main.tag_ids.map((x) => tagRows.get(x)?.name ?? "").filter(Boolean).join(", ") })}>
                    {tagLine(main.tag_ids)}
                  </Tap>
                ) : null}
                {main.note ? (
                  <Tap onPress={() => openNote(null, main.note)} hitSlop={4} accessibilityRole="button" accessibilityLabel={t("transaction.split.noteA11y", { note: main.note })}>
                    <Text style={styles.noteText} numberOfLines={3}>{main.note}</Text>
                  </Tap>
                ) : null}
                {!main.tag_ids.length || (main.note !== undefined && !main.note) ? (
                  <View style={styles.pills}>
                    {!main.tag_ids.length ? <Chip raised compact icon="number" label={t("transaction.split.addTags")} a11yLabel={t("transaction.split.addRestTags")} onPress={() => openTags(null, main.tag_ids, main.category_id)} /> : null}
                    {main.note !== undefined && !main.note ? <Chip raised compact icon="text.alignleft" label={t("transaction.split.addNote")} onPress={() => openNote(null, main.note)} /> : null}
                  </View>
                ) : null}
              </View>
              {friends.length ? (
                <View style={[styles.right, large && styles.rightLarge]}>
                  <Tap onPress={openMine} hitSlop={8} accessibilityRole="button"
                    accessibilityLabel={t("people.split.yourPartA11y", { amount: formatMinor(shares?.me ?? 0, currency), currency })}>
                    {money(shares?.me ?? 0, !shares)}
                  </Tap>
                  {mineFixed !== null ? (
                    <Tap onPress={() => setMineFixed(null)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t("people.split.equalA11y")} style={styles.equal}>
                      <Text style={styles.caption}>{t("people.split.fixed")}</Text>
                      <SymbolView name="equal.circle" size={13} tintColor={C.tint} />
                    </Tap>
                  ) : null}
                </View>
              ) : (
                <View style={[styles.right, large && styles.rightLarge]}>
                  {money(rest, false, rest <= 0)}
                  {rows.length ? <Text style={styles.caption}>{t("transaction.split.rest")}</Text> : null}
                </View>
              )}
              <View style={styles.remove} />
            </View>
            {(friends.length || byCategory) && mineLines.length ? <View style={styles.lines}><BillChips items={mineLines} /></View> : null}

            {parts.map((r, i) => {
              const icon = catIcon(r.category_id);
              const own = byCategory ? shown.filter((b) => b.holder === r.key) : [];
              return (
                <Zone key={r.key} holder={r.key} label={partName(r.category_id)}>
                <Pressable onPress={() => (own.length ? openCat(r.key, r.category_id) : openAmount(r))} style={({ pressed }) => [styles.row, large && styles.rowLarge, styles.divider, pressed && { backgroundColor: C.fill }]}
                  accessibilityRole="button" accessibilityLabel={t("transaction.split.partA11y", { n: i + 2, amount: formatMinor(r.amount_minor, currency), currency, category: icon.cat ? catName(icon.cat) : t("transaction.split.noCategory") })}>
                  {icon.view}
                  <View style={[styles.middle, large && styles.middleLarge]}>
                    <Text style={[styles.catText, !icon.cat && styles.missing]}>{icon.cat ? catName(icon.cat) : t("transaction.split.chooseCategory")}</Text>
                    {tagLine(r.tag_ids)}
                    {r.note ? (
                      <Tap onPress={() => openNote(r.key, r.note)} hitSlop={4} accessibilityRole="button" accessibilityLabel={t("transaction.split.noteA11y", { note: r.note })}>
                        <Text style={styles.noteText} numberOfLines={3}>{r.note}</Text>
                      </Tap>
                    ) : <View style={styles.pills}><Chip raised compact icon="text.alignleft" label={t("transaction.split.addNote")} onPress={() => openNote(r.key, r.note)} /></View>}
                  </View>
                  <View style={[styles.right, large && styles.rightLarge]}>{money(r.amount_minor, !r.amount_minor)}</View>
                  <Tap onPress={() => removePart(r.key)} hitSlop={10}
                    accessibilityRole="button" accessibilityLabel={t("transaction.split.removePart", { n: i + 2 })} style={styles.remove}>
                    <SymbolView name="minus.circle.fill" size={20} tintColor={C.tertiary} />
                  </Tap>
                </Pressable>
                {own.length ? <View style={styles.lines}><BillChips items={own} /></View> : null}
                </Zone>
              );
            })}

            {friends.length ? null : (
              <Pressable onPress={add} style={({ pressed }) => [styles.add, styles.divider, pressed && { backgroundColor: C.fill }]} accessibilityRole="button" accessibilityLabel={t("transaction.split.addPart")}>
                <SymbolView name="plus.circle.fill" size={20} tintColor={C.tint} />
                <ButtonText style={styles.addText}>{t("transaction.split.addPart")}</ButtonText>
              </Pressable>
            )}
          </View>
        </Zone>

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
                const remove = () => {
                  const drop = () => setPeople(friends.filter((x) => x.key !== f.key).map((x) => x.person_id));
                  const repaid = f.id ? shareRepayments(db, f.id) : 0;
                  if (!repaid) { drop(); return; }
                  Alert.alert(t("people.split.removePaidTitle", { name }), t("people.split.removePaidBody", { name, amount: money2(repaid) }), [
                    { text: t("common.cancel"), style: "cancel" },
                    { text: t("people.split.removePaidAction", { name }), style: "destructive", onPress: drop },
                  ]);
                };
                const theirLines = lines.filter((b) => b.holder === f.person_id);
                return (
                  <Zone key={f.key} holder={f.person_id} label={name}>
                  <Pressable onPress={() => openFriendAmount(f, amount)} style={({ pressed }) => [styles.row, large && styles.rowLarge, i > 0 && styles.divider, pressed && { backgroundColor: C.fill }]}
                    accessibilityRole="button" accessibilityLabel={t("people.split.friendA11y", { name, amount: formatMinor(amount, currency), currency })}
                    accessibilityActions={[{ name: "items", label: t("people.split.addItems") }, { name: "remove", label: t("people.split.removeFriend", { name }) }]}
                    onAccessibilityAction={(e) => (e.nativeEvent.actionName === "remove" ? remove() : openItems(f))}>
                    {person ? <PersonAvatar person={person} /> : <View style={styles.catIcon} />}
                    <View style={[styles.middle, large && styles.middleLarge]}>
                      <Text style={styles.catText}>{name}</Text>
                      {f.items.length ? <Text style={styles.itemsText}>{byAmount(f.items, (it) => it.amount_minor).map((it) => it.name).join(", ")}</Text> : null}
                      {payer === f.person_id ? <Text style={styles.caption}>{t("people.split.paidAll")}</Text> : null}
                    </View>
                    <View style={[styles.right, large && styles.rightLarge]}>
                      {money(amount, !amount)}
                      {f.fixed !== null ? (
                        <Tap onPress={() => setFriends((list) => list.map((x) => (x.key === f.key ? { ...x, fixed: null } : x)))} hitSlop={8}
                          accessibilityRole="button" accessibilityLabel={t("people.split.equalA11y")} style={styles.equal}>
                          <Text style={styles.caption}>{t("people.split.fixed")}</Text>
                          <SymbolView name="equal.circle" size={13} tintColor={C.tint} />
                        </Tap>
                      ) : null}
                    </View>
                    <Tap onPress={() => openItems(f)} hitSlop={6} accessibilityRole="button" accessibilityLabel={t("people.split.addItems")}
                      style={[styles.remove, styles.items, f.items.length ? styles.itemsOn : null]}>
                      <SymbolView name={f.items.length ? "basket.fill" : "basket"} size={19} tintColor={f.items.length ? C.onTint : C.tint} />
                    </Tap>
                  </Pressable>
                  {theirLines.length ? <View style={styles.lines}><BillChips items={theirLines} /></View> : null}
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
        {shown.length ? (
          <Zone holder={ALL} label={byCategory ? t("transaction.split.lines") : t("people.bill.shared")}>
            <View style={styles.header}><Text style={styles.headerText} accessibilityRole="header">{byCategory ? t("transaction.split.lines") : t("people.bill.shared")}</Text><View style={styles.headerTools}><OrderToggle value={order} onChange={setOrder} /><SelectAll keys={shown.map((b) => b.key)} /></View></View>
            <View style={[styles.card, styles.zoneCard]}>
              {sharedLines.length ? <BillChips items={sharedLines} /> : <Text style={styles.caption}>{byCategory ? t("transaction.split.linesEmpty") : t("people.bill.sharedEmpty")}</Text>}
              <BillHint style={styles.caption} text={byCategory ? t("transaction.split.linesHint") : undefined} />
            </View>
          </Zone>
        ) : null}

        <SelectSpace />
      </Scroller>
      <View style={{ paddingBottom: Math.max(insets.bottom, S.md), paddingTop: S.sm, backgroundColor: C.bgGrouped }}>
        <ConfirmBar
          amount={unsplit ? t("transaction.split.entries", { count: 1 }) : amounts ? t("transaction.split.entries", { count: amounts.length }) : t("transaction.split.notYet")}
          label={unsplit ? t("transaction.split.join") : ready ? t("transaction.split.save") : needsCategory ? t("transaction.split.chooseCategory") : hint}
          disabled={!ready && !needsCategory} onPress={ready ? done : chooseMissing} />
      </View>
    </BillDrag>
    </GestureHandlerRootView>
  );
}

function Scroller({ focused, children }: { focused: boolean; children: ReactNode }) {
  const sliding = useBillSliding();
  const scroll = useBillScroll();
  return (
    <GestureScrollView ref={scroll as never} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" scrollEnabled={!sliding} pointerEvents={focused ? "auto" : "none"}>
      {children}
    </GestureScrollView>
  );
}

function Zone({ holder, label, children }: { holder: Holder; label: string; children: ReactNode }) {
  const { attach, active } = useDropZone(holder, label);
  return <View ref={attach} collapsable={false} style={active ? styles.zoneOn : null}>{children}</View>;
}

const styles = themed(() => StyleSheet.create({
  dockIcon: { width: 40, height: 40, borderRadius: R.pill, alignItems: "center", justifyContent: "center", backgroundColor: C.tint },
  lines: { paddingLeft: 30 + S.md, paddingBottom: S.xs },
  zoneOn: { borderRadius: R.card, backgroundColor: C.fill },
  zoneCard: { paddingVertical: S.md, gap: S.sm },
  shareLink: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: S.sm, minHeight: 44, marginTop: S.sm },
  content: { padding: S.md, gap: S.md },
  intro: { ...Type.footnote, color: C.secondary, paddingHorizontal: S.xs },
  card: { backgroundColor: C.card, borderRadius: R.card, paddingHorizontal: S.md },
  row: { flexDirection: "row", alignItems: "center", gap: S.md, minHeight: 64, paddingVertical: S.sm },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  catIcon: { width: 32, height: 32, borderRadius: R.sm, alignItems: "center", justifyContent: "center" },
  middle: { flex: 1, gap: 4 },
  catText: { ...Type.body, color: C.label },
  missing: { color: C.tertiary },
  tags: { flexDirection: "row", alignItems: "center", gap: 4, flexWrap: "wrap" },
  noteText: { ...Type.footnote, color: C.secondary },
  tagHint: { ...Type.callout, color: C.tint },
  pills: { flexDirection: "row", flexWrap: "wrap", gap: S.sm, paddingTop: S.xs, paddingBottom: S.xs },
  right: { alignItems: "flex-end", flexShrink: 0 },
  rowLarge: { flexWrap: "wrap" },
  middleLarge: { flexBasis: "75%" },
  rightLarge: { flexGrow: 1, alignItems: "flex-start", marginLeft: 32 + S.md },
  amount: { ...Type.headline, color: C.label, fontVariant: ["tabular-nums"], textAlign: "right" },
  cur: { ...Type.footnote, color: C.secondary },
  caption: { ...Type.footnote, color: C.secondary },
  remove: { width: 36, alignItems: "center", justifyContent: "center" },
  items: { height: 36, borderRadius: R.pill, backgroundColor: C.fill },
  itemsOn: { backgroundColor: C.tint },
  add: { flexDirection: "row", alignItems: "center", gap: S.md, minHeight: 50, paddingLeft: 5 },
  addText: { ...Type.headline, color: C.tint },
  receipt: { flexGrow: 0, backgroundColor: C.card },
  receiptToggle: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 36 },
  receiptToggleText: { ...Type.callout, color: C.tint },
  itemsText: { ...Type.footnote, color: C.secondary },
  equal: { flexDirection: "row", alignItems: "center", gap: 3 },
  suggest: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: S.sm, minHeight: 44, paddingHorizontal: S.md, borderRadius: R.pill, backgroundColor: C.card, alignSelf: "center" },
  suggestText: { ...Type.headline, color: C.tint, flexShrink: 1 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", paddingHorizontal: S.xs, paddingBottom: 6 },
  headerText: { ...Type.section, color: C.secondary },
  friendsButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: S.sm, minHeight: 50, borderRadius: R.md, backgroundColor: C.card },
  headerLink: { ...Type.body, color: C.tint },
  headerTools: { flexDirection: "row", alignItems: "center", gap: S.lg },
  total: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", paddingHorizontal: S.xs },
  tip: { flexDirection: "row", alignItems: "center", gap: 5, alignSelf: "flex-end", marginRight: S.xs, minHeight: 30 },
  tipText: { ...Type.footnote, color: C.secondary, textAlign: "right", marginRight: S.xs },
  totalRight: { flexDirection: "row", alignItems: "center", gap: 6 },
  totalAmount: { fontFamily: Fonts.rounded, fontSize: 26, fontWeight: "700", color: C.label, fontVariant: ["tabular-nums"] },
}));
