import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as Haptics from "expo-haptics";
import { StyleSheet, Text, View } from "react-native";
import { Alert } from "@/kit/Dialog";
import { router, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import {
  accountBalanceMinor, createTransfer, formatMinor, getRow, jsonIds, listRows, numberFormat, readBankRef, remove, toMinor, fromMinor, rateOrFallback,
  updateTransfer, solveTransfer, touchField, applyKey, applyRateKey, type Account, type Side, type TransferField,
} from "@kopiyka/core";
import { db } from "@/db";
import { mutate, useQuery } from "@/store";
import { newPickKey, usePickResult } from "@/store/pick";
import { Keypad, CalcLine, ConfirmBar, evalPartial, hasOperator } from "@/components/Keypad";
import { ButtonText, Chip, SheetFrame, ChipRow, Tap, accountIcon, useTextScale } from "@/components/ui";
import { C, R, S, Type, themed, Fonts } from "@/constants/theme";
import { dayLabel, dayWithNow, localIso, todayLocal } from "@/lib/dates";
import { useDirty, useDiscardGuard } from "@/lib/discard";
import { t } from "@/i18n";
import { dismissSettledPaymentNotices } from "@/lib/notifications";
import { acctName } from "@/lib/names";
import { useSheetFit } from "@/lib/sheetFit";

type TransferPair = { from: string; to: string };
type Params = { id: string; from?: string; to?: string; amount?: string; stacked?: string;
  // Carried over from the entry sheet: `convert` is the saved entry that becomes one leg of this transfer.
  convert?: string; note?: string; date?: string; tags?: string };
type Exprs = Record<TransferField, string>;

/**
 * Transfer between two accounts — and, across currencies, an exchange.
 *
 * Three figures, any of which can be typed: what left, what arrived, and the rate. The two typed last
 * stand and the third follows (core `solveTransfer`). So the usual exchange is two taps and two
 * numbers — the amount the bank took and the amount it gave — and the rate shown is the one you
 * actually got, not the approximate one fetched from the ECB. Knowing only one amount, you can type
 * your own rate instead.
 *
 * Tapping a figure makes it the one the keypad types into, and the first key starts it afresh: a
 * figure the sheet filled in (a saved transfer's, a converted entry's, one worked out from the rate)
 * is replaced, never appended to. A sum still works on it ("2436,06 + 10").
 *
 * No category: a transfer moves your own money and is filed as a transfer. A saved one keeps
 * whatever category it already had, so nothing is lost by opening it. Tags stay — #vacation is as
 * true of money moved for a trip as of money spent on it.
 *
 * A new transfer asks for both accounts first (a transfer filed between the wrong two accounts moves
 * two balances wrongly and looks right), except where the money already says: the entry being
 * converted names its own side, and a bank exchange names the other by its currency.
 *
 * An existing transfer is rewritten in place (core `updateTransfer`): both legs keep their ids, and a
 * transfer the notification automation put together keeps the account numbers it was paired by.
 * Saving one that is still pending approves it.
 */
export default function TransferSheet() {
  const p = useLocalSearchParams<Params>();
  /** Opened on top of the entry sheet: Back returns there, saving closes both. */
  const stacked = p.stacked === "1";
  const isNew = p.id === "new";
  const legs = useMemo(() => (isNew ? [] : listRows(db, "transactions", "deleted=0 AND transfer_id=?", [p.id])), [isNew, p.id]);
  const outLeg = legs.find((l) => l.amount_minor < 0) ?? legs[0], inLeg = legs.find((l) => l !== outLeg);
  const wasPending = legs.some((l) => l.pending === 1);
  useEffect(() => { if (!isNew) void dismissSettledPaymentNotices(p.id); }, [isNew, p.id]);
  // An expense or income being turned into a transfer keeps its id as the leg on its own account
  // (createTransfer's `keep`), so its photo, place and history stay where they are.
  const source = useMemo(() => (isNew && p.convert ? getRow(db, "transactions", p.convert) ?? null : null), [isNew, p.convert]);
  /** Which side the converted entry is: money in is where the transfer arrives. */
  const sourceSide: Side = source && source.amount_minor > 0 ? "to" : "from";

  const legAccounts = [outLeg?.account_id ?? "", inLeg?.account_id ?? ""];
  const accounts = useQuery((d) => listRows(d, "accounts", "deleted=0 AND (archived=0 OR id IN (?, ?))", legAccounts, "sort, name"), legAccounts);

  /**
   * What the converted entry knows about the far side, in that side's currency: the original a
   * converted charge kept (rule 6), or the figure a bank exchange printed for its other leg (rule 18).
   */
  const counter = useMemo(() => {
    if (!source) return null;
    const own = getRow(db, "accounts", source.account_id)?.currency;
    if (source.entered_amount_minor && source.entered_currency && source.entered_currency !== own) return { minor: Math.abs(source.entered_amount_minor), currency: source.entered_currency, exchange: false };
    const fx = readBankRef(source.bank_ref)?.fx;
    return fx ? { ...fx, exchange: true } : null;
  }, [source]);
  /** A bank exchange names the other account by its currency, when only one account is held in it. */
  const counterAccount = useMemo(() => {
    if (!counter?.exchange || !source) return "";
    const held = accounts.filter((a) => a.currency === counter.currency && a.id !== source.account_id && !a.archived);
    return held.length === 1 ? held[0]!.id : "";
  }, [counter, source, accounts]);

  const [fromId, setFromId] = useState(outLeg?.account_id ?? p.from ?? (sourceSide === "to" ? counterAccount : ""));
  const [toId, setToId] = useState(inLeg?.account_id ?? p.to ?? (sourceSide === "from" ? counterAccount : ""));
  const from = accounts.find((a) => a.id === fromId), to = accounts.find((a) => a.id === toId);
  const same = !!from && !!to && from.id === to.id;
  const ready = !!from && !!to && !same;
  const cross = ready && from.currency !== to.currency;

  // What each account holds without this transfer, so the arrow reads "before → after": the saved
  // legs, or the entry being converted, are already in those balances.
  const counted = source ? [...legs, source] : legs;
  const balances = useQuery((d) => ({
    from: fromId ? accountBalanceMinor(d, fromId) - counted.filter((l) => l.account_id === fromId).reduce((a, l) => a + l.amount_minor, 0) : 0,
    to: toId ? accountBalanceMinor(d, toId) - counted.filter((l) => l.account_id === toId).reduce((a, l) => a + l.amount_minor, 0) : 0,
  }), [fromId, toId, counted.length]);

  // The figures as typed, and the order they were typed in. A leg the app had to leave at 0 (no rate
  // when the automation paired it) counts as not typed yet.
  const [exprs, setExprs] = useState<Exprs>(() => {
    const legExpr = (minor: number | undefined, accountId: string | undefined) => {
      const cur = accounts.find((a) => a.id === accountId)?.currency ?? getRow(db, "accounts", accountId ?? "")?.currency;
      return minor && cur ? String(fromMinor(Math.abs(minor), cur)) : "";
    };
    if (outLeg) return { from: legExpr(outLeg.amount_minor, outLeg.account_id), to: legExpr(inLeg?.amount_minor, inLeg?.account_id), rate: "" };
    const e: Exprs = { from: "", to: "", rate: "" };
    if (p.amount) e[sourceSide] = p.amount.replace("-", "");
    if (counter) {
      const other = sourceSide === "from" ? "to" : "from";
      const otherAcc = accounts.find((a) => a.id === (other === "to" ? (p.to ?? counterAccount) : (p.from ?? counterAccount)));
      if (otherAcc?.currency === counter.currency) e[other] = String(fromMinor(counter.minor, counter.currency));
    }
    return e;
  });
  // The converted entry's own amount first, the far side's figure after it: both stand.
  const [typed, setTyped] = useState<TransferField[]>(() => [sourceSide, sourceSide === "from" ? "to" as const : "from" as const].filter((f) => exprs[f] !== ""));
  const [active, setActive] = useState<TransferField>(() => (isNew && source ? (sourceSide === "from" ? "to" : "from") : "from"));
  /** The figure under the keypad was filled in, not typed: the first digit replaces it. */
  const [fresh, setFresh] = useState(true);

  const [date, setDate] = useState(outLeg?.date ?? p.date ?? localIso());
  const note = outLeg?.notes ?? p.note ?? "";
  const [tagIds, setTagIds] = useState<string[]>(() => outLeg ? jsonIds(outLeg.tag_ids) : p.tags ? p.tags.split(",").filter(Boolean) : []);
  const exit = useDiscardGuard(useDirty([fromId, toId, exprs.from, exprs.to, exprs.rate, date, tagIds]));
  const tags = useQuery((d) => listRows(d, "tags", "deleted=0").filter((x) => tagIds.includes(x.id)), [tagIds.join(",")]);

  const keys = useMemo(() => ({ pair: newPickKey("pair"), date: newPickKey("date"), tags: newPickKey("ttags") }), []);
  usePickResult<string[]>(keys.tags, useCallback((v: string[]) => setTagIds(v), []));
  usePickResult<string>(keys.date, useCallback((day: string) => setDate((d) => (day === d.slice(0, 10) ? d : day === todayLocal() ? localIso() : dayWithNow(day))), []));

  // The market rate, fetched only when the transfer crosses currencies and kept with the pair it was
  // asked for, so a rate for the accounts chosen a moment ago is never applied to these.
  const pair = cross ? `${from.currency}>${to.currency}` : "";
  const [fetched, setFetched] = useState<{ pair: string; rate: { rate: number; stale: boolean } | null } | null>(null);
  useEffect(() => {
    if (!pair) return;
    let alive = true;
    const [base, quote] = pair.split(">") as [string, string];
    rateOrFallback(db, base, quote).then((r) => { if (alive) setFetched({ pair, rate: r }); }, () => { if (alive) setFetched({ pair, rate: null }); });
    return () => { alive = false; };
  }, [pair]);
  const rateDone = !!pair && fetched?.pair === pair;
  const market = !ready ? null : cross ? (rateDone ? fetched!.rate?.rate ?? null : null) : 1;

  const figures = solveTransfer({ from: evalPartial(exprs.from), to: evalPartial(exprs.to), rate: Number(exprs.rate) || null, typed, market });
  const lead = new Set(typed.slice(-2));
  const fromValue = figures.from, toValue = figures.to;
  const valid = ready && fromValue !== null && fromValue > 0 && toValue !== null && toValue > 0;

  const commit = () => {
    if (!valid || !from || !to) return;
    const fields = { from_account_id: from.id, to_account_id: to.id, date, from_amount_minor: toMinor(fromValue!, from.currency), to_amount_minor: toMinor(toValue!, to.currency),
      from_currency: from.currency, to_currency: to.currency, notes: note || null, category_id: outLeg?.category_id ?? null, tag_ids: JSON.stringify(tagIds) };
    mutate((d) => {
      if (legs.length === 2 && p.id && updateTransfer(d, p.id, { ...fields, pending: 0 })) return;
      if (legs.length) for (const l of legs) remove(d, "transactions", l.id);
      createTransfer(d, { ...fields, ...(source ? { keep: { row: source, leg: sourceSide === "from" ? "out" as const : "in" as const } } : {}) });
    });
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    exit(() => { if (stacked) router.dismiss(2); else router.back(); });
  };
  const del = () => Alert.alert(t("transfer.deleteTitle"), undefined, [
    { text: t("common.cancel"), style: "cancel" },
    { text: t("common.delete"), style: "destructive", onPress: () => { mutate((d) => { for (const l of legs) remove(d, "transactions", l.id); }); exit(() => router.back()); } },
  ]);

  const pickPair = (focus: Side) => router.push({ pathname: "/pick/transfer", params: { key: keys.pair, from: fromId, to: toId, focus } });
  // A new transfer missing an account opens the picker by itself, once.
  const asked = useRef(false);
  useEffect(() => {
    if (!isNew || asked.current || (fromId && toId)) return;
    const timer = setTimeout(() => { asked.current = true; pickPair(!fromId ? "from" : "to"); }, 350);
    return () => clearTimeout(timer);
  }, [isNew]); // eslint-disable-line react-hooks/exhaustive-deps

  /** The figure as the sheet shows it, as an expression the keypad can go on from. */
  const shownExpr = (f: TransferField): string => {
    const v = f === "from" ? fromValue : f === "to" ? toValue : figures.rate;
    if (v === null) return "";
    return f === "rate" ? String(Number(v.toFixed(6))) : String(Math.round(v * 100) / 100);
  };
  /** Make a figure the one being typed. Whatever it shows now is where the keypad starts. */
  const activate = (f: TransferField) => {
    if (!lead.has(f)) setExprs((e) => ({ ...e, [f]: shownExpr(f) }));
    setActive(f);
    setFresh(true);
  };
  const onKey = (next: string, key?: string) => {
    const startOver = fresh && key !== undefined && (/^\d$/.test(key) || key === ".");
    let out: string;
    if (active === "rate") out = key === undefined ? next : applyRateKey(startOver ? "" : exprs.rate, key);
    else out = startOver ? applyKey("", key!) : next;
    setFresh(false);
    setExprs((e) => ({ ...e, [active]: out }));
    setTyped((cur) => (out === "" ? cur.filter((f) => f !== active) : touchField(cur, active)));
  };
  /** Back to the market rate: only the amount typed last stays. */
  const followMarket = () => {
    const keep = [...typed].reverse().find((f) => f !== "rate");
    setTyped(keep ? [keep] : []);
    setExprs((e) => ({ ...e, rate: "" }));
    if (active !== keep) setActive(keep ?? "from");
    setFresh(true);
  };
  /** Turn the transfer round: accounts and amounts change places, and the rate inverts. */
  const swap = () => {
    setFromId(toId); setToId(fromId);
    setExprs((e) => ({ from: e.to, to: e.from, rate: e.rate && Number(e.rate) ? String(Number((1 / Number(e.rate)).toFixed(6))) : "" }));
    setTyped((cur) => cur.map((f) => (f === "from" ? "to" : f === "to" ? "from" : f)));
    setActive((s) => (s === "from" ? "to" : s === "to" ? "from" : s));
  };
  usePickResult<TransferPair>(keys.pair, useCallback((v: TransferPair) => {
    if (v.from === toId && v.to === fromId) { swap(); return; }
    setFromId(v.from); setToId(v.to);
    // The far side of a converted entry, now that its account is known: the bank's own figure.
    if (counter) {
      const side: Side = sourceSide === "from" ? "to" : "from";
      const acc = accounts.find((a) => a.id === (side === "to" ? v.to : v.from));
      if (acc?.currency === counter.currency && !typed.includes(side)) {
        setExprs((e) => ({ ...e, [side]: String(fromMinor(counter.minor, counter.currency)) }));
        setTyped((cur) => touchField(cur, side));
      }
    }
  }, [fromId, toId, counter, accounts, typed, sourceSide])); // eslint-disable-line react-hooks/exhaustive-deps

  const show = (v: number | null, cur: string | undefined) => (v !== null && cur ? formatMinor(toMinor(v, cur), cur) : null);
  const fromShown = show(fromValue, from?.currency), toShown = show(toValue, to?.currency);
  const derived = (f: Side) => ready && !lead.has(f) && (f === "from" ? fromValue : toValue) !== null;

  // Said the readable way round: "1 USD = 4.16 PLN" whichever way the money went, never "1 PLN = 0.24 USD".
  const rateText = cross && figures.rate ? (figures.rate >= 1
    ? t("transfer.rate.line", { from: from.currency, to: to.currency, rate: decimal(figures.rate, 4) })
    : t("transfer.rate.line", { from: to.currency, to: from.currency, rate: decimal(1 / figures.rate, 4) })) : null;
  const rateSource = figures.rateFrom === "typed" ? t("transfer.rate.source.typed") : figures.rateFrom === "implied" ? t("transfer.rate.source.implied")
    : figures.rateFrom === "market" ? (fetched?.rate?.stale ? t("transfer.rate.source.cached") : t("transfer.rate.source.ecb")) : null;
  const offMarket = cross && !!market && figures.rateFrom !== "market" && figures.rateFrom !== null && Math.abs((figures.rate ?? 0) - market) / market > 0.00005;
  // One currency and two different figures: what went missing on the way (a fee).
  const gap = ready && !cross && fromValue !== null && toValue !== null && lead.has("from") && lead.has("to") ? toMinor(toValue, to.currency) - toMinor(fromValue, from.currency) : 0;
  const hint = same ? t("transfer.sameAccount") : !ready ? (!from ? t("transfer.chooseFrom") : t("transfer.chooseTo"))
    : gap ? t(gap < 0 ? "transfer.difference" : "transfer.differenceMore", { amount: formatMinor(Math.abs(gap), from.currency), currency: from.currency })
    : cross && !figures.rate ? (rateDone ? t("transfer.rate.none") : t("transfer.rate.fetching")) : null;

  // The keypad's own key: between the two amounts, or back from the rate.
  const extra = active === "rate"
    ? { label: t("transfer.editAmount"), icon: "arrow.uturn.backward" as const, active: true, onPress: () => activate("from") }
    : { label: active === "from" ? t("transfer.editReceiving") : t("transfer.editSending"), icon: "arrow.up.arrow.down" as const, active: active === "to", onPress: () => activate(active === "from" ? "to" : "from") };

  const sheetFit = useSheetFit();
  const calc = exprs[active];
  // Icons and round buttons grow with the words beside them; the market-rate pill is chrome and stops sooner.
  const k = useTextScale(2), pill = useTextScale(1.5);
  return (
    <SheetFrame onLayout={sheetFit.onLayout}
      top={
        <View style={styles.top}>
          <View style={styles.headRow}>
            <Text style={styles.title} maxFontSizeMultiplier={2}>{wasPending ? t("transfer.reviewTitle") : t("transfer.title")}</Text>
            {/* Delete sits in the corner, as on the entry sheet: a row of its own under Save left the
                sheet's foot a tall empty band above the home indicator. */}
            {legs.length ? <Tap onPress={del} hitSlop={10} style={[styles.trash, { width: 32 * k, height: 32 * k }]} accessibilityRole="button" accessibilityLabel={t("transfer.delete")}><SymbolView name="trash" size={Math.round(15 * k)} tintColor={C.red} /></Tap> : null}
            {stacked ? <Tap onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel={t("transfer.backA11y")} style={styles.back}><SymbolView name="chevron.left" size={13} tintColor={C.tint} /><ButtonText style={styles.backText} maxFontSizeMultiplier={1.3}>{t("common.back")}</ButtonText></Tap> : null}
          </View>
          <View style={styles.card}>
            <Leg side="from" account={from} label={t("transfer.sent")} amount={fromShown} active={ready && active === "from"} derived={derived("from")}
              onPress={() => (from ? activate("from") : pickPair("from"))} onPickAccount={() => pickPair("from")}
              balance={balances.from} after={fromValue !== null && from ? balances.from - toMinor(fromValue, from.currency) : null} />
            <View style={styles.divider}>
              <View style={styles.rule} />
              {from && to ? (
                <Tap onPress={swap} hitSlop={8} style={[styles.swap, { width: 32 * k, height: 32 * k }]} accessibilityRole="button" accessibilityLabel={t("transfer.swapA11y")}>
                  <SymbolView name="arrow.up.arrow.down" size={Math.round(14 * k)} tintColor={C.tint} />
                </Tap>
              ) : <View style={[styles.swapGhost, { width: 32 * k, height: 32 * k }]}><SymbolView name="arrow.down" size={Math.round(14 * k)} tintColor={C.tertiary} /></View>}
              <View style={styles.rule} />
            </View>
            <Leg side="to" account={to} label={t("transfer.received")} amount={toShown} active={ready && active === "to"} derived={derived("to")}
              onPress={() => (to ? activate("to") : pickPair("to"))} onPickAccount={() => pickPair("to")}
              balance={balances.to} after={toValue !== null && to ? balances.to + toMinor(toValue, to.currency) : null} />
          </View>
          {rateText ? (
            <Tap onPress={() => activate("rate")} style={[styles.rate, active === "rate" && styles.rateActive]} accessibilityRole="button"
              accessibilityActions={offMarket ? [{ name: "activate" }, { name: "market", label: t("transfer.useMarket") }] : undefined}
              onAccessibilityAction={(e) => (e.nativeEvent.actionName === "market" ? followMarket() : activate("rate"))}
              accessibilityLabel={t("transfer.rate.a11y", { line: rateText, source: rateSource ?? "" })} accessibilityState={{ selected: active === "rate" }}>
              <View style={styles.rateHead}>
                <Text style={styles.rateLabel} maxFontSizeMultiplier={2}>{t("transfer.rate.label")}{rateSource ? ` · ${rateSource}` : ""}</Text>
                {offMarket && market ? (
                  // Back to the market rate, beside the rate it replaces, so the keypad never moves.
                  <Tap onPress={followMarket} hitSlop={8} style={styles.market} accessibilityRole="button" accessibilityLabel={`${t("transfer.useMarket")}, ${decimal(market, 4)}`}>
                    <SymbolView name="arrow.triangle.2.circlepath" size={Math.round(12 * pill)} tintColor={C.tint} />
                    {/* Sized by hand: a capped multiplier on text in a pill is measured uncapped. */}
                    <Text style={[styles.marketText, { fontSize: 13 * pill, lineHeight: 18 * pill }]} allowFontScaling={false}>{decimal(market, 4)}</Text>
                  </Tap>
                ) : <SymbolView name="pencil" size={Math.round(14 * k)} tintColor={active === "rate" ? C.tint : C.tertiary} />}
              </View>
              <Text style={styles.rateValue} maxFontSizeMultiplier={2}>{rateText}</Text>
            </Tap>
          ) : null}
          {hint ? <Text style={styles.hint} maxFontSizeMultiplier={2}>{hint}</Text> : null}
          {hasOperator(calc) ? <CalcLine expr={calc} style={{ textAlign: "left" }} /> : null}
        </View>
      }
      bottom={
        <>
          <ChipRow>
            <Chip icon="calendar" label={dayLabel(date)} active={date.slice(0, 10) !== todayLocal()} onPress={() => router.push({ pathname: "/pick/date", params: { key: keys.date, selected: date.slice(0, 10) } })} />
            <Chip icon="number" label={tags.length ? tags.map((x) => `#${x.name}`).join(" ") : t("transfer.tags")} active={tags.length > 0} onPress={() => router.push({ pathname: "/pick/tags", params: { key: keys.tags, selected: tagIds.join(",") } })} />
            {ready && !cross && gap ? <Chip icon="arrow.triangle.2.circlepath" label={t("transfer.sameAmount")} onPress={followMarket} /> : null}
          </ChipRow>
          <View pointerEvents={ready ? "auto" : "none"} style={ready ? null : styles.waiting} accessibilityElementsHidden={!ready} importantForAccessibility={ready ? "auto" : "no-hide-descendants"}>
            <Keypad keyHeight={sheetFit.keyHeight} value={exprs[active]} onChange={onKey} allowSign={false} extra={extra}
              extra2={cross && active !== "rate" ? { a11y: t("transfer.editRate"), icon: "percent", onPress: () => activate("rate") } : undefined} />
          </View>
          <ConfirmBar amount={fromShown && from ? `${fromShown} ${from.currency}${toShown && to && (cross || toShown !== fromShown) ? ` → ${toShown} ${to.currency}` : ""}` : "0"}
            label={valid ? (wasPending ? t("transfer.approve") : legs.length ? t("transfer.tapToSave") : t("transfer.tapToTransfer")) : ready ? t("transfer.enterAmount") : t("transfer.chooseAccounts")} onPress={commit} disabled={!valid} />
        </>
      }
    />
  );
}

function decimal(v: number, places: number): string {
  return v.toFixed(places).replace(".", numberFormat().decimal);
}

/**
 * One side of the transfer, as half of one card: the account (tap to change it), how much left or
 * arrived, and the balance before → after. Tapping the half makes its amount the one being typed;
 * the active half carries an accent bar. A figure worked out from the other side is drawn lighter.
 */
function Leg({ side, account, label, amount, active, derived, onPress, onPickAccount, balance, after }: {
  side: Side; account?: Account; label: string; amount: string | null; active: boolean; derived: boolean;
  onPress: () => void; onPickAccount: () => void; balance: number; after: number | null;
}) {
  const currency = account?.currency ?? "";
  const name = account ? acctName(account) : undefined;
  const moved = after !== null && after !== balance;
  const sign = side === "from" ? "−" : "+";
  const k = useTextScale(2);
  return (
    <Tap onPress={onPress} style={styles.leg} accessibilityRole="button" accessibilityState={{ selected: active }}
      accessibilityActions={[{ name: "activate" }, { name: "pick", label: t("transfer.pickA11y", { role: side === "from" ? t("transfer.from") : t("transfer.to"), account: name ?? t("transfer.chooseAccount") }) }]}
      onAccessibilityAction={(e) => (e.nativeEvent.actionName === "pick" ? onPickAccount() : onPress())}
      accessibilityLabel={t("transfer.legA11y", { role: label, account: name ?? t("transfer.noAccount"), amount: amount ?? "0", currency })}>
      <View style={[styles.bar, active && { backgroundColor: C.tint }]} />
      <View style={{ flex: 1, gap: 2 }}>
        <View style={styles.legHead}>
          <Tap onPress={onPickAccount} hitSlop={6} style={styles.account} accessibilityRole="button"
            accessibilityLabel={t("transfer.pickA11y", { role: side === "from" ? t("transfer.from") : t("transfer.to"), account: name ?? t("transfer.chooseAccount") })}>
            <View style={[styles.accIcon, { width: 24 * k, height: 24 * k, borderRadius: 6 * k, backgroundColor: account?.color ?? C.fill }]}>
              <SymbolView name={accountIcon(account?.type ?? "")} size={Math.round(13 * k)} tintColor={account?.color ? "white" : C.tint} />
            </View>
            <ButtonText style={[styles.accName, !account && { color: C.tint }]} maxFontSizeMultiplier={2}>{name ?? t("transfer.chooseAccount")}</ButtonText>
            <SymbolView name="chevron.down" size={Math.round(11 * k)} weight="semibold" tintColor={C.tertiary} />
          </Tap>
          <Text style={styles.legLabel} maxFontSizeMultiplier={2}>{label}</Text>
        </View>
        {/* The amount is the slot's whole width and shrinks to fit it, as on the entry sheet. */}
        <Text style={[styles.amount, side === "to" && amount ? { color: C.green } : null, derived && styles.derived]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.4} maxFontSizeMultiplier={1.2}>
          {amount ? `${sign}${amount}` : "0"} <Text style={styles.cur}>{currency}</Text>
        </Text>
        {currency ? (
          <Text style={styles.balanceText} maxFontSizeMultiplier={2}
            accessibilityLabel={moved ? t("transfer.balanceAfterA11y", { balance: formatMinor(balance, currency), after: formatMinor(after, currency), currency }) : t("transfer.balanceA11y", { balance: formatMinor(balance, currency), currency })}>
            {formatMinor(balance, currency)}
            {moved ? <>{"  →  "}<Text style={{ fontFamily: Fonts.rounded, fontWeight: "600", color: after < 0 ? C.red : C.secondary }}>{formatMinor(after, currency)}</Text></> : null}
            {` ${currency}`}
          </Text>
        ) : null}
      </View>
    </Tap>
  );
}

const styles = themed(() => StyleSheet.create({
  top: { paddingHorizontal: S.lg, paddingTop: S.xl, paddingBottom: S.xs, gap: S.sm },
  title: { ...Type.callout, fontWeight: "400", color: C.secondary, flex: 1 },
  trash: { borderRadius: R.pill, backgroundColor: C.fill, alignItems: "center", justifyContent: "center" },
  headRow: { flexDirection: "row", alignItems: "center", gap: S.sm, paddingHorizontal: S.sm, minHeight: 32 },
  back: { flexDirection: "row", alignItems: "center", gap: 2, backgroundColor: C.fill, borderRadius: R.pill, paddingHorizontal: S.md, minHeight: 28 },
  backText: { ...Type.callout, color: C.tint, fontWeight: "600" },
  card: { backgroundColor: C.card, borderRadius: R.card, overflow: "hidden" },
  leg: { flexDirection: "row", paddingVertical: S.md, paddingRight: S.lg, gap: S.md },
  bar: { width: 4, borderTopRightRadius: R.sm, borderBottomRightRadius: R.sm, backgroundColor: "transparent" },
  legHead: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: S.sm },
  account: { flexDirection: "row", alignItems: "center", gap: S.sm, flexShrink: 1, minHeight: 28 },
  accIcon: { alignItems: "center", justifyContent: "center" },
  accName: { ...Type.callout, color: C.label, flexShrink: 1 },
  legLabel: { ...Type.footnote, color: C.tertiary, flexGrow: 1, textAlign: "right" },
  amount: { fontFamily: Fonts.rounded, fontSize: 30, fontWeight: "700", color: C.label, fontVariant: ["tabular-nums"] },
  derived: { opacity: 0.55 },
  cur: { ...Type.callout, color: C.secondary },
  balanceText: { ...Type.footnote, color: C.tertiary, fontVariant: ["tabular-nums"] },
  divider: { flexDirection: "row", alignItems: "center", paddingHorizontal: S.lg, gap: S.sm },
  rule: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: C.separator },
  swap: { borderRadius: R.pill, backgroundColor: C.fill, alignItems: "center", justifyContent: "center" },
  swapGhost: { alignItems: "center", justifyContent: "center" },
  rate: { backgroundColor: C.card, borderRadius: R.card, paddingVertical: S.sm, paddingHorizontal: S.lg, borderWidth: 2, borderColor: "transparent", minHeight: 44 },
  rateActive: { borderColor: C.tint },
  rateHead: { flexDirection: "row", alignItems: "center", gap: S.sm, justifyContent: "space-between" },
  market: { flexShrink: 0, flexDirection: "row", alignItems: "center", gap: S.xs, backgroundColor: C.fill, borderRadius: R.pill, paddingHorizontal: S.md, paddingVertical: S.xs, minHeight: 32 },
  marketText: { ...Type.footnote, color: C.tint, fontWeight: "600", fontVariant: ["tabular-nums"] },
  rateLabel: { ...Type.footnote, color: C.tertiary, flexShrink: 1 },
  rateValue: { ...Type.headline, color: C.label, fontVariant: ["tabular-nums"] },
  hint: { ...Type.footnote, color: C.secondary, paddingHorizontal: S.sm },
  waiting: { opacity: 0.35 },
}));
