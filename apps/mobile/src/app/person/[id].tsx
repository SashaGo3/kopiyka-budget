import { useCallback, useMemo, useState } from "react";
import { ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { ActionSheetIOS, Alert } from "@/kit/Dialog";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { REPAY_SOURCE, createTransaction, formatMinor, getRow, letItGo, listRows, personBalances, personHistory, remove, repayTarget, save, type PersonLine } from "@kopiyka/core";
import { mutate, useQuery } from "@/store";
import { newPickKey, usePickResult } from "@/store/pick";
import { Card, Empty, Money, SectionHeader, Tap, ButtonText } from "@/components/ui";
import { offerUndo } from "@/lib/undo";
import { PersonAvatar } from "@/components/PersonAvatar";
import { C, R, S, themed, Fonts } from "@/constants/theme";
import { humanDayTime, localIso } from "@/lib/dates";
import { t } from "@/i18n";

/**
 * A friend: what they owe, and every share and repayment that made it so (core/people.ts).
 *
 * The balance is per currency and never added across them. Paid back logs the money arriving, on
 * the account their shares were paid from — it is a row of theirs, so it is not your income — and
 * ties it to the oldest purchase still open (`repayTarget`), where it is listed. When you owe them,
 * "I paid back" does the same the other way. Remind hands the share sheet a message — one of a few,
 * picked at random, because a debt is easier to bring up with a joke — listing what is still unpaid,
 * newest first. Let it go makes what is left your own spending.
 *
 * Every history line opens its purchase's friends (`shares/[id]`), where a share or a repayment can
 * be deleted. A friend is never deleted here: their rows would be left naming nobody.
 */
export default function PersonPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const data = useQuery((db) => {
    const person = getRow(db, "people", id);
    return { person: person && !person.deleted ? person : null, balances: personBalances(db, id), history: personHistory(db, id).reverse() };
  }, [id]);
  const [currency, setCurrency] = useState<string | null>(null);
  const focus = data.balances.find((b) => b.currency === currency) ?? data.balances[0] ?? null;
  const keys = useMemo(() => ({ repaid: newPickKey("repaid"), paid: newPickKey("ipaid"), name: newPickKey("pname") }), []);
  const name = data.person?.name ?? "";

  // The account their money goes back to: the one their latest share in that currency was paid from.
  const accountFor = useCallback((cur: string) => {
    const line = data.history.find((l) => l.currency === cur);
    return line?.row.account_id ?? null;
  }, [data.history]);
  usePickResult<number>(keys.repaid, useCallback((minor: number) => {
    if (!focus) return;
    const account = accountFor(focus.currency) ?? mutate((db) => listRows(db, "accounts", "deleted=0 AND archived=0 AND currency=?", [focus.currency])[0]?.id ?? null);
    if (!account) { Alert.alert(t("people.page.noAccount")); return; }
    mutate((db) => createTransaction(db, { account_id: account, date: localIso(), amount_minor: Math.abs(minor), payee: name, person_id: id, source: REPAY_SOURCE, share_of: repayTarget(db, id, focus.currency, 1) }));
  }, [focus, accountFor, name, id]));
  // You paying them back: money out, tied to the oldest bill they paid for you.
  usePickResult<number>(keys.paid, useCallback((minor: number) => {
    if (!focus) return;
    const account = accountFor(focus.currency) ?? mutate((db) => listRows(db, "accounts", "deleted=0 AND archived=0 AND currency=?", [focus.currency])[0]?.id ?? null);
    if (!account) { Alert.alert(t("people.page.noAccount")); return; }
    mutate((db) => createTransaction(db, { account_id: account, date: localIso(), amount_minor: -Math.abs(minor), payee: name, person_id: id, source: REPAY_SOURCE, share_of: repayTarget(db, id, focus.currency, -1) }));
  }, [focus, accountFor, name, id]));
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
    // What is unpaid is the newest shares: repayments cover the oldest first.
    const lines: string[] = [];
    let left = focus.owed_minor;
    for (const l of data.history) {
      if (left <= 0) break;
      if (l.currency !== focus.currency || l.kind !== "share") continue;
      const amount = Math.min(-l.row.amount_minor, left);
      left -= amount;
      lines.push(t("people.page.remindLine", { what: whatFor(l), date: humanDayTime(l.row.date.slice(0, 10)), amount: `${formatMinor(amount, l.currency)} ${l.currency}` }));
    }
    const n = 1 + Math.floor(Math.random() * REMIND_TEXTS);
    void Share.share({ message: t(`people.page.remindText${n}` as "people.page.remindText1", { name, amount: `${formatMinor(focus.owed_minor, focus.currency)} ${focus.currency}`, lines: lines.join("\n") }) });
  };
  const letGo = () => focus && focus.owed_minor > 0 && Alert.alert(t("people.page.letGoTitle"),
    t("people.page.letGoBody", { name, amount: `${formatMinor(focus.owed_minor, focus.currency)} ${focus.currency}` }), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("people.page.letGoAction"), onPress: () => mutate((db) => letItGo(db, id, focus.currency)) },
    ]);
  const rename = () => router.push({ pathname: "/pick/text", params: { key: keys.name, title: t("people.page.renameTitle"), value: name } });
  const owes = !!focus && focus.owed_minor > 0;
  const owed = !!focus && focus.owed_minor < 0;
  // A line opens what it belongs to; a repayment tied to no purchase (from before 1.1.3) can only be deleted.
  const openLine = (l: PersonLine) => {
    if (l.purchase) { router.push({ pathname: "/shares/[id]", params: { id: l.purchase.id } }); return; }
    ActionSheetIOS.showActionSheetWithOptions({ options: [t("people.shares.delete"), t("common.cancel")], destructiveButtonIndex: 0, cancelButtonIndex: 1 }, (i) => {
      if (i !== 0) return;
      mutate((db) => remove(db, "transactions", l.row.id));
      offerUndo({ label: t("misc.deleted", { count: 1 }), undo: () => mutate((db) => save(db, "transactions", { ...l.row, deleted: 0 })) });
    });
  };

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

        {owes ? (
          <View style={styles.actions}>
            <Action icon="arrow.down.circle.fill" label={t("people.page.paidBack")} onPress={paidBack} />
            <Action icon="square.and.arrow.up" label={t("people.page.remind")} onPress={remind} />
            <Action icon="hand.raised.fill" label={t("people.page.letGo")} onPress={letGo} />
          </View>
        ) : null}
        {owed ? (
          <View style={styles.actions}>
            <Action icon="arrow.up.circle.fill" label={t("people.page.iPaid")} onPress={iPaid} />
          </View>
        ) : null}

        {data.history.length ? <SectionHeader>{t("people.page.history")}</SectionHeader> : null}
        {data.history.length ? (
          <Card>
            {data.history.map((l, i) => (
              <Tap key={l.row.id} onPress={() => openLine(l)} style={[styles.line, i > 0 && styles.divider]} accessibilityRole="button"
                accessibilityLabel={`${whatFor(l)}, ${formatMinor(Math.abs(l.row.amount_minor), l.currency)} ${l.currency}`}>
                <View style={styles.lineText}>
                  <Text style={styles.lineTitle}>{whatFor(l)}</Text>
                  <Text style={styles.lineSub} numberOfLines={3}>
                    {[humanDayTime(l.row.date.slice(0, 10)), l.items.length ? l.items.map((it) => it.name).join(", ") : null].filter(Boolean).join(" · ")}
                  </Text>
                </View>
                <View style={styles.lineRight}>
                  {/* The amount as it is, no sign: the line's words say which way it went, money back is green. */}
                  <Money minor={Math.abs(l.row.amount_minor)} currency={l.currency} style={[styles.lineMoney, l.kind === "repaid" && { color: C.green }]} />
                  <Text style={styles.after}>{t("people.page.after", { amount: `${formatMinor(l.balance_minor, l.currency)} ${l.currency}` })}</Text>
                </View>
                <SymbolView name="chevron.right" size={13} tintColor={C.tertiary} />
              </Tap>
            ))}
          </Card>
        ) : null}

        <Card style={{ marginTop: S.lg }}>
          <Tap onPress={rename} style={styles.plain} accessibilityRole="button" accessibilityLabel={t("people.page.rename")}><ButtonText style={styles.plainText}>{t("people.page.rename")}</ButtonText></Tap>
        </Card>
      </ScrollView>
    </>
  );
}

