import { useCallback, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { ActionSheetIOS, Alert } from "@/kit/Dialog";
import { router, useLocalSearchParams } from "expo-router";
import { createDebt, debtPaid, formatMinor, getRow, remove, save, settleDebt, settleIfPaid, toMinor, fromMinor, trimNumber, DEFAULT_DEBT_NOTIFY_TIME, type Debt, type DebtDirection } from "@kopiyka/core";
import { db } from "@/db";
import { mutate, useQuery } from "@/store";
import { newPickKey, usePickResult } from "@/store/pick";
import { Keypad, CalcLine, ConfirmBar, evalPartial } from "@/components/Keypad";
import { Chip, ChipRow, DeleteRow, Segmented, SheetFrame, Subtle, Title } from "@/components/ui";
import { C, S, themed, Fonts } from "@/constants/theme";
import { humanDayTime, localIso, todayLocal } from "@/lib/dates";
import { getBaseCurrency } from "@/lib/rates";
import { useDirty, useDiscardGuard } from "@/lib/discard";
import { t } from "@/i18n";
import { CaretDrag } from "@/components/CaretDrag";
import { TypedAmount } from "@/components/TypedAmount";
import { acctName, catNameById } from "@/lib/names";
import { useSheetFit } from "@/lib/sheetFit";

type Mode = "owes" | "owe" | "between";
const modes = (): { value: Mode; label: string }[] => [
  { value: "owes", label: t("debt.direction.owedToMe") },
  { value: "owe", label: t("debt.direction.iOwe") },
  { value: "between", label: t("debt.direction.between") },
];

export default function DebtEdit() {
  const params = useLocalSearchParams<{ id: string; mode?: Mode; person?: string }>();
  const { id } = params;
  const existing = id === "new" ? null : getRow(db, "debts", id) ?? null;
  const [mode, setMode] = useState<Mode>(existing ? (existing.other_id ? "between" : existing.direction === "owed_to_me" ? "owes" : "owe") : params.mode ?? "owes");
  const [personId, setPersonId] = useState<string | null>(existing?.person_id ?? params.person ?? null);
  const [otherId, setOtherId] = useState<string | null>(existing?.other_id ?? null);
  const direction: DebtDirection = mode === "owe" ? "i_owe" : "owed_to_me";
  const [currency, setCurrency] = useState(existing?.currency ?? getBaseCurrency());
  const [expr, setExpr] = useState(existing ? trimNumber(fromMinor(existing.amount_minor, existing.currency)) : "");
  const [whole, setWhole] = useState(false);
  const [accountId, setAccountId] = useState<string | null>(existing?.account_id ?? null);
  const [categoryId, setCategoryId] = useState<string | null>(existing?.category_id ?? null);
  const [dueDate, setDueDate] = useState<string | null>(existing?.due_date ?? null);
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [notify, setNotify] = useState(existing ? existing.notify === 1 : true);
  const [notifyTime, setNotifyTime] = useState(existing?.notify_time || DEFAULT_DEBT_NOTIFY_TIME);
  const names = useQuery((d) => new Map(d.all<{ id: string; name: string }>(`SELECT id, name FROM people WHERE deleted=0`).map((p) => [p.id, p.name])), []);
  const person = (personId ? names.get(personId) : null) ?? existing?.person ?? "";
  const other = otherId ? names.get(otherId) ?? "" : "";
  const between = mode === "between";
  const exit = useDiscardGuard(useDirty([personId, otherId, mode, currency, expr, accountId, categoryId, dueDate, notes, notify, notifyTime]));
  const leave = useCallback(() => exit(() => router.back()), [exit]);
  const account = useQuery((d) => (accountId ? getRow(d, "accounts", accountId) : null), [accountId]);
  const paid = useQuery((d) => (existing ? debtPaid(d, existing) : 0), [existing?.id]);
  const keys = useMemo(() => ({ person: newPickKey("dperson"), other: newPickKey("dother"), cat: newPickKey("dcat"), currency: newPickKey("dcur"), account: newPickKey("dacc"), date: newPickKey("ddate"), time: newPickKey("dtime"), notes: newPickKey("dnotes") }), []);
  usePickResult<string[]>(keys.person, (ids: string[]) => { if (ids[0]) setPersonId(ids[0]); });
  usePickResult<string[]>(keys.other, (ids: string[]) => { if (ids[0]) setOtherId(ids[0]); });
  usePickResult<string | null>(keys.cat, setCategoryId);
  usePickResult<string>(keys.currency, setCurrency);
  usePickResult<string>(keys.account, setAccountId);
  usePickResult<string>(keys.date, (v: string) => { setDueDate(v); if (!dueDate) setNotify(true); });
  usePickResult<string>(keys.time, setNotifyTime);
  usePickResult<string>(keys.notes, setNotes);

  const value = evalPartial(expr);
  const amountMinor = toMinor(value ?? 0, currency);
  const valid = !!personId && amountMinor > 0 && (!between || (!!otherId && otherId !== personId));
  const number = value !== null ? formatMinor(toMinor(value, currency), currency) : "0";
  const shown = `${number} ${currency}`;
  const heroTitle = between ? (person && other ? t("debt.summary.between", { debtor: person, creditor: other }) : t("debt.direction.between")) : person || (mode === "owes" ? t("debt.lent") : t("debt.borrowed"));
  const category = catNameById(categoryId);
  const summary = between ? null : [
    mode === "owes" ? t("debt.summary.owesYou") : t("debt.summary.youOwe"),
    dueDate ? t("debt.summary.due", { date: humanDayTime(dueDate) }) : t("debt.summary.noDue"),
    ...(dueDate && notify ? [t("debt.summary.reminder", { time: notifyTime })] : []),
    ...(mode === "owe" && category ? [t("debt.summary.countsAs", { category })] : []),
  ].join(" · ");

  const commit = () => {
    if (!valid) return;
    mutate((d) => {
      const base = {
        person: person.trim(), person_id: personId, other_id: between ? otherId : null, direction, amount_minor: amountMinor, currency,
        account_id: between ? null : accountId, category_id: mode === "owe" ? categoryId : null, due_date: between ? null : dueDate,
        notes: notes.trim() || null, notify: !between && dueDate && notify ? 1 : 0, notify_time: notifyTime,
      } as const;
      if (existing) { save(d, "debts", { ...existing, ...base } as Debt); settleIfPaid(d, existing.id, todayLocal()); }
      else createDebt(d, { ...base, opened_date: todayLocal() });
    });
    leave();
  };

  const markPaid = () => {
    if (!existing) return;
    const settle = (writeTransaction: boolean) => { mutate((d) => settleDebt(d, existing.id, { day: todayLocal(), dateIso: localIso(), writeTransaction })); leave(); };
    if (existing.account_id && !existing.other_id) {
      Alert.alert(t("debt.paid.title"), t("debt.paid.body"), [
        { text: t("common.cancel"), style: "cancel" },
        { text: t("debt.paid.only"), onPress: () => settle(false) },
        { text: t("debt.paid.record"), onPress: () => settle(true) },
      ]);
    } else settle(false);
  };
  const reopen = () => {
    if (!existing) return;
    const go = () => { mutate((d) => save(d, "debts", { ...existing, settled_date: null } as Debt)); leave(); };
    if (!existing.transaction_id) { go(); return; }
    Alert.alert(t("debt.reopen.title"), t("debt.reopen.body"), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("debt.reopen.confirm"), onPress: go },
    ]);
  };
  const del = () => existing && Alert.alert(t("debt.delete.title"), t("debt.delete.body"), [
    { text: t("common.cancel"), style: "cancel" },
    { text: t("common.delete"), style: "destructive", onPress: () => { mutate((d) => remove(d, "debts", existing.id)); leave(); } },
  ]);

  const sheetFit = useSheetFit();
  const pickDate = () => router.push({ pathname: "/pick/date", params: { key: keys.date, selected: dueDate ?? todayLocal() } });
  const pickAccount = () => router.push({ pathname: "/pick/account", params: { key: keys.account, selected: accountId ?? "" } });
  const menu = (acts: { label: string; run: () => void; destructive?: boolean }[]) => ActionSheetIOS.showActionSheetWithOptions(
    { options: [...acts.map((a) => a.label), t("common.cancel")], cancelButtonIndex: acts.length, destructiveButtonIndex: acts.some((a) => a.destructive) ? acts.findIndex((a) => a.destructive) : undefined },
    (i) => { if (i < acts.length) acts[i]!.run(); });
  const dueMenu = () => (!dueDate ? pickDate() : menu([
    { label: t("debt.dueMenu.change"), run: pickDate },
    notify ? { label: t("debt.dueMenu.remindOff"), run: () => setNotify(false) } : { label: t("debt.dueMenu.remindOn"), run: () => setNotify(true) },
    ...(notify ? [{ label: t("debt.dueMenu.time"), run: () => router.push({ pathname: "/pick/time", params: { key: keys.time, selected: notifyTime } }) }] : []),
    { label: t("debt.dueMenu.remove"), run: () => setDueDate(null), destructive: true },
  ]));
  const accountMenu = () => (!account ? pickAccount() : menu([
    { label: t("debt.accountMenu.change"), run: pickAccount },
    { label: t("debt.accountMenu.remove"), run: () => setAccountId(null), destructive: true },
  ]));

  return (
    <SheetFrame onHeight={sheetFit.onHeight}
      top={
        <View style={styles.top}>
          <Title>{heroTitle}</Title>
          <CaretDrag expr={expr} onExpr={setExpr} whole={whole} onWhole={setWhole}>
          <Text style={[styles.amount, between ? null : mode === "owes" ? { color: C.green } : { color: C.red }]} numberOfLines={1} adjustsFontSizeToFit accessibilityLabel={t("debt.amountA11y", { amount: shown })}><TypedAmount shown={number} expr={expr} size={34} wholeOnly={whole} /> {currency}</Text>
          </CaretDrag>
          <CalcLine expr={expr} style={{ textAlign: "left" }} />
          {summary ? <Subtle>{summary}</Subtle> : null}
          {existing && paid > 0 ? <Subtle>{t("debt.paidSoFar", { paid: `${formatMinor(paid, existing.currency)} ${existing.currency}`, left: `${formatMinor(Math.max(0, existing.amount_minor - paid), existing.currency)} ${existing.currency}` })}</Subtle> : null}
        </View>
      }
      bottom={
        <>
          {existing ? null : <View style={{ paddingHorizontal: S.md }}><Segmented value={mode} onChange={setMode} options={modes()} /></View>}
          <ChipRow>
            <Chip icon="person" label={person || (between ? t("debt.whoOwes") : t("debt.who"))} active={!!personId} onPress={() => router.push({ pathname: "/pick/people", params: { key: keys.person, single: "1", title: between ? t("debt.whoOwes") : t("debt.who"), selected: personId ?? "" } })} />
            {between ? <Chip icon="arrow.right" label={other || t("debt.toWhom")} active={!!otherId} onPress={() => router.push({ pathname: "/pick/people", params: { key: keys.other, single: "1", title: t("debt.toWhom"), selected: otherId ?? "", except: personId ?? "" } })} /> : null}
            <Chip icon="coloncurrencysign.circle" label={currency} active onPress={() => router.push({ pathname: "/pick/currency", params: { key: keys.currency, selected: currency } })} />
            {between ? null : <Chip icon={dueDate ? (notify ? "bell.fill" : "calendar") : "calendar"} label={dueDate ? (notify ? `${humanDayTime(dueDate)} · ${notifyTime}` : humanDayTime(dueDate)) : t("debt.noDueDate")} active={!!dueDate} onPress={dueMenu} />}
          </ChipRow>
          <ChipRow>
            {mode === "owe" ? <Chip icon="folder" label={category ?? t("debt.category")} active={!!category} onPress={() => router.push({ pathname: "/pick/category", params: { key: keys.cat, kind: "expense", selected: categoryId ?? "" } })} /> : null}
            {between ? null : <Chip icon="creditcard" label={acctName(account) ?? t("debt.account")} active={!!account} onPress={accountMenu} />}
            <Chip icon="note.text" label={notes.split("\n")[0] || t("debt.notes")} active={!!notes} onPress={() => router.push({ pathname: "/pick/text", params: { key: keys.notes, title: t("debt.notes"), value: notes, multiline: "1" } })} />
          </ChipRow>
          <Keypad keyHeight={sheetFit.keyHeight} value={expr} onChange={setExpr} whole={whole} onWholeChange={setWhole} allowSign={!between && !existing} onToggleSign={between || existing ? undefined : () => setMode((m) => (m === "owes" ? "owe" : "owes"))} />
          <ConfirmBar amount={shown} label={valid ? (existing ? t("debt.confirm.save") : t("debt.confirm.add")) : personId && (!between || otherId) ? t("debt.confirm.amount") : t("debt.confirm.who")} onPress={commit} disabled={!valid} color={mode === "owes" ? (C.green as unknown as string) : undefined} />
          {existing && !existing.settled_date ? <DeleteRow icon="checkmark.circle" label={t("debt.paid.row")} onPress={markPaid} /> : null}
          {existing?.settled_date ? (
            <>
              <Subtle style={{ textAlign: "center" }}>{t("debt.paidBack", { date: humanDayTime(existing.settled_date) })}</Subtle>
              <DeleteRow icon="arrow.uturn.backward" label={t("debt.reopen.confirm")} onPress={reopen} />
            </>
          ) : null}
          {existing ? <DeleteRow label={t("debt.delete.row")} onPress={del} /> : null}
        </>
      }
    />
  );
}

const styles = themed(() => StyleSheet.create({
  top: { paddingHorizontal: S.xl, paddingTop: S.xl, paddingBottom: S.md, gap: 4 },
  amount: { fontFamily: Fonts.rounded, fontSize: 34, fontWeight: "700", color: C.label, fontVariant: ["tabular-nums"] },
}));
