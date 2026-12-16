import { offerUndo } from "@/lib/undo";
import { CaretDrag, justDragged } from "@/components/CaretDrag";
import { TypedAmount } from "@/components/TypedAmount";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Keyboard, StyleSheet, Text, TextInput, View } from "react-native";
import { Alert } from "@/kit/Dialog";
import { useDirty } from "@/lib/discard";
import Animated, { FadeIn } from "react-native-reanimated";
import { Image } from "expo-image";
import * as Haptics from "expo-haptics";
import { newlyOver, overBudgetIds } from "@/lib/budgetAlert";
import { router, useFocusEffect, useLocalSearchParams, useNavigation } from "expo-router";
import { usePreventRemove } from "expo-router/build/react-navigation/core/usePreventRemove";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { entryRoot, friendShares, removeShare, undoRemoveShare, shareItems, shareRepayments, receiptItemsJson, rowIsIncome, rateBetween, accountBalanceMinor, applyReturn, itemsToStore, categoryForShop, checkReturn, kopiykaError, claimRecurring, clearReturns, createTransaction, settleIfPaid, getRow, learnFromRow, listRows, paidAmountMinor, payeeOptions, photoInUse, rateOrFallback, remove, save, shareEntered, splitAmounts, suggestCategoryAt, toMinor, uncarriedTagIds, fromMinor, formatMinor, numberFormat, iconFor, jsonIds, trimNumber, withTripTag, receiptChanges, receiptFill, receiptSave, draftToStore, purchaseLinks, splitGroup, wholeEntry, recordOwe, listPeople, newId, SELF, type EntryNow, type ShareItem, type SplitPart, type Transaction } from "@kopiyka/core";
import { db } from "@/db";
import { mutate, useQuery } from "@/store";
import { newPickKey, usePickResult } from "@/store/pick";
import { shopParams } from "@/lib/shopPick";
import { Keypad, CalcLine, ConfirmBar, applyKeySigned, evalSigned, negateExpr } from "@/components/Keypad";
import { ButtonText, Chip, ChipGrid, SheetFrame, TagPill, accountIcon, Tap, Segmented } from "@/components/ui";
import { copyToClipboard } from "@/lib/device";
import { C, R, S, Type, themed, Fonts } from "@/constants/theme";
import { useSheetFit } from "@/lib/sheetFit";
import { dayChipLabel, dayWithNow, localIso, timeLabel, todayLocal, withTime } from "@/lib/dates";
import { DISMISS_MS, dismissTo, openOnce } from "@/lib/nav";
import { announceCreated } from "@/lib/justCreated";
import { readPhoto, usePhotoReading } from "@/lib/photoText";
import { noteWithReceipt, receiptNote } from "@/lib/receiptFill";
import type { PhotoSplit } from "@/app/photo/view";
import { errorText } from "@/lib/errors";
import { addressCoords, ensureLocationPermission, placeName, quickLocation, type Coords } from "@/lib/location";
import { getCurrentAccount, getLocationEnabled, getShowBalance, setLocationEnabled, waitDefaultDays } from "@/lib/settings";
import { takePhoto } from "@/lib/camera";
import { closePhotoViewer } from "@/lib/photoShown";
import { markSheetPainted } from "@/lib/boot";
import { dismissSettledPaymentNotices } from "@/lib/notifications";
import { deletePhoto, keepPhoto, photoUri } from "@/lib/photos";
import { sheetsToClose } from "@/lib/closeAfterDelete";
import type { ReceiptParse } from "@/lib/bridge";
import type { SplitResult } from "./split";
import { t } from "@/i18n";
import { usePrivate } from "@/lib/privacy";
import { catName, acctName } from "@/lib/names";

type Kind = "expense" | "income" | "transfer";
const KIND_ICON: Record<Kind, SFSymbol> = { expense: "arrow.up.right", income: "arrow.down.left", transfer: "arrow.left.arrow.right" };
type Params = { id: string; account?: string; category?: string; amount?: string; kind?: Kind; note?: string; tags?: string;
  date?: string; payee?: string; place?: string; lat?: string; lon?: string; pending?: string;
  shot?: string;
  scan?: string;
  friends?: string };

