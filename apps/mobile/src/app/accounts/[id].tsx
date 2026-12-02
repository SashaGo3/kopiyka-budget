import { StyleSheet, Text, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { accountBalanceMinor, depositDaysLeft, depositInterest, depositOf, formatMinor, getRow, listRows, numberFormat } from "@kopiyka/core";
import { humanDayTime, todayLocal } from "@/lib/dates";
import { useQuery } from "@/store";
import { TransactionList, useTransactions } from "@/components/TransactionList";
import { Money, Chip, ChipRow, Tap } from "@/components/ui";
import { C, S, themed, Fonts } from "@/constants/theme";
import { t } from "@/i18n";
import { acctName } from "@/lib/names";

export default function AccountScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const acc = useQuery((db) => { const a = getRow(db, "accounts", id); return a ? { ...a, balance: accountBalanceMinor(db, a.id), planned: accountBalanceMinor(db, a.id, { includeFuture: true, includePending: true }) } : null; }, [id]);
  const rows = useTransactions("t.account_id=?", [id]);
  // A transfer needs somewhere to transfer to, so the chip only exists once a second account does.
  const canTransfer = useQuery((db) => listRows(db, "accounts", "deleted=0 AND archived=0").length > 1);
  if (!acc) return null;
  const deposit = acc.type === "deposit" ? depositOf(acc) : null;
  return (
    <>
      <Stack.Screen options={{ title: acctName(acc), headerRight: () => (
        <Tap onPress={() => router.push({ pathname: "/account/edit", params: { id } })} hitSlop={10} accessibilityRole="button" accessibilityLabel={t("account.screen.edit")}><SymbolView name="ellipsis.circle" size={22} tintColor={C.tint} /></Tap>
      ) }} />
      <TransactionList rows={rows} showAccount={false} header={
        <View style={styles.head}>
          <Tap onPress={() => router.push({ pathname: "/account/edit", params: { id } })} accessibilityRole="button" accessibilityLabel={t("account.balanceA11y", { amount: `${formatMinor(acc.balance, acc.currency)} ${acc.currency}` })} accessibilityHint={t("account.screen.adjustHint")}>
            <Text style={styles.label}>{t("account.screen.balance")}</Text>
            <Money minor={acc.balance} currency={acc.currency} style={styles.value} />
          </Tap>
          {/* A deposit says its terms and what it is on course to earn by the end (core deposits.ts). */}
          {deposit ? (
            <Text style={styles.pending}>{[
              `${String(deposit.rate_pct).replace(".", numberFormat().decimal)} %`,
              deposit.ends ? t("account.deposit.endsIn", { day: humanDayTime(deposit.ends, null, undefined, true), count: Math.max(0, depositDaysLeft(deposit, todayLocal()) ?? 0) }) : null,
              acc.balance > 0 && deposit.rate_pct > 0 ? t("account.deposit.earns", { amount: `${formatMinor(depositInterest(acc.balance, deposit, todayLocal()), acc.currency)} ${acc.currency}` }) : null,
            ].filter(Boolean).join(" · ")}</Text>
          ) : null}
          {acc.planned !== acc.balance ? <Text style={styles.pending}>{t("account.screen.afterPlanned")} <Money minor={acc.planned} currency={acc.currency} style={styles.pending} /></Text> : null}
          <ChipRow>
            <Chip label={t("account.screen.expense")} icon="minus" onPress={() => router.push({ pathname: "/transaction/[id]", params: { id: "new", account: id, kind: "expense" } })} />
            <Chip label={t("account.screen.income")} icon="plus" onPress={() => router.push({ pathname: "/transaction/[id]", params: { id: "new", account: id, kind: "income" } })} />
            {/* Money put away: topping up a deposit, a savings or an investment account is a transfer into it. */}
            {canTransfer && (acc.type === "deposit" || acc.type === "investment" || acc.type === "savings") ? <Chip label={t("account.screen.topUp")} icon="arrow.down.to.line" onPress={() => router.push({ pathname: "/transfer/[id]", params: { id: "new", to: id } })} /> : null}
            {canTransfer ? <Chip label={t("account.screen.transfer")} icon="arrow.left.arrow.right" onPress={() => router.push({ pathname: "/transfer/[id]", params: { id: "new", from: id } })} /> : null}
          </ChipRow>
        </View>
      } />
    </>
  );
}

const styles = themed(() => StyleSheet.create({
  head: { paddingTop: S.lg, paddingBottom: S.sm, gap: 4 },
  label: { color: C.secondary, fontSize: 15, paddingHorizontal: S.xl },
  value: { fontFamily: Fonts.rounded, fontSize: 32, fontWeight: "700", paddingHorizontal: S.xl },
  pending: { color: C.tertiary, fontSize: 13, paddingHorizontal: S.xl, marginBottom: S.sm },
}));
