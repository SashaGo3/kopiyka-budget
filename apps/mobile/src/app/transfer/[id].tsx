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
import { TransferOrigin } from "@/components/TransferOrigin";
import { dayLabel, dayWithNow, localIso, timeLabel, todayLocal, withTime } from "@/lib/dates";
import { useDirty, useDiscardGuard } from "@/lib/discard";
import { t } from "@/i18n";
import { CaretDrag, justDragged } from "@/components/CaretDrag";
import { TypedAmount } from "@/components/TypedAmount";
import { dismissSettledPaymentNotices } from "@/lib/notifications";
import { acctName } from "@/lib/names";
import { useSheetFit } from "@/lib/sheetFit";

type TransferPair = { from: string; to: string };
type Params = { id: string; from?: string; to?: string; amount?: string; stacked?: string;
  convert?: string; note?: string; date?: string; tags?: string };
type Exprs = Record<TransferField, string>;

export default function TransferSheet() {
  const p = useLocalSearchParams<Params>();
  const stacked = p.stacked === "1";
  const isNew = p.id === "new";
  const legs = useMemo(() => (isNew ? [] : listRows(db, "transactions", "deleted=0 AND transfer_id=?", [p.id])), [isNew, p.id]);
  const outLeg = legs.find((l) => l.amount_minor < 0) ?? legs[0], inLeg = legs.find((l) => l !== outLeg);
  const wasPending = legs.some((l) => l.pending === 1);
  useEffect(() => { if (!isNew) void dismissSettledPaymentNotices(p.id); }, [isNew, p.id]);
  const source = useMemo(() => (isNew && p.convert ? getRow(db, "transactions", p.convert) ?? null : null), [isNew, p.convert]);
  const sourceSide: Side = source && source.amount_minor > 0 ? "to" : "from";

  const legAccounts = [outLeg?.account_id ?? "", inLeg?.account_id ?? ""];
  const accounts = useQuery((d) => listRows(d, "accounts", "deleted=0 AND (archived=0 OR id IN (?, ?))", legAccounts, "sort, name"), legAccounts);

  const counter = useMemo(() => {
    if (!source) return null;
    const own = getRow(db, "accounts", source.account_id)?.currency;
    if (source.entered_amount_minor && source.entered_currency && source.entered_currency !== own) return { minor: Math.abs(source.entered_amount_minor), currency: source.entered_currency, exchange: false };
    const fx = readBankRef(source.bank_ref)?.fx;
    return fx ? { ...fx, exchange: true } : null;
  }, [source]);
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

  const counted = source ? [...legs, source] : legs;
  const balances = useQuery((d) => ({
    from: fromId ? accountBalanceMinor(d, fromId) - counted.filter((l) => l.account_id === fromId).reduce((a, l) => a + l.amount_minor, 0) : 0,
    to: toId ? accountBalanceMinor(d, toId) - counted.filter((l) => l.account_id === toId).reduce((a, l) => a + l.amount_minor, 0) : 0,
  }), [fromId, toId, counted.length]);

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
  const [typed, setTyped] = useState<TransferField[]>(() => [sourceSide, sourceSide === "from" ? "to" as const : "from" as const].filter((f) => exprs[f] !== ""));
  const [wholeFor, setWholeFor] = useState<TransferField | null>(null);
  const [active, setActive] = useState<TransferField>(() => (isNew && source ? (sourceSide === "from" ? "to" : "from") : "from"));
  const [fresh, setFresh] = useState(true);

  const [date, setDate] = useState(outLeg?.date ?? p.date ?? localIso());
  const note = outLeg?.notes ?? p.note ?? "";
  const [tagIds, setTagIds] = useState<string[]>(() => outLeg ? jsonIds(outLeg.tag_ids) : p.tags ? p.tags.split(",").filter(Boolean) : []);
  const exit = useDiscardGuard(useDirty([fromId, toId, exprs.from, exprs.to, exprs.rate, date, tagIds]));
  const tags = useQuery((d) => listRows(d, "tags", "deleted=0").filter((x) => tagIds.includes(x.id)), [tagIds.join(",")]);

  const keys = useMemo(() => ({ pair: newPickKey("pair"), date: newPickKey("date"), time: newPickKey("ttime"), tags: newPickKey("ttags") }), []);
  usePickResult<string[]>(keys.tags, useCallback((v: string[]) => setTagIds(v), []));
  const saved = !!outLeg;
  usePickResult<string>(keys.date, useCallback((day: string) => setDate((d) => (day === d.slice(0, 10) ? d : saved ? withTime(day, timeLabel(d)) : day === todayLocal() ? localIso() : dayWithNow(day))), [saved]));
  usePickResult<string>(keys.time, useCallback((hhmm: string) => setDate((d) => withTime(d, hhmm)), []));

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
  const asked = useRef(false);
  useEffect(() => {
    if (!isNew || asked.current || (fromId && toId)) return;
    const timer = setTimeout(() => { asked.current = true; pickPair(!fromId ? "from" : "to"); }, 350);
    return () => clearTimeout(timer);
  }, [isNew]); // eslint-disable-line react-hooks/exhaustive-deps

  const shownExpr = (f: TransferField): string => {
    const v = f === "from" ? fromValue : f === "to" ? toValue : figures.rate;
    if (v === null) return "";
    return f === "rate" ? String(Number(v.toFixed(6))) : String(Math.round(v * 100) / 100);
  };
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
  const followMarket = () => {
    const keep = [...typed].reverse().find((f) => f !== "rate");
    setTyped(keep ? [keep] : []);
    setExprs((e) => ({ ...e, rate: "" }));
    if (active !== keep) setActive(keep ?? "from");
    setFresh(true);
  };
  const swap = () => {
    setFromId(toId); setToId(fromId);
    setExprs((e) => ({ from: e.to, to: e.from, rate: e.rate && Number(e.rate) ? String(Number((1 / Number(e.rate)).toFixed(6))) : "" }));
    setTyped((cur) => cur.map((f) => (f === "from" ? "to" : f === "to" ? "from" : f)));
    setActive((s) => (s === "from" ? "to" : s === "to" ? "from" : s));
  };
  usePickResult<TransferPair>(keys.pair, useCallback((v: TransferPair) => {
    if (v.from === toId && v.to === fromId) { swap(); return; }
    setFromId(v.from); setToId(v.to);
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

  const rateText = cross && figures.rate ? (figures.rate >= 1
    ? t("transfer.rate.line", { from: from.currency, to: to.currency, rate: decimal(figures.rate, 4) })
    : t("transfer.rate.line", { from: to.currency, to: from.currency, rate: decimal(1 / figures.rate, 4) })) : null;
  const rateSource = figures.rateFrom === "typed" ? t("transfer.rate.source.typed") : figures.rateFrom === "implied" ? t("transfer.rate.source.implied")
    : figures.rateFrom === "market" ? (fetched?.rate?.stale ? t("transfer.rate.source.cached") : t("transfer.rate.source.ecb")) : null;
  const offMarket = cross && !!market && figures.rateFrom !== "market" && figures.rateFrom !== null && Math.abs((figures.rate ?? 0) - market) / market > 0.00005;
  const gap = ready && !cross && fromValue !== null && toValue !== null && lead.has("from") && lead.has("to") ? toMinor(toValue, to.currency) - toMinor(fromValue, from.currency) : 0;
  const hint = same ? t("transfer.sameAccount") : !ready ? (!from ? t("transfer.chooseFrom") : t("transfer.chooseTo"))
    : gap ? t(gap < 0 ? "transfer.difference" : "transfer.differenceMore", { amount: formatMinor(Math.abs(gap), from.currency), currency: from.currency })
    : cross && !figures.rate ? (rateDone ? t("transfer.rate.none") : t("transfer.rate.fetching")) : null;

  const extra = active === "rate"
    ? { label: t("transfer.editAmount"), icon: "arrow.uturn.backward" as const, active: true, onPress: () => activate("from") }
    : { label: active === "from" ? t("transfer.editReceiving") : t("transfer.editSending"), icon: "arrow.up.arrow.down" as const, active: active === "to", onPress: () => activate(active === "from" ? "to" : "from") };

  const sheetFit = useSheetFit();
  const calc = exprs[active];
  const k = useTextScale(2), pill = useTextScale(1.5);
  return (
    <SheetFrame onHeight={sheetFit.onHeight}
      top={
        <View style={styles.top}>
          <View style={styles.headRow}>
            <Text style={styles.title} maxFontSizeMultiplier={2}>{wasPending ? t("transfer.reviewTitle") : t("transfer.title")}</Text>
            {legs.length ? <Tap onPress={del} hitSlop={10} style={[styles.trash, { width: 32 * k, height: 32 * k }]} accessibilityRole="button" accessibilityLabel={t("transfer.delete")}><SymbolView name="trash" size={Math.round(15 * k)} tintColor={C.red} /></Tap> : null}
            {stacked ? <Tap onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel={t("transfer.backA11y")} style={styles.back}><SymbolView name="chevron.left" size={13} tintColor={C.tint} /><ButtonText style={styles.backText} maxFontSizeMultiplier={1.3}>{t("common.back")}</ButtonText></Tap> : null}
          </View>
          {legs.length && p.id ? <TransferOrigin transferId={p.id} onSeparated={() => exit(() => router.back())} /> : null}
          <View style={styles.card}>
            <Leg side="from" account={from} label={t("transfer.sent")} amount={fromShown} expr={exprs.from} whole={wholeFor === "from"} onWhole={(w) => setWholeFor(w ? "from" : null)} onExpr={(next) => onKey(next)} active={ready && active === "from"} derived={derived("from")}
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
            <Leg side="to" account={to} label={t("transfer.received")} amount={toShown} expr={exprs.to} whole={wholeFor === "to"} onWhole={(w) => setWholeFor(w ? "to" : null)} onExpr={(next) => onKey(next)} active={ready && active === "to"} derived={derived("to")}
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
                  <Tap onPress={followMarket} hitSlop={8} style={styles.market} accessibilityRole="button" accessibilityLabel={`${t("transfer.useMarket")}, ${decimal(market, 4)}`}>
                    <SymbolView name="arrow.triangle.2.circlepath" size={Math.round(12 * pill)} tintColor={C.tint} />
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
            <Chip icon="clock" label={timeLabel(date)} onPress={() => router.push({ pathname: "/pick/time", params: { key: keys.time, selected: timeLabel(date) } })} a11yLabel={t("transfer.timeA11y", { time: timeLabel(date) })} />
            <Chip icon="number" label={tags.length ? tags.map((x) => `#${x.name}`).join(" ") : t("transfer.tags")} active={tags.length > 0} onPress={() => router.push({ pathname: "/pick/tags", params: { key: keys.tags, selected: tagIds.join(",") } })} />
            {ready && !cross && gap ? <Chip icon="arrow.triangle.2.circlepath" label={t("transfer.sameAmount")} onPress={followMarket} /> : null}
          </ChipRow>
          <View pointerEvents={ready ? "auto" : "none"} style={ready ? null : styles.waiting} accessibilityElementsHidden={!ready} importantForAccessibility={ready ? "auto" : "no-hide-descendants"}>
            <Keypad keyHeight={sheetFit.keyHeight} value={exprs[active]} onChange={onKey} whole={wholeFor === active} onWholeChange={(w) => setWholeFor(w ? active : null)} allowSign={false} extra={extra}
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

function Leg({ side, account, label, amount, expr, whole, onWhole, onExpr, active, derived, onPress, onPickAccount, balance, after }: {
  side: Side; account?: Account; label: string; amount: string | null; expr: string; whole: boolean; onWhole: (whole: boolean) => void; onExpr: (next: string) => void; active: boolean; derived: boolean;
  onPress: () => void; onPickAccount: () => void; balance: number; after: number | null;
}) {
  const currency = account?.currency ?? "";
  const name = account ? acctName(account) : undefined;
  const moved = after !== null && after !== balance;
  const sign = side === "from" ? "−" : "+";
  const amountText = (
    <Text style={[styles.amount, side === "to" && amount ? { color: C.green } : null, derived && styles.derived]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.4} maxFontSizeMultiplier={1.2}>
      {amount ? sign : ""}<TypedAmount shown={amount || "0"} expr={active ? expr : ""} caret={active} size={30} wholeOnly={active && whole} /> <Text style={styles.cur}>{currency}</Text>
    </Text>
  );
  const k = useTextScale(2);
  return (
    <Tap onPress={() => { if (!justDragged()) onPress(); }} style={styles.leg} accessibilityRole="button" accessibilityState={{ selected: active }}
      accessibilityActions={[{ name: "activate" }, { name: "pick", label: t("transfer.pickA11y", { role: side === "from" ? t("transfer.from") : t("transfer.to"), account: name ?? t("transfer.chooseAccount") }) }]}
      onAccessibilityAction={(e) => (e.nativeEvent.actionName === "pick" ? onPickAccount() : onPress())}
      accessibilityLabel={t("transfer.legA11y", { role: label, account: name ?? t("transfer.noAccount"), amount: amount ?? "0", currency })}>
      <View style={[styles.bar, active && { backgroundColor: C.tintFill }]} />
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
        {active ? (
          <CaretDrag expr={expr} onExpr={onExpr} whole={whole} onWhole={onWhole}>{amountText}</CaretDrag>
        ) : amountText}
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
