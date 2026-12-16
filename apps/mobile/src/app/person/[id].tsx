import { useCallback, useMemo, useState } from "react";
import { ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { ActionSheetIOS, Alert } from "@/kit/Dialog";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { REPAY_SOURCE, createTransaction, debtLeft, debtSides, formatMinor, getRow, letItGo, listPeople, listRows, payDebts, personBalances, personBetween, personHistory, personInUse, remove, removePerson, repayTarget, save, isFriendShare, removeShare, repayOverflow, undoRemoveShare, type PersonLine } from "@kopiyka/core";
import { mutate, useQuery } from "@/store";
import { newPickKey, usePickResult } from "@/store/pick";
import { Card, Empty, Money, SectionHeader, Tap, ButtonText } from "@/components/ui";
import { offerUndo } from "@/lib/undo";
import { PersonAvatar } from "@/components/PersonAvatar";
import { C, R, S, themed, Fonts } from "@/constants/theme";
import { humanDayTime, localIso, todayLocal } from "@/lib/dates";
import { t } from "@/i18n";

export default function PersonPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const data = useQuery((db) => {
    const person = getRow(db, "people", id);
    const names = new Map(listPeople(db, { archived: true }).map((p) => [p.id, p.name]));
    const between = personBetween(db, id).map((d) => ({ debt: d, sides: debtSides(d), left: debtLeft(db, d) })).reverse();
    return { person: person && !person.deleted ? person : null, balances: personBalances(db, id), history: personHistory(db, id).reverse(), between, names, inUse: personInUse(db, id) };
  }, [id]);
  const [currency, setCurrency] = useState<string | null>(null);
  const focus = data.balances.find((b) => b.currency === currency) ?? data.balances[0] ?? null;
  const keys = useMemo(() => ({ repaid: newPickKey("repaid"), paid: newPickKey("ipaid"), name: newPickKey("pname") }), []);
  const name = data.person?.name ?? "";

  const accountFor = useCallback((cur: string) => {
    const line = data.history.find((l) => l.currency === cur && l.row);
    return line?.row?.account_id ?? null;
  }, [data.history]);
  const pay = useCallback((minor: number, theyPaid: boolean) => {
    if (!focus) return;
    const account = accountFor(focus.currency) ?? mutate((db) => listRows(db, "accounts", "deleted=0 AND archived=0 AND currency=?", [focus.currency])[0]?.id ?? null);
    if (!account) { Alert.alert(t("people.page.noAccount")); return; }
    const date = localIso();
    mutate((db) => payDebts(db, {
      personId: id, name, currency: focus.currency, amount_minor: Math.abs(minor), theyPaid, accountId: account, date, day: todayLocal(),
      repayRest: (rest) => { createTransaction(db, { account_id: account, date, amount_minor: theyPaid ? rest : -rest, payee: name, person_id: id, source: REPAY_SOURCE, share_of: repayTarget(db, id, focus.currency, theyPaid ? 1 : -1) }); },
    }));
  }, [focus, accountFor, name, id]);
  const payChecked = useCallback((minor: number, theyPaid: boolean) => {
    if (!focus) return;
    const owed = theyPaid ? focus.owed_minor : -focus.owed_minor;
    const { record, extra } = repayOverflow(Math.max(owed, 0), Math.abs(minor));
    if (!extra || owed <= 0) { pay(minor, theyPaid); return; }
    const money = (m: number) => `${formatMinor(m, focus.currency)} ${focus.currency}`;
    Alert.alert(t("people.page.overTitle", { amount: money(extra) }), t(theyPaid ? "people.page.overBodyThey" : "people.page.overBodyYou", { name, amount: money(extra) }), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("people.page.overRecordOwed", { amount: money(record) }), onPress: () => pay(record, theyPaid) },
      { text: t("people.page.overRecordAll", { amount: money(Math.abs(minor)) }), onPress: () => pay(minor, theyPaid) },
    ]);
  }, [focus, pay, name]);
  usePickResult<number>(keys.repaid, useCallback((minor: number) => payChecked(minor, true), [payChecked]));
  usePickResult<number>(keys.paid, useCallback((minor: number) => payChecked(minor, false), [payChecked]));
  usePickResult<string>(keys.name, useCallback((v: string) => {
    const p = data.person;
    if (p && v && v !== p.name) mutate((db) => save(db, "people", { ...p, name: v }));
  }, [data.person]));

  if (!data.person) return <Empty title={t("people.page.settled")} />;
  const person = data.person;

  const paidBack = () => focus && router.push({ pathname: "/pick/amount", params: {
    key: keys.repaid, title: t("people.page.paidBackTitle", { name }), currency: focus.currency, value: String(Math.max(focus.owed_minor, 0)),
  } });
  const iPaid = () => focus && router.push({ pathname: "/pick/amount", params: {
    key: keys.paid, title: t("people.page.iPaidTitle", { name }), currency: focus.currency, value: String(Math.max(-focus.owed_minor, 0)),
  } });
  const remind = () => {
    if (!focus || focus.owed_minor <= 0) return;
    const lines: string[] = [];
    let left = focus.owed_minor;
    for (const l of data.history) {
      if (left <= 0) break;
      if (l.currency !== focus.currency || (l.kind !== "share" && l.kind !== "owesMe")) continue;
      const amount = Math.min(l.amount_minor, left);
      left -= amount;
      lines.push(t("people.page.remindLine", { what: whatFor(l), date: humanDayTime(l.date.slice(0, 10)), amount: `${formatMinor(amount, l.currency)} ${l.currency}` }));
    }
    const n = 1 + Math.floor(Math.random() * REMIND_TEXTS);
    void Share.share({ message: t(`people.page.remindText${n}` as "people.page.remindText1", { name, amount: `${formatMinor(focus.owed_minor, focus.currency)} ${focus.currency}`, lines: lines.join("\n") }) });
  };
  const letGo = () => focus && focus.owed_minor > 0 && Alert.alert(t("people.page.letGoTitle"),
    t("people.page.letGoBody", { name, amount: `${formatMinor(focus.owed_minor, focus.currency)} ${focus.currency}` }), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("people.page.letGoAction"), onPress: () => mutate((db) => letItGo(db, id, focus.currency, { day: todayLocal() })) },
    ]);
  const del = () => Alert.alert(t("people.page.deleteTitle", { name }), undefined, [
    { text: t("common.cancel"), style: "cancel" },
    { text: t("people.page.deleteAction"), style: "destructive", onPress: () => { if (mutate((db) => removePerson(db, id))) router.back(); } },
  ]);
  const rename = () => router.push({ pathname: "/pick/text", params: { key: keys.name, title: t("people.page.renameTitle"), value: name } });
  const owes = !!focus && focus.owed_minor > 0;
  const owed = !!focus && focus.owed_minor < 0;
  const openLine = (l: PersonLine) => {
    if (l.debt) { router.push({ pathname: "/debt/edit", params: { id: l.debt.id } }); return; }
    if (l.purchase) { router.push({ pathname: "/receipt/[id]", params: { id: l.purchase.id } }); return; }
    const row = l.row;
    if (!row) return;
    if (row.debt_id) { router.push({ pathname: "/transaction/[id]", params: { id: row.id } }); return; }
    ActionSheetIOS.showActionSheetWithOptions({ options: [t("people.shares.delete"), t("common.cancel")], destructiveButtonIndex: 0, cancelButtonIndex: 1 }, (i) => {
      if (i !== 0) return;
      const gone = mutate((db) => (isFriendShare(row) ? removeShare(db, row.id) : (remove(db, "transactions", row.id), null)));
      offerUndo({ label: t("misc.deleted", { count: 1 }), undo: () => mutate((db) => { if (gone) undoRemoveShare(db, gone); else save(db, "transactions", { ...row, deleted: 0 }); }) });
    });
  };
  const addDebt = () => router.push({ pathname: "/debt/edit", params: { id: "new", person: id, mode: owed ? "owe" : "owes" } });

  return (
    <>
      <Stack.Screen options={{ title: name }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
        <View style={styles.hero}>
          <PersonAvatar person={person} size={64} />
          {data.balances.length ? data.balances.map((b) => (
            <Tap key={b.currency} onPress={() => setCurrency(b.currency)} disabled={data.balances.length < 2} style={[styles.balance, data.balances.length > 1 && focus?.currency === b.currency && styles.balanceOn]}
              accessibilityRole={data.balances.length > 1 ? "button" : undefined} accessibilityState={{ selected: focus?.currency === b.currency }}
              accessibilityLabel={`${b.owed_minor > 0 ? t("people.page.owesYou") : t("people.page.youOwe")}, ${formatMinor(Math.abs(b.owed_minor), b.currency)} ${b.currency}`}>
              <Text style={styles.balanceLabel}>{b.owed_minor > 0 ? t("people.page.owesYou") : t("people.page.youOwe")}</Text>
              <Money minor={Math.abs(b.owed_minor)} currency={b.currency} style={[styles.balanceMoney, b.owed_minor < 0 && { color: C.red }]} />
            </Tap>
          )) : <Text style={styles.balanceLabel}>{t("people.page.settled")}</Text>}
        </View>

        <View style={styles.actions}>
          {owes ? <Action icon="arrow.down.circle.fill" label={t("people.page.paidBack")} onPress={paidBack} /> : null}
          {owes ? <Action icon="square.and.arrow.up" label={t("people.page.remind")} onPress={remind} /> : null}
          {owes ? <Action icon="hand.raised.fill" label={t("people.page.letGo")} onPress={letGo} /> : null}
          {owed ? <Action icon="arrow.up.circle.fill" label={t("people.page.iPaid")} onPress={iPaid} /> : null}
          <Action icon="plus.circle.fill" label={t("people.page.addDebt")} onPress={addDebt} />
        </View>

        {data.history.length ? <SectionHeader>{t("people.page.history")}</SectionHeader> : null}
        {data.history.length ? (
          <Card>
            {data.history.map((l, i) => (
              <Tap key={l.id} onPress={() => openLine(l)} style={[styles.line, i > 0 && styles.divider]} accessibilityRole="button"
                accessibilityLabel={`${whatFor(l)}, ${formatMinor(l.amount_minor, l.currency)} ${l.currency}`}>
                <View style={styles.lineText}>
                  <Text style={styles.lineTitle}>{whatFor(l)}</Text>
                  <Text style={styles.lineSub} numberOfLines={3}>
                    {[humanDayTime(l.date.slice(0, 10)), l.items.length ? l.items.map((it) => it.name).join(", ") : l.debt?.notes?.split("\n")[0] ?? null].filter(Boolean).join(" · ")}
                  </Text>
                </View>
                <View style={styles.lineRight}>
                  <Money minor={l.amount_minor} currency={l.currency} style={[styles.lineMoney, l.kind === "repaid" && { color: C.green }]} />
                  <Text style={styles.after}>{t("people.page.after", { amount: `${formatMinor(l.balance_minor, l.currency)} ${l.currency}` })}</Text>
                </View>
                <SymbolView name="chevron.right" size={13} tintColor={C.tertiary} />
              </Tap>
            ))}
          </Card>
        ) : null}

        {data.between.length ? <SectionHeader>{t("people.between.title")}</SectionHeader> : null}
        {data.between.length ? (
          <Card>
            {data.between.map(({ debt, sides, left }, i) => {
              const title = t("people.between.owes", { debtor: data.names.get(sides.debtor) ?? debt.person, creditor: data.names.get(sides.creditor) ?? "?" });
              return (
                <Tap key={debt.id} onPress={() => router.push({ pathname: "/debt/edit", params: { id: debt.id } })} style={[styles.line, i > 0 && styles.divider]} accessibilityRole="button"
                  accessibilityLabel={`${title}, ${formatMinor(debt.settled_date ? debt.amount_minor : left, debt.currency)} ${debt.currency}`}>
                  <View style={styles.lineText}>
                    <Text style={styles.lineTitle}>{title}</Text>
                    <Text style={styles.lineSub}>{[humanDayTime(debt.opened_date), debt.settled_date ? t("people.page.closed") : null, debt.notes?.split("\n")[0] ?? null].filter(Boolean).join(" · ")}</Text>
                  </View>
                  <Money minor={debt.settled_date ? debt.amount_minor : left} currency={debt.currency} style={styles.lineMoney} />
                  <SymbolView name="chevron.right" size={13} tintColor={C.tertiary} />
                </Tap>
              );
            })}
          </Card>
        ) : null}

        <Card style={{ marginTop: S.lg }}>
          <Tap onPress={rename} style={styles.plain} accessibilityRole="button" accessibilityLabel={t("people.page.rename")}><ButtonText style={styles.plainText}>{t("people.page.rename")}</ButtonText></Tap>
          {data.inUse ? null : (
            <Tap onPress={del} style={[styles.plain, styles.divider]} accessibilityRole="button" accessibilityLabel={t("people.page.delete", { name })}>
              <ButtonText style={[styles.plainText, { color: C.red }]}>{t("people.page.delete", { name })}</ButtonText>
            </Tap>
          )}
        </Card>
      </ScrollView>
    </>
  );
}