export default function TransactionSheet() {
  const p = useLocalSearchParams<Params>();
  const navigation = useNavigation();
  const isNew = p.id === "new";
  const group = useMemo(() => (isNew ? [] : splitGroup(db, entryRoot(db, p.id))), [isNew, p.id]);
  const shares = useMemo(() => (group[0] ? friendShares(db, group[0].id) : []), [group]);
  const existing = useMemo(() => (isNew ? null : wholeEntry([...group, ...shares])), [isNew, group, shares]);

  const accounts = useQuery((d) => listRows(d, "accounts", "deleted=0 AND archived=0", [], "sort, name"));
  const [accountId, setAccountId] = useState(existing?.account_id || p.account || getCurrentAccount() || accounts[0]?.id || "");
  const [defaultMode, setDefaultMode] = useState<"expense" | "income">(existing ? (rowIsIncome(existing) ? "income" : "expense") : p.kind === "income" ? "income" : "expense");
  const [expr, setExpr] = useState(() => {
    if (existing) return existing.amount_minor === 0 ? "" : trimNumber(fromMinor(existing.amount_minor, getRow(db, "accounts", existing.account_id)?.currency ?? "EUR"));
    if (!p.amount) return "";
    return defaultMode === "expense" ? `−${p.amount}` : p.amount;
  });
  const [categoryId, setCategoryId] = useState<string | null>(existing?.category_id ?? p.category ?? null);
  const [debtId, setDebtId] = useState<string | null>(existing?.debt_id ?? null);
  const debt = useQuery((d) => (debtId ? getRow(d, "debts", debtId) ?? null : null), [debtId]);
  const [suggested, setSuggested] = useState(false);
  const [tagIds, setTagIds] = useState<string[]>(() => existing ? jsonIds(existing.tag_ids) : withTripTag(db, p.tags ? p.tags.split(",").filter(Boolean) : []));
  const [date, setDate] = useState(existing?.date ?? p.date ?? localIso());
  const [note, setNote] = useState(existing?.notes ?? p.note ?? "");
  const bankNote = existing?.bank_note?.trim() || null;
  const [noteOpen, setNoteOpen] = useState(false);
  const noteOpened = useRef(false);
  const openNote = () => setNoteOpen(true);
  const noteFocused = () => {
    if (noteOpened.current) return;
    noteOpened.current = true;
    requestAnimationFrame(() => noteRef.current?.setSelection(0, 0));
  };
  const [payee, setPayee] = useState<string | null>(existing?.payee ?? p.payee ?? null);
  const [pending, setPending] = useState(existing ? false : p.pending === "1");
  const [toSplit, setToSplit] = useState(existing?.to_split === 1);
  const [origMinor, setOrigMinor] = useState<number | null>(existing?.entered_amount_minor ? Math.abs(existing.entered_amount_minor) : null);
  const origCurrency = existing?.entered_currency ?? null;
  const [splitDraftJson, setSplitDraftJson] = useState<string | null>(existing?.split_draft ?? null);
  const [coords, setCoords] = useState<Coords | null>(
    existing && existing.lat != null && existing.lon != null ? { lat: existing.lat, lon: existing.lon }
      : !existing && p.lat && p.lon ? { lat: Number(p.lat), lon: Number(p.lon) } : null);
  const [place, setPlace] = useState<string | null>(existing?.place ?? p.place ?? null);
  const [photo, setPhoto] = useState<string | null>(existing?.photo ?? null);
  const [shot, setShot] = useState<string | null>(isNew && p.shot ? p.shot : null);
  const [parts, setParts] = useState<SplitPart[]>(() => [...group.slice(1).map((r): SplitPart => ({
    id: r.id, amount_minor: Math.abs(r.amount_minor), category_id: r.category_id, tag_ids: jsonIds(r.tag_ids),
    note: r.notes?.trim() && r.notes.trim() !== group[0]!.notes?.trim() ? r.notes.trim() : null,
  })), ...shares.map((r): SplitPart => ({ id: r.id, amount_minor: Math.abs(r.amount_minor), category_id: null, tag_ids: [], person_id: r.person_id, items: shareItems(r.items) }))]);
  const savedId = useRef<string | null>(null);
  const noteRef = useRef<TextInput>(null);
  const [done, setDoneState] = useState(false);
  const doneRef = useRef(false);
  const setDone = useCallback((v: boolean) => { doneRef.current = v; setDoneState(v); }, []);
  const [stacked, setStacked] = useState(false);

  const account = accounts.find((a) => a.id === accountId) ?? accounts[0];
  const currency = account?.currency ?? "EUR";
  const balance = useQuery((d) => (account ? accountBalanceMinor(d, account.id) : 0), [account?.id]);
  const category = useQuery((d) => {
    if (!categoryId) return null;
    const c = getRow(d, "categories", categoryId);
    const parent = c?.parent_id ? getRow(d, "categories", c.parent_id) : null;
    return c ? { ...c, parentName: parent ? catName(parent) : null } : null;
  }, [categoryId]);
  const tags = useQuery((d) => listRows(d, "tags", "deleted=0").filter((tag) => tagIds.includes(tag.id)), [tagIds.join(",")]);

  const catNames = useQuery((d) => new Map(listRows(d, "categories", "deleted=0").map((c) => [c.id, catName(c)])), []);
  const personNames = useQuery((d) => new Map(listPeople(d, { archived: true }).map((x) => [x.id, x.name])), []);
  const tagNames = useQuery((d) => new Map(listRows(d, "tags", "deleted=0").map((x) => [x.id, x.name])), []);
  const asking = isNew || !!existing?.pending;
  const paid = existing?.pending ? { amount_minor: existing.amount_minor, account_id: existing.account_id } : null;
  const filed = useQuery((d) => (asking ? payeeOptions(d, payee, note.trim() || bankNote, 6, existing?.id, paid) : []), [asking, payee, note.trim(), bankNote, existing?.id, paid?.amount_minor, paid?.account_id]);
  const options = useMemo(() => {
    const seen = new Set<string>();
    return filed.flatMap((o) => {
      if (o.category_id && !catNames.has(o.category_id)) return [];
      const tag_ids = o.tag_ids.filter((x) => tagNames.has(x));
      const key = `${o.category_id ?? ""}|${tag_ids.join(",")}`;
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ ...o, tag_ids, key }];
    });
  }, [filed, catNames, tagNames]);
  const tripTags = useQuery((d) => uncarriedTagIds(d), []);
  const optionsRef = useRef(options);
  useEffect(() => { optionsRef.current = asking ? options : []; }, [asking, options]);

  const raw = evalSigned(expr);
  const value = raw !== null ? Math.abs(raw) : null;
  const splitMinors = useMemo(() => (value !== null && parts.length ? splitAmounts(toMinor(value, currency), parts.map((x) => x.amount_minor)) : null), [value, currency, parts]);
  const valid = value !== null && value > 0 && !!account && (!parts.length || !!splitMinors);
  const sign = raw === null ? null : raw > 0 ? 1 : raw < 0 ? -1 : 0;
  const kind: "expense" | "income" = sign === 1 ? "income" : sign === -1 ? "expense" : defaultMode;
  const signChar = kind === "expense" ? "−" : "+";
  const signed = value !== null ? toMinor(value, currency) * (kind === "expense" ? -1 : 1) : 0;
  const after = balance + signed - (existing && existing.account_id === account?.id ? existing.amount_minor : 0);

  const keys = useMemo(() => ({ orig: newPickKey("orig"), cat: newPickKey("cat"), acc: newPickKey("acc"), tags: newPickKey("tags"), date: newPickKey("date"), time: newPickKey("time"), loc: newPickKey("loc"), shot: newPickKey("shot"), photo: newPickKey("photo"), photoSplit: newPickKey("photoSplit"), ret: newPickKey("ret"), split: newPickKey("split"), pair: newPickKey("pair") }), []);
  usePickResult<number>(keys.orig, useCallback((minor: number) => setOrigMinor(Math.abs(minor) || null), []));
  const openOriginal = () => origCurrency && router.push({ pathname: "/pick/amount", params: { key: keys.orig, title: t("transaction.entry.originalTitle", { currency: origCurrency }), currency: origCurrency, ...(origMinor ? { value: String(fromMinor(origMinor, origCurrency)) } : {}) } });
  usePickResult<string>(keys.shot, useCallback((uri: string) => { setShot(uri); }, []));
  usePickResult<boolean>(keys.photo, useCallback(() => { setShot(null); setPhoto(null); }, []));
  const photoSrc = shot ?? (photo ? photoUri(photo) : null);
  useEffect(() => { readPhoto(photoSrc); }, [photoSrc]);
  const showPhoto = (uri: string) => router.push({ pathname: "/photo/view", params: {
    uri, key: keys.photo, replace: keys.shot, date: date.slice(0, 10), ...(accountId ? { account: accountId } : {}),
    ...(kind === "expense" && !debtId && !sharedReceipt ? { split: keys.photoSplit, total: value !== null && value > 0 ? String(toMinor(value, currency)) : "", currency, category: categoryId ?? "" } : {}),
  } });
  const openPhoto = () => {
    if (photoSrc) { showPhoto(photoSrc); return; }
    void takePhoto().then((uri) => {
      if (!uri) return;
      setShot(uri);
      setTimeout(() => showPhoto(uri), DISMISS_MS);
    });
  };
  useEffect(() => {
    if (!isNew || !p.shot) return;
    const shot = p.shot;
    const id = setTimeout(() => openOnce(`photo:${shot}`, openPhoto), 250);
    return () => clearTimeout(id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!isNew || p.shot || p.scan !== "1") return;
    const id = setTimeout(() => openOnce("scan", openPhoto), 350);
    return () => clearTimeout(id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const reading = usePhotoReading(photoSrc);
  const [gpsPlace, setGpsPlace] = useState<string | null>(null);
  const receipt = reading.parse && reading.parse.total > 0 ? reading.parse : null;
  const busyReading = reading.status === "reading" || reading.status === "text";
  const placeFromPhone = !!place && place === gpsPlace;
  const [filledFrom, setFilledFrom] = useState<string | null>(null);
  const filled = !!photoSrc && filledFrom === photoSrc;
  const [sharedReceipt] = useState(() => !!existing?.photo && photoInUse(db, existing.photo, existing.id));
  const entryNow: EntryNow = { amount_minor: value !== null ? toMinor(value, currency) : null, expense: kind === "expense", currency, category_id: categoryId, suggested, debt_id: debtId, payee, place, placeFromPhone, note, day: date.slice(0, 10) };
  const changes = receipt && !sharedReceipt ? receiptChanges(entryNow, receipt, receiptNote(receipt, currency)) : [];
  const [unconverted, setUnconverted] = useState<string | null>(null);
  const [foreign, setForeign] = useState<{ minor: number; currency: string } | null>(null);
  const noRateAlert = (cur: string) => Alert.alert(t("transaction.entry.receiptCurrency.title", { currency: cur }), t("transaction.entry.receiptCurrency.body"));
  const fillFromReceipt = async (r: ReceiptParse, quiet = false, to = currency): Promise<boolean> => {
    setFilledFrom(photoSrc);
    const cross = !!r.currency && r.currency !== to;
    const rate = cross ? await rateOrFallback(db, r.currency!, to).then((x) => x?.rate ?? null).catch(() => null) : null;
    const f = receiptFill({ ...entryNow, currency: to }, r, rate, receiptNote(r, to));
    setExpr(f.unconverted ? "" : `−${f.amount}`);
    setForeign(cross && rate ? { minor: toMinor(r.total, r.currency!), currency: r.currency! } : null);
    setDefaultMode("expense");
    setUnconverted(f.unconverted);
    if (f.category_id) { setCategoryId(f.category_id); setSuggested(false); }
    if (f.payee) setPayee(f.payee);
    if (f.place) {
      setPlace(f.place);
      setGpsPlace(null);
      if (r.address && getLocationEnabled()) void addressCoords(r.address).then((c) => setCoords(c));
    }
    if (f.note) setNote(f.note);
    if (f.day) setDate(dayWithNow(f.day));
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    if (f.unconverted && !quiet) noRateAlert(f.unconverted);
    return !f.unconverted;
  };
  const autoFilled = useRef<string | null>(null);
  useEffect(() => {
    if (!receipt || !isNew || expr || !photoSrc || autoFilled.current === photoSrc) return;
    autoFilled.current = photoSrc;
    void fillFromReceipt(receipt, true);
  }, [receipt]); // eslint-disable-line react-hooks/exhaustive-deps
  usePickResult<string | null>(keys.cat, useCallback((v: string | null) => {
    if (v?.startsWith("debt:")) { setDebtId(v.slice(5)); setCategoryId(null); } else { setCategoryId(v); setDebtId(null); }
    setSuggested(false);
    const way = v ? optionsRef.current.find((o) => o.category_id === v) : undefined;
    if (way) setTagIds((ids) => [...way.tag_ids, ...ids.filter((x) => tripTags.has(x) && !way.tag_ids.includes(x))]);
  }, [tripTags]));
  usePickResult<string>(keys.acc, (v: string) => {
    const next = accounts.find((a) => a.id === v), prev = account;
    setAccountId(v);
    if (next && prev && next.currency !== prev.currency) setForeign(null);
    if (!next || !prev || next.currency === prev.currency || value === null) return;
    Alert.alert(t("transaction.entry.convert.title", { currency: next.currency }),
      t("transaction.entry.convert.body", { amount: formatMinor(toMinor(value, prev.currency), prev.currency), from: prev.currency, account: next.name, to: next.currency }), [
        { text: t("transaction.entry.convert.keep"), style: "cancel" },
        { text: t("transaction.entry.convert.action", { currency: next.currency }), onPress: () => { void rateOrFallback(db, prev.currency, next.currency).then((r) => { if (!r) { Alert.alert(t("transaction.entry.noRate")); return; } const converted = Math.round(value * r.rate * 100) / 100; setExpr(kind === "expense" ? `−${converted}` : String(converted)); }).catch(() => Alert.alert(t("transaction.entry.noRate"))); } },
      ]);
  });
  usePickResult<string[]>(keys.tags, useCallback((v: string[]) => setTagIds(v), []));
  const transferParams = useRef<Record<string, string>>({});
  const transferPair = useRef<{ from: string; to: string } | null>(null);
  usePickResult<{ from: string; to: string }>(keys.pair, useCallback((pair: { from: string; to: string }) => { transferPair.current = pair; }, []));
  const openSplit = (with_?: { category_id: string | null; parts: SplitPart[]; note?: string; tag_ids?: string[] }, friendsFrom?: PhotoSplit) => {
    if (value === null || value <= 0) { Alert.alert(t("transaction.entry.splitNeedsTotal.title"), t("transaction.entry.splitNeedsTotal.body")); return; }
    router.push({ pathname: "/transaction/split", params: {
      key: keys.split, currency, kind, total: String(toMinor(value, currency)), ...(group.length > 1 ? { joined: "1" } : {}), ...(isNew && kind === "expense" ? { payer: "1" } : {}),
      main: JSON.stringify({ category_id: with_ ? with_.category_id : categoryId, tag_ids: with_?.tag_ids ?? tagIds, note: with_?.note ?? note }), parts: JSON.stringify(with_ ? with_.parts : parts),
      ...(photoSrc ? { photo: photoSrc } : {}),
      ...(!with_ && splitDraftJson && (!parts.length || parts.some((x) => x.person_id)) ? { draft: splitDraftJson } : {}),
      ...(existing?.entered_amount_minor ? {} : { tips: "1" }),
      ...(friendsFrom ? { ask: "1", people: (friendsFrom.people ?? []).join(","), ...(friendsFrom.bill?.length ? { bill: JSON.stringify(friendsFrom.bill), receiptTotal: String(friendsFrom.receiptTotal ?? 0) } : {}) } : {}),
    } });
  };
  useEffect(() => {
    if (!p.friends) return;
    let from: PhotoSplit | null = null;
    try { from = JSON.parse(p.friends) as PhotoSplit; } catch { from = null; }
    if (!from) return;
    const id = setTimeout(() => openOnce(`friends:${p.id}`, () => openSplit(undefined, from)), 350);
    return () => clearTimeout(id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [saveSoon, setSaveSoon] = useState<PhotoSplit | null>(null);
  const continueFromPhoto = async (r: PhotoSplit) => {
    if (r.with === "later") setToSplit(true);
    const payWith = r.account_id && r.account_id !== accountId ? accounts.find((a) => a.id === r.account_id) : undefined;
    if (payWith) setAccountId(payWith.id);
    const to = payWith?.currency ?? currency;
    const fill = !!receipt && ((!filled && changes.length > 0) || to !== currency);
    const sure = fill && receipt ? await fillFromReceipt(receipt, true, to) : !unconverted;
    const now = fill && receipt ? receiptFill(entryNow, receipt, null, "").category_id ?? categoryId : categoryId;
    const mainCat = r.category_id ?? now;
    if (mainCat !== categoryId) { setCategoryId(mainCat); setDebtId(null); setSuggested(false); }
    setTagIds([...new Set([...tagIds, ...(r.tag_ids ?? [])])]);
    if (r.date && r.date !== date.slice(0, 10)) setDate(r.date === todayLocal() ? localIso() : dayWithNow(r.date));
    if (r.parts.length) {
      setParts([...parts.filter((x) => x.person_id), ...r.parts.map((x) => ({ amount_minor: x.amount_minor, category_id: x.category_id, tag_ids: [...new Set([...withTripTag(db, []), ...(x.tag_ids ?? [])])], note: x.note ?? null }))]);
      const whole = receipt ? receiptNote(receipt, currency) : "";
      const noteNow = fill && receipt ? noteWithReceipt(note, receipt, currency) : note;
      setNote(whole && noteNow.includes(whole) ? noteNow.replace(whole, r.note ?? "").trim() : noteNow);
    }
    if (sure) { setSaveSoon({ ...r, category_id: mainCat }); return; }
    if (r.with === "friends") {
      setToSplit(true);
      setSplitDraftJson(draftToStore({ friends: (r.people ?? []).map((person_id) => ({ person_id, items: [], fixed: null })), bill: [], payer: null }));
    }
    closePhotoViewer();
    const cur = receipt?.currency ?? unconverted;
    if (cur) setTimeout(() => noRateAlert(cur), DISMISS_MS);
  };
  usePickResult<PhotoSplit>(keys.photoSplit, (r: PhotoSplit) => { void continueFromPhoto(r); });
  usePickResult<string>(keys.date, useCallback((day: string) => setDate((d) => (day === d.slice(0, 10) ? d : day === todayLocal() ? localIso() : dayWithNow(day))), []));
  usePickResult<string>(keys.time, useCallback((hhmm: string) => setDate((d) => withTime(d, hhmm)), []));
  usePickResult<(Coords & { place: string | null }) | null>(keys.loc, useCallback((v: (Coords & { place: string | null }) | null) => { setCoords(v ? { lat: v.lat, lon: v.lon } : null); setPlace(v?.place ?? null); }, []));

  const returnMinor = value !== null ? toMinor(value, currency) : 0;
  const askForReturn = () => {
    router.push({ pathname: "/pick/transaction", params: {
      key: keys.ret, title: t("transaction.entry.returnPickTitle"),
      desc: t("transaction.entry.returnPickDesc", { amount: formatMinor(returnMinor, currency), currency }),
      returnMinor: String(returnMinor), currency,
    } });
  };
  usePickResult<string>(keys.ret, (id: string) => {
    const target = getRow(db, "transactions", id);
    if (!target) return;
    const delta = target.amount_minor < 0 ? returnMinor : -returnMinor;
    const check = checkReturn(db, id, delta);
    if (!check.ok) { Alert.alert(t("transaction.entry.returnCannot"), returnReason(check.reason)); return; }
    const name = target.payee || target.notes?.split("\n")[0] || target.bank_note?.split("\n")[0] || t("transaction.entry.returnThatEntry");
    const cur = getRow(db, "accounts", target.account_id)?.currency ?? currency;
    Alert.alert(t("transaction.entry.returnConfirmTitle", { amount: formatMinor(returnMinor, currency), currency }),
      `${name}: ${formatMinor(target.amount_minor, cur)} → ${formatMinor(check.amount_minor, cur)} ${cur}`, [
        { text: t("common.cancel"), style: "cancel" },
        { text: t("transaction.entry.returnBook"), onPress: () => {
          try { mutate((d) => applyReturn(d, id, delta)); } catch (e) {
            const err = kopiykaError(e);
            Alert.alert(t("transaction.entry.returnFailed"), err?.code === "return_not_possible" ? returnReason(err.detail as ReturnReason) : errorText(e));
            return;
          }
          setDone(true);
          router.back();
        } },
      ]);
  });
  const refunded = existing?.refunded_minor ?? 0;
  const links = useQuery((d) => (existing ? purchaseLinks(d, existing.id) : []), [existing?.id]);
  const friendCount = new Set(links.filter((l) => l.kind === "share" || l.kind === "lent").map((l) => l.row.person_id)).size;
  const undoReturns = () => existing && Alert.alert(t("transaction.entry.forgetReturns.title"),
    t("transaction.entry.forgetReturns.body", { amount: formatMinor(paidAmountMinor(existing), currency), currency }), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("transaction.entry.forgetReturns.action"), style: "destructive", onPress: () => { mutate((d) => clearReturns(d, existing.id)); setDone(true); router.back(); } },
    ]);

  const [copied, setCopied] = useState(false);
  const copyAmount = () => {
    if (justDragged()) return;
    if (value === null) return;
    const text = formatMinor(toMinor(value, currency), currency, { grouping: "", decimal: "." });
    if (!copyToClipboard(text)) return;
    void Haptics.selectionAsync();
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };
  useEffect(() => {
    const id = requestAnimationFrame(markSheetPainted);
    return () => cancelAnimationFrame(id);
  }, []);
  useFocusEffect(useCallback(() => {
    const pair = transferPair.current;
    transferPair.current = null;
    setStacked(!!pair);
    if (pair) router.push({ pathname: "/transfer/[id]", params: { id: "new", ...transferParams.current, from: pair.from, to: pair.to, stacked: "1" } });
  }, []));
  useFocusEffect(useCallback(() => { if (!noteOpen) Keyboard.dismiss(); }, [noteOpen]));
  useEffect(() => { if (!isNew) void dismissSettledPaymentNotices(p.id); }, [isNew, p.id]);
  const [whole, setWhole] = useState(false);

  const chosenCategory = useRef(categoryId);
  useEffect(() => { chosenCategory.current = categoryId; }, [categoryId]);
  useEffect(() => {
    if (!isNew) return;
    let alive = true;
    let offered: string | null = null;
    const offer = (id: string) => {
      if (!alive || (chosenCategory.current && chosenCategory.current !== offered)) return;
      offered = id;
      chosenCategory.current = id;
      setCategoryId(id);
      setSuggested(true);
    };
    void quickLocation().then(async (c) => {
      if (!c || !alive) return;
      setCoords((cur) => cur ?? c);
      const near = suggestCategoryAt(db, { lat: c.lat, lon: c.lon });
      if (near) offer(near.category_id);
      const name = near?.place ?? (await placeName(c));
      if (!alive || !name) return;
      setPlace((cur) => cur ?? name);
      setGpsPlace((g) => g ?? name);
      const here = suggestCategoryAt(db, { lat: c.lat, lon: c.lon, place: name });
      if (here?.by === "place") { offer(here.category_id); return; }
      const shop = categoryForShop(db, name);
      if (shop) offer(shop);
    });
    return () => { alive = false; };
  }, [isNew]);

  const persist = (split?: { categoryId: string | null; tagIds: string[]; parts: SplitPart[]; note?: string; toSplit?: boolean; total?: number; draft?: string | null; paidBy?: string; mine?: number; mineItems?: ShareItem[]; owes?: SplitResult["owes"] }) => {
    const cat = split ? split.categoryId : categoryId;
    const tagList = split ? split.tagIds : tagIds;
    const partList = split ? split.parts : parts;
    const bill = split?.total ?? (value !== null ? toMinor(value, currency) : null);
    const whole = split?.paidBy && split.mine ? split.mine : bill;
    const minors = split ? (whole !== null && partList.length ? splitAmounts(whole, partList.map((x) => x.amount_minor)) : null) : splitMinors;
    if (whole === null || whole <= 0 || !account || (partList.length && !minors)) return false;
    const minor = whole * (kind === "expense" ? -1 : 1);
    const kept = foreign && foreign.currency !== currency && foreign.minor > 0 && !existing?.entered_amount_minor && !split?.paidBy ? {
      entered_amount_minor: foreign.minor * (kind === "expense" ? -1 : 1), entered_currency: foreign.currency,
      exchange_rate: Math.round((fromMinor(whole, currency) / fromMinor(foreign.minor, foreign.currency)) * 1e6) / 1e6,
    } : null;
    const own = !kept && origMinor && origCurrency ? (origCurrency !== currency ? {
      entered_amount_minor: origMinor * (kind === "expense" ? -1 : 1), entered_currency: origCurrency,
      exchange_rate: Math.round((fromMinor(whole, currency) / fromMinor(origMinor, origCurrency)) * 1e6) / 1e6,
    } : { entered_amount_minor: null, entered_currency: null, exchange_rate: null }) : null;
    if (split?.paidBy && split.mine) {
      const paidBy = split.paidBy, mine = split.mine;
      mutate((d) => {
        const names = new Map(listPeople(d, { archived: true }).map((x) => [x.id, x.name]));
        const day = date.slice(0, 10);
        const what = [payee, (split.note ?? note).trim()].filter(Boolean).join(" · ") || null;
        const bill_id = newId();
        recordOwe(d, { debtor: SELF, creditor: paidBy, amount_minor: mine, currency, day, note: what, items: split.mineItems, category_id: cat, names, bill_id });
        for (const o of split.owes ?? []) recordOwe(d, { debtor: o.person_id, creditor: paidBy, amount_minor: o.amount_minor, currency, day, note: what, items: o.items, names, bill_id });
      });
      setDone(true);
      return true;
    }
    let photoName = photo;
    if (shot) { try { photoName = keepPhoto(shot); if (existing?.photo) releasePhoto(existing.photo, existing.id); } catch { photoName = photo; } }
    else if (existing?.photo && !photo) releasePhoto(existing.photo, existing.id);
    const keptParts = new Set(partList.flatMap((x) => (x.id ? [x.id] : [])));
    const dropped = group.slice(1).filter((r) => !keptParts.has(r.id) || !minors);
    const droppedShares = shares.filter((r) => !keptParts.has(r.id) || !minors);
    mutate((d) => {
      for (const r of dropped) remove(d, "transactions", r.id);
      for (const r of droppedShares) removeShare(d, r.id);
      const marked = split?.toSplit ?? toSplit;
      const draft = marked ? (split?.draft !== undefined ? split.draft : splitDraftJson) : null;
      const plan = partList.some((x) => x.person_id) ? (split?.draft !== undefined ? split.draft : splitDraftJson) : null;
      const base = { account_id: account.id, date, amount_minor: minor, category_id: cat, debt_id: debtId, payee, notes: (split?.note ?? note).trim() || null, tag_ids: JSON.stringify(tagList), pending: pending ? 1 : 0, lat: coords?.lat ?? null, lon: coords?.lon ?? null, place, photo: photoName, to_split: marked ? 1 as const : 0 as const, split_draft: draft, ...(receipt && !existing?.person_id ? { items: receiptItemsJson(receipt, currency, minor) } : {}), ...(kept ?? own ?? {}) } as const;
      if (!partList.length || !minors) {
        if (existing) {
          const saved = save(d, "transactions", { ...existing, ...base, split_of: null } as Transaction);
          savedId.current = saved.id;
          if (existing.pending && !saved.pending) learnFromRow(d, saved);
          if (debtId) settleIfPaid(d, debtId, todayLocal());
          return;
        }
        const made = createTransaction(d, base);
        savedId.current = made.id;
        claimRecurring(d, made, { today: todayLocal(), waitDefault: waitDefaultDays() });
        if (debtId) settleIfPaid(d, debtId, todayLocal());
        return;
      }
      const sign = kind === "expense" ? -1 : 1;
      const original = own?.entered_amount_minor ? own : existing?.entered_amount_minor ? existing : kept;
      const entered = original?.entered_amount_minor ? shareEntered(original.entered_amount_minor, minors) : null;
      const shared = { account_id: base.account_id, date, payee, notes: base.notes, bank_note: existing?.bank_note ?? null, pending: base.pending, lat: base.lat, lon: base.lon, place, photo: photoName, source: existing?.source ?? null } as const;
      let mainId = existing?.id ?? "";
      minors.forEach((magnitude, i) => {
        const money = { amount_minor: magnitude * sign, ...(entered ? { entered_amount_minor: entered[i]!, entered_currency: original!.entered_currency, exchange_rate: original!.exchange_rate } : {}) };
        if (i === 0) {
          const first = { ...shared, ...money, category_id: cat, debt_id: debtId, tag_ids: JSON.stringify(tagList), to_split: 0 as const, split_draft: plan, split_of: null, ...(split?.mineItems && !split.paidBy ? { items: itemsToStore(split.mineItems) } : {}) };
          if (existing) save(d, "transactions", { ...existing, ...first } as Transaction);
          else mainId = createTransaction(d, first).id;
          savedId.current = mainId;
          return;
        }
        const part = partList[i - 1]!;
        if (part.person_id) {
          const share = { ...shared, ...money, pending: 0 as const, category_id: null, tag_ids: "[]", person_id: part.person_id, share_of: mainId, items: itemsToStore(part.items) };
          const was = part.id ? getRow(d, "transactions", part.id) : undefined;
          if (was && !was.deleted && was.person_id) save(d, "transactions", { ...was, ...share } as Transaction);
          else createTransaction(d, share);
          return;
        }
        const own = { ...shared, ...money, category_id: part.category_id, tag_ids: JSON.stringify(part.tag_ids), ...(part.note?.trim() ? { notes: part.note.trim() } : {}), ...(part.items?.length ? { items: itemsToStore(part.items) } : {}), split_of: mainId };
        const was = part.id ? getRow(d, "transactions", part.id) : undefined;
        if (was && !was.deleted) save(d, "transactions", { ...was, ...own } as Transaction);
        else createTransaction(d, own);
      });
      if (debtId) settleIfPaid(d, debtId, todayLocal());
    });
    setDone(true);
    return true;
  };
  const [saved, setSaved] = useState(false);
  const commit = () => {
    const before = overBudgetIds();
    if (!persist()) return;
    const over = newlyOver(before, overBudgetIds());
    void Haptics.notificationAsync(over ? Haptics.NotificationFeedbackType.Warning : Haptics.NotificationFeedbackType.Success);
    setSaved(true);
    if (isNew && savedId.current) announceCreated({ id: savedId.current, date });
    const pages = isNew && parts.some((x) => !x.person_id) ? savedId.current : null;
    setTimeout(() => {
      router.back();
      if (pages) setTimeout(() => router.push({ pathname: "/receipt/[id]", params: { id: pages } }), DISMISS_MS);
    }, SAVED_HOLD_MS);
  };
  const splitLater = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setToSplit(true);
    if (persist({ categoryId, tagIds, parts: [], toSplit: true })) router.back();
  };
  const [leave, setLeave] = useState(false);
  usePickResult<SplitResult>(keys.split, (r: SplitResult) => {
    if (r.later) {
      setToSplit(true);
      const kept = draftToStore(r.draft);
      setSplitDraftJson(kept);
      if (persist({ categoryId, tagIds, parts: [], toSplit: true, draft: kept })) setLeave(true);
      else router.back();
      return;
    }
    const base = r.main.note ?? note;
    const nextNote = r.noteLine ? (base.trim() ? `${base.trim()}\n${r.noteLine}` : r.noteLine) : base;
    setCategoryId(r.main.category_id);
    setSuggested(false);
    setTagIds(r.main.tag_ids);
    setParts(r.parts);
    setNote(nextNote);
    if (r.total) { const v = trimNumber(fromMinor(r.total, currency)); setExpr(kind === "expense" ? `−${v}` : String(v)); }
    splitSaved.current = !r.paidBy && r.parts.length > 0;
    const plan = r.parts.some((x) => x.person_id) ? draftToStore(r.draft) : null;
    setSplitDraftJson(plan);
    if (persist({ categoryId: r.main.category_id, tagIds: r.main.tag_ids, parts: r.parts, note: nextNote, toSplit: false, total: r.total, paidBy: r.paidBy, mine: r.mine, mineItems: r.mineItems, owes: r.owes, draft: plan })) setLeave(true);
    else router.back();
  });
  const splitSaved = useRef(false);
  useEffect(() => {
    if (!leave) return;
    dismissTo({ pathname: "/transactions" });
    const id = splitSaved.current ? savedId.current : null;
    if (id) setTimeout(() => router.push({ pathname: "/receipt/[id]", params: { id } }), DISMISS_MS);
  }, [leave]);
  useEffect(() => {
    if (!saveSoon) return;
    const r = saveSoon;
    setSaveSoon(null); // eslint-disable-line react-hooks/set-state-in-effect -- a one-shot trigger
    const filledIn = receiptSave(r, parts, value !== null ? toMinor(value, currency) : 0, categoryId);
    if (filledIn.category_id !== categoryId) setCategoryId(filledIn.category_id);
    setParts(filledIn.parts);
    closePhotoViewer();
    if (r.with === "friends") setTimeout(() => openSplit({ category_id: filledIn.category_id, parts: filledIn.parts, tag_ids: tagIds, note }, r), DISMISS_MS);
  }, [saveSoon]); // eslint-disable-line react-hooks/exhaustive-deps
  const touched = useDirty([expr, suggested ? null : categoryId, tagIds, date, note, accountId, debtId, parts]);
  usePreventRemove(isNew && !done && !stacked && !!expr && touched, ({ data }) => {
    Alert.alert(t("transaction.entry.unsaved.title"), valid ? `${formatMinor(toMinor(value!, currency), currency)} ${currency}${category ? ` · ${catName(category)}` : ""}` : t("transaction.entry.unsaved.incomplete"), [
      { text: t("transaction.entry.unsaved.discard"), style: "destructive", onPress: () => { setDone(true); navigation.dispatch(data.action); } },
      { text: t("transaction.entry.unsaved.keep"), style: "cancel" },
      ...(valid ? [{ text: t("common.add"), onPress: () => { if (persist()) navigation.dispatch(data.action); } }] : []),
    ]);
  });
  const photoChanged = !isNew && (!!shot || (existing?.photo ?? null) !== photo);
  usePreventRemove(photoChanged && !done && !stacked, ({ data }) => {
    if (doneRef.current) { navigation.dispatch(data.action); return; }
    Alert.alert(photo || shot ? t("transaction.entry.unsavedPhoto.added") : t("transaction.entry.unsavedPhoto.removed"), t("transaction.entry.unsavedPhoto.body"), [
      { text: t("transaction.entry.unsaved.discard"), style: "destructive", onPress: () => { setDone(true); navigation.dispatch(data.action); } },
      { text: t("transaction.entry.unsaved.keep"), style: "cancel" },
      ...(valid ? [{ text: t("common.save"), onPress: () => { if (persist()) navigation.dispatch(data.action); } }] : []),
    ]);
  });
  const duplicate = () => existing && Alert.alert(t("transaction.entry.duplicate.title"),
    t("transaction.entry.duplicate.body", { summary: `${signChar}${formatMinor(toMinor(value ?? 0, currency), currency)} ${currency}${category ? ` · ${catName(category)}` : ""}` }), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("transaction.entry.duplicate.action"), onPress: () => {
        setPhoto(null); setShot(null);
        router.replace({ pathname: "/transaction/[id]", params: {
          id: "new", account: accountId, kind, date,
          ...(value !== null ? { amount: String(value) } : {}),
          ...(categoryId ? { category: categoryId } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
          ...(tagIds.length ? { tags: tagIds.join(",") } : {}),
          ...(payee ? { payee } : {}),
          ...(place ? { place } : {}),
          ...(coords ? { lat: String(coords.lat), lon: String(coords.lon) } : {}),
          ...(pending ? { pending: "1" } : {}),
        } });
      } },
    ]);
  const del = () => {
    if (!existing) return;
    const live = friendShares(db, existing.id);
    const gone = () => {
      setDone(true);
      const rows = group.length ? group : [existing];
      const removed = mutate((d) => {
        for (const r of rows) remove(d, "transactions", r.id);
        return live.map((r) => removeShare(d, r.id)).filter((x): x is NonNullable<typeof x> => !!x);
      });
      offerUndo({
        label: t("misc.deleted", { count: rows.length + live.length }),
        undo: () => mutate((d) => {
          for (const r of rows) save(d, "transactions", { ...r, deleted: 0 });
          for (const x of removed) undoRemoveShare(d, x);
        }),
        commit: () => releasePhoto(existing.photo, existing.id),
      });
      const close = sheetsToClose(navigation.getState()?.routes ?? [], rows.map((r) => r.id));
      if (close > 1) router.dismiss(close); else router.back();
    };
    if (!live.length) { gone(); return; }
    const repaid = live.reduce((a, r) => a + shareRepayments(db, r.id), 0);
    Alert.alert(t("people.bill.deleteTitle"), repaid ? t("people.bill.deleteRepaid", { amount: `${formatMinor(repaid, currency)} ${currency}` }) : t("people.bill.deleteBody"), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("people.bill.deleteAction"), style: "destructive", onPress: gone },
    ]);
  };
  const negate = () => {
    if (!expr) { setDefaultMode((m) => (m === "expense" ? "income" : "expense")); return; }
    setExpr(negateExpr(expr));
  };
  const changeKind = (k: Kind) => {
    if (k === "transfer") {
      const params = existing
        ? { convert: existing.id, [kind === "income" ? "to" : "from"]: accountId, date, ...(note.trim() ? { note: note.trim() } : {}), ...(categoryId ? { category: categoryId } : {}), ...(tagIds.length ? { tags: tagIds.join(",") } : {}) }
        : { date, ...(note.trim() ? { note: note.trim() } : {}) };
      transferParams.current = { ...params, amount: value !== null ? String(value) : "" };
      const side = (params as { from?: string; to?: string });
      router.push({ pathname: "/pick/transfer", params: { key: keys.pair, ...(side.from ? { from: side.from } : {}), ...(side.to ? { to: side.to } : {}), focus: side.from ? "to" : "from" } });
      return;
    }
    if (!expr) { setDefaultMode(k); return; }
    if (k !== kind) negate();
  };
  const onKeypadChange = (newExpr: string, key?: string) =>
    setExpr(key !== undefined ? applyKeySigned(expr, key, { negativeDefault: defaultMode === "expense" }) : newExpr);
  const locationOn = useQuery(() => getLocationEnabled());
  const pickLocation = () => router.push({ pathname: "/pick/location", params: { key: keys.loc, ...(coords ? { lat: String(coords.lat), lon: String(coords.lon) } : {}) } });
  const openLocation = () => {
    if (locationOn || coords || place) { pickLocation(); return; }
    void ensureLocationPermission().then((ok) => { if (ok) setLocationEnabled(true); pickLocation(); });
  };

  const priv = usePrivate();
  const signColor = kind === "expense" ? C.label : C.green;
  const shown = value !== null ? formatMinor(toMinor(value, currency), currency) : "0";
  const openCategory = () => router.push({ pathname: "/pick/category", params: { key: keys.cat, kind: kind === "income" ? "income" : "expense", selected: debtId ? `debt:${debtId}` : categoryId ?? "", ...(parts.length ? {} : { debts: "1" }), ...shopParams(payee, note.trim() || bankNote, existing?.id) } });
  const catIcon = category ? iconFor(category.name, { icon: category.icon, color: category.color }) : null;

  const oneAccount = accounts.length <= 1 && !!account;
  const kinds: Kind[] = ["expense", "income", ...(accounts.length > 1 && !existing?.transfer_id && !parts.length ? ["transfer" as const] : [])];
  const kindLabel = (k: Kind) => t(`transaction.entry.kind.${k}`);
  const kindSwitch = kinds.length > 1 ? (
    <View style={styles.kindSwitch}>
      <Segmented value={kind} onChange={(k) => { if (k !== kind) changeKind(k); }}
        options={kinds.map((k) => ({ value: k, label: kindLabel(k), icon: KIND_ICON[k], iconColor: k === "income" ? C.green : k === "expense" ? C.red : C.secondary }))} />
    </View>
  ) : null;
  const { onHeight: fitSheet, tight: flatChips, keyHeight } = useSheetFit(FLAT_SAVES, noteOpen);
  const balanceToggle = () => !valid || after === balance || priv ? null : (
    <BalanceToggle balance={balance} after={after} currency={currency}
      afterColor={(after < 0 ? C.red : kind === "income" ? C.green : C.label) as unknown as string} />
  );
  return (
    <SheetFrame onHeight={fitSheet}
      top={
        <View style={styles.top}>
          {existing ? <Tap onPress={del} hitSlop={10} style={styles.trash} accessibilityRole="button" accessibilityLabel={t("transaction.entry.deleteA11y")}><SymbolView name="trash" size={16} tintColor={C.red} /></Tap> : null}
          <CaretDrag expr={expr} onExpr={setExpr} whole={whole} onWhole={setWhole} style={styles.dragArea}>
          <Tap onPress={copyAmount} disabled={value === null} style={styles.amountRow} accessibilityRole="button"
            accessibilityLabel={t("transaction.entry.amountA11y", { amount: `${expr ? signChar : ""}${shown}`, currency })}>
            <Text style={[styles.amount, { color: expr ? signColor : C.tertiary }]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}>{expr ? signChar : ""}<TypedAmount shown={shown} expr={expr} size={54} caret={!noteOpen} wholeOnly={whole} /></Text>
            <Text style={styles.currency}>{currency}</Text>
          </Tap>
          </CaretDrag>
          <View style={styles.resultSlot}>
            {copied ? <Animated.Text entering={FadeIn.duration(150)} style={[styles.result, { color: C.tint }]}>{t("transaction.entry.copied")}</Animated.Text>
              : /[+−×÷]/.test(expr.replace(/^−/, "")) ? <Animated.View entering={FadeIn.duration(150)}><CalcLine signed expr={expr} style={styles.result} /></Animated.View>
              : balanceToggle()}
          </View>
          <View style={[styles.details, noteOpen && styles.away]}>
            {note ? (
              <Tap onPress={openNote} style={[styles.line, styles.noteLine]} accessibilityRole="button" accessibilityLabel={t("transaction.entry.noteA11y", { note })}>
                <SymbolView name="text.alignleft" size={14} tintColor={C.secondary} /><Text style={styles.lineText} numberOfLines={2}>{note}</Text>
              </Tap>
            ) : null}
            {toSplit ? (
              <Tap onPress={() => setToSplit(false)} style={styles.line} accessibilityRole="button" accessibilityLabel={t("people.toSplit.markedA11y")}>
                <SymbolView name="square.split.2x1" size={14} tintColor={C.tint} /><Text style={[styles.lineText, { color: C.tint }]}>{t("people.toSplit.mark")}</Text>
              </Tap>
            ) : null}
            {origMinor && origCurrency && origCurrency !== currency ? (() => {
              const amount = formatMinor(origMinor, origCurrency);
              const rate = value ? rateBetween(origMinor, origCurrency, toMinor(Math.abs(value), currency), currency) : null;
              return (
                <Tap onPress={openOriginal} style={styles.line} accessibilityRole="button" accessibilityLabel={t("transaction.entry.originalA11y", { amount, currency: origCurrency })}>
                  <SymbolView name="arrow.left.arrow.right" size={14} tintColor={C.secondary} />
                  <Text style={styles.lineText}>{rate ? t("transaction.entry.original", { amount, currency: origCurrency, rate: rate.rate.toFixed(4).replace(".", numberFormat().decimal), from: rate.from, to: rate.to }) : t("transaction.entry.originalOnly", { amount, currency: origCurrency })}</Text>
                </Tap>
              );
            })() : null}
            {bankNote ? (
              <View style={[styles.line, styles.noteLine]} accessible accessibilityLabel={t("transaction.entry.bankNoteA11y", { note: bankNote })}>
                <SymbolView name="building.columns" size={14} tintColor={C.secondary} /><Text style={[styles.lineText, styles.bankText]} numberOfLines={2} selectable>{bankNote}</Text>
              </View>
            ) : null}
            {coords || place ? (
              <View style={styles.line}>
                <Tap onPress={openLocation} style={[styles.line, { flex: 1 }]} accessibilityRole="button" accessibilityLabel={place ?? t("transaction.entry.locationPinned")}>
                  <SymbolView name="mappin.and.ellipse" size={14} tintColor={C.secondary} /><Text style={styles.lineText}>{(() => {
                    const where = place ?? (coords ? `${coords.lat.toFixed(4)}, ${coords.lon.toFixed(4)}` : "");
                    return suggested ? t("transaction.entry.placeSuggested", { place: where }) : where;
                  })()}</Text>
                </Tap>
              </View>
            ) : null}
            {parts.length && splitMinors ? (
              <Tap onPress={() => openSplit()} style={styles.line} accessibilityRole="button"
                accessibilityLabel={t("transaction.entry.splitA11y", { count: parts.length + 1 })}>
                <SymbolView name="square.split.2x1" size={14} tintColor={C.secondary} />
                <Text style={styles.lineText}>
                  {splitMinors.map((minor, i) => `${formatMinor(minor, currency)} ${i === 0 ? (category ? catName(category) : t("transaction.entry.splitThisEntry")) : (parts[i - 1]!.person_id ? personNames.get(parts[i - 1]!.person_id!) ?? "?" : catNames.get(parts[i - 1]!.category_id ?? "") ?? t("transaction.entry.splitNoCategory"))}`).join(" · ")}
                </Text>
              </Tap>
            ) : null}
            {friendCount ? (
              <Tap onPress={() => router.push({ pathname: "/receipt/[id]", params: { id: existing!.id } })} style={styles.line} accessibilityRole="button"
                accessibilityLabel={t("people.shares.lineA11y", { count: friendCount })}>
                <SymbolView name="person.2" size={14} tintColor={C.secondary} />
                <Text style={[styles.lineText, { color: C.tint }]}>{t("people.shares.line", { count: friendCount })}</Text>
              </Tap>
            ) : null}
            {refunded ? (
              <Tap onPress={undoReturns} style={styles.line} accessibilityRole="button"
                accessibilityLabel={t("transaction.entry.returnedA11y", { back: formatMinor(Math.abs(refunded), currency), currency, paid: formatMinor(Math.abs(paidAmountMinor(existing!)), currency) })}>
                <SymbolView name="arrow.uturn.backward" size={14} tintColor={C.green as unknown as string} />
                <Text style={styles.lineText}>{t("transaction.entry.returnedLine", { back: formatMinor(Math.abs(refunded), currency), paid: formatMinor(Math.abs(paidAmountMinor(existing!)), currency) })}</Text>
              </Tap>
            ) : null}
            {photoSrc ? (
              <View style={styles.photoLine}>
                <Tap onPress={openPhoto} style={styles.photoMain} accessibilityRole="button" accessibilityLabel={t("transaction.entry.photoA11y")}>
                  <Image source={{ uri: photoSrc }} style={styles.thumb} contentFit="cover" />
                  <Text style={[styles.lineText, { flex: 1 }]}>
                    {receipt ? `${formatMinor(toMinor(receipt.total, receipt.currency ?? currency), receipt.currency ?? currency)} ${receipt.currency ?? currency}` : t("transaction.entry.photo")}
                  </Text>
                </Tap>
                {!filled && receipt && changes.length ? (
                  <Tap onPress={() => void fillFromReceipt(receipt)} style={styles.receiptBtn} accessibilityRole="button" accessibilityLabel={t("transaction.entry.fromReceipt.update")}>
                    <SymbolView name="wand.and.sparkles" size={13} tintColor={C.onTint} />
                    <ButtonText style={styles.receiptBtnText}>{t("transaction.entry.fromReceipt.update")}</ButtonText>
                  </Tap>
                ) : busyReading ? <ActivityIndicator size="small" /> : null}
              </View>
            ) : null}
            {tags.length ? (
              <View style={[styles.line, { flexWrap: "wrap" }]}>
                <SymbolView name="number" size={14} tintColor={C.secondary} />
                {tags.map((tag) => <TagPill key={tag.id} name={tag.name} color={tag.color} onPress={() => setTagIds((ids) => ids.filter((x) => x !== tag.id))} />)}
              </View>
            ) : null}
          </View>
          {!oneAccount ? (
          <View style={[styles.accountRow, noteOpen && styles.away]}>
            <View style={styles.pillRow}>
              {(
                <Tap onPress={() => router.push({ pathname: "/pick/account", params: { key: keys.acc, selected: accountId } })} style={[styles.accountPill, { flexShrink: 1 }]} accessibilityRole="button" accessibilityLabel={t("transaction.entry.accountA11y", { name: acctName(account) ?? t("transaction.entry.accountNone") })}>
                <View style={[styles.accountIcon, { backgroundColor: account?.color ?? (C.tintFill as unknown as string) }]}><SymbolView name={accountIcon(account?.type ?? "bank")} size={14} tintColor={account?.color ? "white" : C.onTint} /></View>
                <ButtonText fit={1} style={styles.accountText} maxFontSizeMultiplier={1.3}>{acctName(account) ?? t("transaction.entry.chooseAccount")}</ButtonText>
                <SymbolView name="chevron.down" size={12} tintColor={C.tertiary} />
              </Tap>
              )}
            </View>
          </View>
          ) : null}
        </View>
      }
      bottom={noteOpen ? (
        <View>
        <View style={styles.noteBox}>
          <TextInput ref={noteRef} autoFocus multiline value={note} onChangeText={setNote} placeholder={t("transaction.entry.notePlaceholder")} placeholderTextColor={C.tertiary} style={styles.noteInput}
            onFocus={noteFocused}
            onBlur={() => setNoteOpen(false)} accessibilityLabel={t("transaction.entry.notePlaceholder")} />
          <Tap onPress={() => setNoteOpen(false)} hitSlop={10} accessibilityRole="button" accessibilityLabel={t("common.done")}><ButtonText style={styles.noteDone} maxFontSizeMultiplier={1.3}>{t("common.done")}</ButtonText></Tap>
        </View>
        </View>
      ) : (
        <View style={styles.pad}>
          {kindSwitch}
          <ChipGrid flat={flatChips}>
            <Chip cell icon="calendar" label={dayChipLabel(date)} active={date.slice(0, 10) !== todayLocal()} onPress={() => router.push({ pathname: "/pick/date", params: { key: keys.date, selected: date.slice(0, 10) } })} />
            <Chip cell icon="clock" label={timeLabel(date)} onPress={() => router.push({ pathname: "/pick/time", params: { key: keys.time, selected: timeLabel(date) } })} />
            <Chip cell icon="text.alignleft" label={t("transaction.entry.chip.note")} active={!!note} onPress={openNote} />
            <Chip cell icon="mappin.and.ellipse" label={t("transaction.entry.chip.place")} active={!!coords || !!place} onPress={openLocation} />
            <Chip cell icon="camera" label={t("transaction.entry.chip.photo")} active={!!photoSrc} onPress={openPhoto} />
            <Chip cell icon="hourglass" label={t("transaction.entry.chip.pending")} active={pending} onPress={() => setPending((v) => !v)} />
            <Chip cell icon="square.split.2x1" label={t("transaction.entry.chip.split")} active={parts.length > 0} disabled={!valid} onPress={() => openSplit()}
              onLongPress={splitLater} a11yHint={t("transaction.entry.splitLaterHint")} />
            {isNew
              ? <Chip cell icon="arrow.uturn.backward" label={t("transaction.entry.chip.return")} disabled={!valid} onPress={askForReturn} />
              : <Chip cell icon="plus.square.on.square" label={t("transaction.entry.chip.duplicate")} onPress={duplicate} />}
          </ChipGrid>
          <Keypad value={expr} onChange={onKeypadChange} whole={whole} onWholeChange={setWhole} onToggleSign={negate} keyHeight={keyHeight}
            extra={debt
              ? { label: t("transaction.entry.debtKey", { person: debt.person }), a11y: t("transaction.entry.debtKeyA11y", { person: debt.person }), icon: "creditcard.and.123", active: true, onPress: openCategory }
              : { label: category ? catName(category) : t("keypad.category"), a11y: category ? t("keypad.categoryA11y", { name: catName(category) }) : t("keypad.categoryNone"), icon: catIcon ? (catIcon.icon as SFSymbol) : "folder.badge.plus", color: catIcon?.color, active: !!category, onPress: openCategory }}
            extra2={{ a11y: tags.length ? t("keypad.tagsA11y", { names: tags.map((tag) => tag.name).join(", ") }) : t("keypad.tags"), icon: "number", badge: tags.length || undefined, active: tags.length > 0, onPress: () => router.push({ pathname: "/pick/tags", params: { key: keys.tags, selected: tagIds.join(","), category: categoryId ?? "" } }) }} />
          <ConfirmBar amount={`${value !== null ? signChar + formatMinor(toMinor(value, currency), currency) : formatMinor(0, currency)} ${currency}`}
            label={valid ? (existing ? t("transaction.entry.tapToSave") : t("transaction.entry.tapToAdd")) : t("transaction.entry.enterAmount")} onPress={commit} disabled={!valid || saved} saved={saved} color={pending ? (C.orange as unknown as string) : kind === "income" ? (C.green as unknown as string) : undefined} />
        </View>
      )}
    />
  );
}

