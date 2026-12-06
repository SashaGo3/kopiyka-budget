import { useCallback, useMemo, useState } from "react";
import { newPickKey, usePickResult } from "@/store/pick";
import { StyleSheet, Text, View } from "react-native";
import { ActionSheetIOS, Alert } from "@/kit/Dialog";
import { SymbolView } from "expo-symbols";
import Reanimated, { FadeIn } from "react-native-reanimated";
import { router, useLocalSearchParams } from "expo-router";
import { DEFAULT_ACCOUNT_GROUP, accountBalanceMinor, accountNumbers, createAccount, depositOf, numberFormat, depositToStore, formatMinor, getRow, remove, save, toMinor, fromMinor, type Account, type AccountType } from "@kopiyka/core";
import { humanDayTime } from "@/lib/dates";
import { db } from "@/db";
import { mutate } from "@/store";
import { Keypad, CalcLine, ConfirmBar, evalPartial } from "@/components/Keypad";
import { Chip, SheetFrame, Subtle, Tap, Title, ChipRow, DeleteRow, accountIcon } from "@/components/ui";
import { C, R, S, themed, Fonts } from "@/constants/theme";
import { currencyName } from "@/lib/currencies";
import { getCurrentAccount, setCurrentAccount } from "@/lib/settings";
import { getBaseCurrency } from "@/lib/rates";
import { useDirty, useDiscardGuard } from "@/lib/discard";
import { t } from "@/i18n";
import { CaretDrag } from "@/components/CaretDrag";
import { TypedAmount } from "@/components/TypedAmount";
import { acctName, groupName } from "@/lib/names";
import { useSheetFit } from "@/lib/sheetFit";

const TYPES: AccountType[] = ["bank", "cash", "card", "savings", "deposit", "investment", "other"];
const typeLabel = (v: AccountType) => t(`account.type.${v}`);