function whatFor(l: PersonLine): string {
  if (l.kind === "repaid") return t("people.page.repaid");
  if (l.kind === "paidThem") return t("people.page.paidThem");
  if (l.kind === "closed") return t("people.page.closed");
  if (l.kind === "owesMe") return l.purchase?.payee || t("people.page.owesMeLine");
  if (l.kind === "iOwe") return l.purchase?.payee || l.debt?.notes?.split("\n")[0] || t("people.page.iOweLine");
  if (l.kind === "lent") return t("people.page.lent", { what: l.purchase?.payee || l.row?.payee || t("people.page.share") });
  return l.purchase?.payee || l.row?.payee || l.purchase?.notes?.split("\n")[0] || t("people.page.share");
}

const REMIND_TEXTS = 5;

function Action({ icon, label, onPress }: { icon: SFSymbol; label: string; onPress: () => void }) {
  return (
    <Tap onPress={onPress} style={styles.action} accessibilityRole="button" accessibilityLabel={label}>
      <SymbolView name={icon} size={22} tintColor={C.tint} />
      <ButtonText style={styles.actionText} fit={1}>{label}</ButtonText>
    </Tap>
  );
}

const styles = themed(() => StyleSheet.create({
  content: { paddingBottom: S.xl * 2 },
  hero: { alignItems: "center", gap: S.sm, paddingVertical: S.lg },
  balance: { alignItems: "center", paddingHorizontal: S.lg, paddingVertical: S.xs, borderRadius: R.card },
  balanceOn: { backgroundColor: C.fill },
  balanceLabel: { fontSize: 13, color: C.secondary },
  balanceMoney: { fontFamily: Fonts.rounded, fontSize: 34, fontWeight: "700" },
  actions: { flexDirection: "row", gap: S.sm, paddingHorizontal: S.lg, marginBottom: S.md },
  action: { flex: 1, alignItems: "center", gap: 4, paddingVertical: S.md, borderRadius: R.card, backgroundColor: C.card, minHeight: 64 },
  actionText: { fontFamily: Fonts.rounded, fontSize: 13, fontWeight: "600", color: C.tint },
  line: { flexDirection: "row", alignItems: "center", gap: S.md, paddingVertical: S.md, paddingHorizontal: S.lg, minHeight: 56 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  lineText: { flex: 1, gap: 2 },
  lineTitle: { fontFamily: Fonts.rounded, fontSize: 17, color: C.label },
  lineSub: { fontSize: 13, lineHeight: 18, color: C.secondary },
  lineRight: { alignItems: "flex-end", gap: 2 },
  lineMoney: { fontFamily: Fonts.rounded, fontSize: 17, fontWeight: "600" },
  after: { fontSize: 12, color: C.tertiary, fontVariant: ["tabular-nums"] },
  plain: { minHeight: 48, justifyContent: "center", paddingHorizontal: S.lg },
  plainText: { fontFamily: Fonts.rounded, fontSize: 17, color: C.tint },
}));