/** What a line was: the shop of the purchase a share came from, else the row's own words. */
function whatFor(l: PersonLine): string {
  if (l.kind === "repaid") return t("people.page.repaid");
  if (l.kind === "paidThem") return t("people.page.paidThem");
  if (l.kind === "lent") return t("people.page.lent", { what: l.purchase?.payee || l.row.payee || t("people.page.share") });
  return l.purchase?.payee || l.row.payee || l.purchase?.notes?.split("\n")[0] || t("people.page.share");
}

/** How many reminder texts there are (`people.page.remindText1`…): one is picked at random. */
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
  // The card has no padding of its own (Row brings its own): a line keeps the same inset as a Row.
  line: { flexDirection: "row", alignItems: "center", gap: S.md, paddingVertical: S.md, paddingHorizontal: S.lg, minHeight: 56 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  lineText: { flex: 1, gap: 2 },
  lineTitle: { fontSize: 17, color: C.label },
  lineSub: { fontSize: 13, lineHeight: 18, color: C.secondary },
  lineRight: { alignItems: "flex-end", gap: 2 },
  lineMoney: { fontFamily: Fonts.rounded, fontSize: 17, fontWeight: "600" },
  after: { fontSize: 12, color: C.tertiary, fontVariant: ["tabular-nums"] },
  plain: { minHeight: 48, justifyContent: "center", paddingHorizontal: S.lg },
  plainText: { fontSize: 17, color: C.tint },
}));