export default function AccountEdit() {
  const { id, type: typeParam } = useLocalSearchParams<{ id: string; type?: string }>();
  const existing = id === "new" ? null : getRow(db, "accounts", id) ?? null;
  const shownName = existing ? acctName(existing) : null;
  const [name, setName] = useState(shownName ?? "");
  const [currency, setCurrency] = useState(existing?.currency ?? getBaseCurrency());
  const [type, setType] = useState<AccountType>(existing?.type ?? ((TYPES as string[]).includes(typeParam ?? "") ? typeParam as AccountType : "bank"));
  const terms = depositOf(existing);
  const [rate, setRate] = useState<number | null>(terms?.rate_pct ?? null);
  const [ends, setEnds] = useState<string | null>(terms?.ends ?? null);
  const [group, setGroup] = useState(existing?.group_name || DEFAULT_ACCOUNT_GROUP);
  const balanceNow = useMemo(() => (existing ? accountBalanceMinor(db, existing.id) : 0), [existing?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [whole, setWhole] = useState(false);
  const [amount, setAmount] = useState(existing ? String(fromMinor(balanceNow, existing.currency)).replace("-", "−") : "");
  const [untouched, setUntouched] = useState(!!existing);
  const [numbers, setNumbers] = useState<string[]>(existing ? accountNumbers(existing) : []);
  const keys = useMemo(() => ({ name: newPickKey("aname"), group: newPickKey("agroup"), currency: newPickKey("acur"), numbers: newPickKey("anum"), type: newPickKey("atype"), rate: newPickKey("arate"), ends: newPickKey("aends") }), []);
  usePickResult<string>(keys.rate, useCallback((v: string) => {
    const n = Number(v.replace(",", ".").replace(/[^0-9.]/g, ""));
    setRate(v.trim() && Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 100) / 100 : null);
  }, []));
  usePickResult<string>(keys.ends, useCallback((v: string) => setEnds(v || null), []));
  usePickResult<string>(keys.type, useCallback((v: string) => { if ((TYPES as string[]).includes(v)) setType(v as AccountType); }, []));
  usePickResult<string>(keys.numbers, useCallback((v: string) => setNumbers(parseNumbers(v)), []));
  usePickResult<string>(keys.currency, useCallback((v: string) => setCurrency(v), []));
  usePickResult<string>(keys.name, useCallback((v: string) => setName(v), []));
  usePickResult<string>(keys.group, useCallback((v: string) => setGroup(v), []));
  const [inNet, setInNet] = useState(existing ? existing.include_in_net_worth === 1 : true);
  const [current, setCurrent] = useState(!!existing && getCurrentAccount() === existing.id);
  const [more, setMore] = useState(() => !!existing && (accountNumbers(existing).length > 0 || existing.include_in_net_worth !== 1 || getCurrentAccount() === existing.id || (!!existing.group_name && existing.group_name !== DEFAULT_ACCOUNT_GROUP)));
  const exit = useDiscardGuard(useDirty([name, currency, type, group, amount, inNet, current, numbers, rate, ends]));
  const leave = useCallback(() => exit(() => router.back()), [exit]);
  const partial = evalPartial(amount);
  const value = partial ?? 0;
  const valid = name.trim().length > 0;
  const nameToSave = () => (existing && name.trim() === shownName?.trim() ? existing.name : name.trim());

  const onKeypad = (next: string) => {
    if (untouched) {
      setUntouched(false);
      const typed = next.length === amount.length + 1 && next.startsWith(amount) ? next.slice(-1) : null;
      if (typed && /[0-9.]/.test(typed)) { setAmount(typed === "." ? "0." : typed); return; }
    }
    setAmount(next);
  };
  const toggleSign = () => { setUntouched(false); setAmount((o) => (o.startsWith("−") ? o.slice(1) : "−" + o)); };

  const commit = () => {
    if (!valid) return;
    const saved = mutate((d) => {
      const opening = existing ? existing.opening_balance_minor + (toMinor(value, currency) - balanceNow) : toMinor(value, currency);
      const base = { name: nameToSave(), currency, type, group_name: group.trim() || DEFAULT_ACCOUNT_GROUP, opening_balance_minor: opening, include_in_net_worth: inNet ? 1 : 0, numbers: JSON.stringify(numbers),
        deposit: type === "deposit" ? depositToStore({ rate_pct: rate ?? 0, ends, ...(terms?.remind_days !== undefined ? { remind_days: terms.remind_days } : {}) }) : null } as const;
      return existing ? save(d, "accounts", { ...existing, ...base } as Account) : createAccount(d, base);
    });
    if (current) setCurrentAccount(saved.id); else if (getCurrentAccount() === saved.id) setCurrentAccount("");
    leave();
  };
  const txCount = useMemo(() => (existing ? db.get<{ n: number }>("SELECT COUNT(*) AS n FROM transactions WHERE deleted=0 AND account_id=?", [existing.id])?.n ?? 0 : 0), [existing?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const setArchived = (on: boolean) => {
    if (!existing) return;
    mutate((d) => save(d, "accounts", { ...existing, archived: on ? 1 : 0 } as Account));
    if (on && getCurrentAccount() === existing.id) setCurrentAccount("");
    leave();
  };
  const archive = () => existing && Alert.alert(t("account.archive.title"), t("account.archive.body", { count: txCount }), [
    { text: t("common.cancel"), style: "cancel" },
    { text: t("account.archive.confirm"), style: "destructive", onPress: () => setArchived(true) },
  ]);
  const del = () => existing && Alert.alert(t("account.delete.title"), t("account.delete.body"), [
    { text: t("common.cancel"), style: "cancel" },
    { text: t("common.delete"), style: "destructive", onPress: () => { mutate((d) => remove(d, "accounts", existing.id)); exit(() => router.dismissAll()); } },
  ]);
  const pickName = () => router.push({ pathname: "/pick/text", params: { key: keys.name, title: t("account.nameTitle"), value: name } });
  const number = partial !== null ? formatMinor(toMinor(partial, currency), currency) : amount.startsWith("−") ? "−0" : "0";
  const shown = `${number} ${currency}`;
  const changed = existing ? toMinor(value, currency) !== balanceNow : false;

  const sheetFit = useSheetFit(ACCOUNT_SPARE);
  const moreActions = () => {
    if (!existing) return;
    const acts = [
      { label: existing.archived ? t("account.unarchive") : t("account.archive.row"), run: () => (existing.archived ? setArchived(false) : archive()) },
      ...(txCount === 0 ? [{ label: t("account.delete.row"), run: del }] : []),
    ];
    ActionSheetIOS.showActionSheetWithOptions({ options: [...acts.map((a) => a.label), t("common.cancel")], cancelButtonIndex: acts.length, destructiveButtonIndex: txCount === 0 ? acts.length - 1 : undefined },
      (i) => { if (i < acts.length) acts[i]!.run(); });
  };
  return (
    <SheetFrame onHeight={sheetFit.onHeight}
      top={
        <View style={styles.top}>
          {existing && sheetFit.tight ? <Tap onPress={moreActions} hitSlop={10} style={styles.corner} accessibilityRole="button" accessibilityLabel={t("account.moreA11y")}><SymbolView name="archivebox" size={16} tintColor={C.red} /></Tap> : null}
          <Tap onPress={pickName} style={styles.nameRow} accessibilityRole="button" accessibilityLabel={name ? t("account.renameA11y", { name }) : t("account.namePlaceholder")}>
            {name ? <Title>{name}</Title> : <Title style={{ color: C.tertiary }}>{t("account.namePlaceholder")}</Title>}
            <SymbolView name="pencil" size={15} tintColor={C.tertiary} />
          </Tap>
          <Text style={styles.balanceLabel}>{existing ? t("account.balanceNow") : t("account.openingBalance")}</Text>
          <CaretDrag expr={amount} onExpr={onKeypad} whole={whole} onWhole={setWhole}>
          <Text style={[styles.balance, untouched && { color: C.tint }]} numberOfLines={1} adjustsFontSizeToFit accessibilityLabel={existing ? t("account.balanceA11y", { amount: shown }) : t("account.openingA11y", { amount: shown })}><TypedAmount shown={number} expr={amount} size={34} wholeOnly={whole} /> {currency}</Text>
          </CaretDrag>
          <CalcLine expr={amount} style={{ textAlign: "left" }} />
          {sheetFit.tight && existing && !changed ? null : <Subtle>
            {existing
              ? changed ? t("account.openingBecomes", { amount: `${formatMinor(existing.opening_balance_minor + (toMinor(value, currency) - balanceNow), currency)} ${currency}` }) : untouched ? t("account.typeToReplace") : t("account.openingIs", { amount: `${formatMinor(existing.opening_balance_minor, currency)} ${currency}` })
              : `${group ? `${groupName(group)} · ` : ""}${typeLabel(type)}`}
          </Subtle>}
        </View>
      }
      bottom={
        <>
          <ChipRow>
            <Chip compact icon="coloncurrencysign.circle" label={`${currency} · ${currencyName(currency)}`} active onPress={() => router.push({ pathname: "/pick/currency", params: { key: keys.currency, selected: currency } })} />
            <Chip compact icon={accountIcon(type)} label={typeLabel(type)} active onPress={() => router.push({ pathname: "/pick/option", params: { key: keys.type, title: t("account.typeTitle"), selected: type,
              options: JSON.stringify(TYPES.map((v) => ({ value: v, label: typeLabel(v), icon: accountIcon(v), color: null }))) } })} />
            {more ? null : <Chip compact icon="ellipsis" label={t("account.more")} onPress={() => setMore(true)} a11yLabel={t("account.moreOptionsA11y")} />}
          </ChipRow>
          {type === "deposit" ? (
            <ChipRow>
              <Chip icon="percent" label={rate !== null ? t("account.deposit.rate", { rate: String(rate).replace(".", numberFormat().decimal) }) : t("account.deposit.rateChip")} active={rate !== null}
                onPress={() => router.push({ pathname: "/pick/text", params: { key: keys.rate, title: t("account.deposit.rateTitle"), value: rate !== null ? String(rate) : "" } })} />
              <Chip icon="calendar" label={ends ? t("account.deposit.ends", { day: humanDayTime(ends, null, undefined, true) }) : t("account.deposit.endsChip")} active={!!ends}
                onPress={() => router.push({ pathname: "/pick/date", params: { key: keys.ends, ...(ends ? { selected: ends } : {}) } })} />
            </ChipRow>
          ) : null}
          {more ? (
          <Reanimated.View entering={FadeIn.duration(200)}>
          <ChipRow>
            <Chip label={inNet ? t("account.inNetWorth") : t("account.excluded")} icon={inNet ? "checkmark.circle" : "circle"} onPress={() => setInNet((v) => !v)} />
            <Chip label={t("account.current")} icon={current ? "star.fill" : "star"} active={current} onPress={() => setCurrent((v) => !v)} />
            <Chip icon="folder" label={groupName(group)} active onPress={() => router.push({ pathname: "/pick/group", params: { key: keys.group, selected: group } })} />
            <Chip icon="number" label={numbers.length ? numbers.map((n) => `••${n}`).join(" ") : t("account.numbers.chip")} active={numbers.length > 0}
              onPress={() => router.push({ pathname: "/pick/text", params: { key: keys.numbers, title: t("account.numbers.title"), value: numbers.join(", ") } })} />
          </ChipRow>
          </Reanimated.View>
          ) : null}
          {more && current && !sheetFit.tight ? <Subtle style={{ paddingHorizontal: S.xl }}>{t("account.currentHint")}</Subtle> : null}
          <Keypad keyHeight={sheetFit.keyHeight} value={amount} onChange={onKeypad} whole={whole} onWholeChange={setWhole} onToggleSign={toggleSign} />
          <ConfirmBar amount={shown} label={valid ? (existing ? (changed ? t("account.confirm.setBalance") : t("account.confirm.save")) : t("account.confirm.add")) : t("account.confirm.name")} onPress={valid ? commit : pickName} />
          {existing && !sheetFit.tight ? (existing.archived ? <DeleteRow icon="tray.and.arrow.up" label={t("account.unarchive")} onPress={() => setArchived(false)} /> : <DeleteRow icon="archivebox" label={t("account.archive.row")} onPress={archive} />) : null}
          {existing && txCount === 0 && !sheetFit.tight ? <DeleteRow label={t("account.delete.row")} onPress={del} /> : null}
        </>
      }
    />
  );
}

function parseNumbers(text: string): string[] {
  const out: string[] = [];
  for (const part of text.split(/[,;\n]+/)) {
    const digits = part.replace(/\D/g, "");
    if (digits.length >= 4 && !out.includes(digits.slice(-4))) out.push(digits.slice(-4));
  }
  return out;
}

const ACCOUNT_SPARE = 140;

const styles = themed(() => StyleSheet.create({
  corner: { position: "absolute", top: S.md, right: S.md, width: 34, height: 34, borderRadius: R.pill, backgroundColor: C.fill, alignItems: "center", justifyContent: "center", zIndex: 1 },
  top: { paddingHorizontal: S.xl, paddingTop: S.xl, paddingBottom: S.md, gap: 4 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: S.sm, alignSelf: "flex-start", minHeight: 44, paddingRight: S.xxl },
  balanceLabel: { fontSize: 13, color: C.secondary, marginTop: S.sm },
  balance: { fontFamily: Fonts.rounded, fontSize: 34, fontWeight: "700", color: C.label, fontVariant: ["tabular-nums"] },
}));