const SAVED_HOLD_MS = 280;

function BalanceToggle({ balance, after, afterColor, currency }: { balance: number; after: number | null; afterColor: string; currency: string }) {
  const [shown, setShown] = useState(getShowBalance);
  return (
    <Animated.View entering={FadeIn.duration(180)} style={styles.balanceCenter}>
      <Tap onPress={() => setShown((v) => !v)} hitSlop={10} style={styles.balance} accessibilityRole="button"
        accessibilityHint={shown ? t("transaction.entry.hideBalance") : t("transaction.entry.showBalance")}
        accessibilityLabel={!shown ? t("transaction.entry.balance") : after !== null ? t("transaction.entry.balanceAfterA11y", { balance: formatMinor(balance, currency), after: formatMinor(after, currency), currency }) : t("transaction.entry.balanceA11y", { balance: formatMinor(balance, currency), currency })}>
        <SymbolView name={shown ? "eye" : "eye.slash"} size={14} tintColor={C.tertiary} />
        <ButtonText fit={1} style={styles.accountBal}>
          {shown ? formatMinor(balance, currency) : "•••••"}
          {shown && after !== null ? <>{" → "}<Text style={{ fontFamily: Fonts.rounded, fontWeight: "600", color: afterColor }}>{formatMinor(after, currency)}</Text></> : null}
          {` ${currency}`}
        </ButtonText>
      </Tap>
    </Animated.View>
  );
}

const styles = themed(() => StyleSheet.create({
  kindSwitch: { alignSelf: "stretch", paddingHorizontal: S.lg },
  pad: { gap: S.md },
  top: { paddingHorizontal: S.md, paddingTop: S.xl, paddingBottom: S.xs, gap: S.xs },
  amountRow: { flexDirection: "row", alignItems: "baseline", justifyContent: "center", gap: S.sm, maxWidth: "100%" },
  dragArea: { maxWidth: "100%" },
  resultSlot: { minHeight: 24, justifyContent: "center" },
  amount: { fontFamily: Fonts.rounded, fontSize: 54, fontWeight: "700", fontVariant: ["tabular-nums"], flexShrink: 1 },
  currency: { fontFamily: Fonts.rounded, fontSize: 22, color: C.secondary, fontWeight: "600" },
  result: { fontSize: 15, color: C.secondary, fontVariant: ["tabular-nums"], minHeight: 20, textAlign: "center" },
  details: { alignSelf: "stretch", gap: 4 },
  line: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 24 },
  noteLine: { alignItems: "flex-start", paddingVertical: 4 },
  bankText: { color: C.secondary },
  lineText: { fontFamily: Fonts.rounded, color: C.label, fontSize: 15, flexShrink: 1 },
  placeholder: { color: C.tertiary },
  photoLine: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 34 },
  photoMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8 },
  receiptBtn: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 12, minHeight: 34, borderRadius: R.pill, backgroundColor: C.tintFill },
  receiptBtnText: { fontFamily: Fonts.rounded, color: C.onTint, fontSize: 15, fontWeight: "600" },
  thumb: { width: 28, height: 28, borderRadius: 6, backgroundColor: C.fill },
  accountRow: { alignItems: "flex-start", gap: S.sm, alignSelf: "stretch", marginTop: S.sm },
  pillRow: { flexDirection: "row", alignItems: "center", gap: S.sm, alignSelf: "stretch" },
  accountPill: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: C.fill, borderRadius: 22, paddingHorizontal: 12, minHeight: 40, paddingVertical: 6, maxWidth: "100%" },
  accountIcon: { width: 26, height: 26, borderRadius: R.sm, alignItems: "center", justifyContent: "center" },
  accountText: { fontFamily: Fonts.rounded, fontSize: 15, color: C.label, flexShrink: 1 },
  accountBal: { ...Type.body, color: C.secondary, fontVariant: ["tabular-nums"], flexShrink: 1 },
  balance: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 24 },
  balanceCenter: { alignSelf: "center", maxWidth: "100%" },
  trash: { position: "absolute", top: 8, right: S.md, width: 34, height: 34, borderRadius: R.pill, backgroundColor: C.fill, alignItems: "center", justifyContent: "center", zIndex: 1 },
  away: { display: "none" },
  noteBox: { flexDirection: "row", alignItems: "flex-end", gap: S.md, marginHorizontal: S.md, backgroundColor: C.card, borderRadius: R.card, paddingHorizontal: S.md, paddingVertical: 8, minHeight: 50 },
  noteInput: { fontFamily: Fonts.rounded, flex: 1, fontSize: 17, color: C.label, minHeight: 34, maxHeight: 176, paddingTop: 7, paddingBottom: 7 },
  noteDone: { fontFamily: Fonts.rounded, color: C.tint, fontSize: 17, fontWeight: "700", paddingVertical: 7 },
}));

function releasePhoto(name: string | null | undefined, exceptId: string): void {
  if (!name || photoInUse(db, name, exceptId)) return;
  deletePhoto(name);
}

type ReturnReason = Exclude<ReturnType<typeof checkReturn>, { ok: true }>["reason"];
function returnReason(reason: ReturnReason): string {
  switch (reason) {
    case "transfer": return t("transaction.entry.returnReason.transfer");
    case "too-much": return t("transaction.entry.returnReason.tooMuch");
    case "wrong-direction": return t("transaction.entry.returnReason.wrongDirection");
    default: return t("transaction.entry.returnReason.gone");
  }
}

const FLAT_SAVES = 28;
