import { StyleSheet, Text, View } from "react-native";
import { secretMinor, usePrivate } from "@/lib/privacy";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { accountBalanceMinor, depositDaysLeft, depositInterest, depositOf, getRow, listRows, numberFormat } from "@kopiyka/core";
import { humanDayTime, todayLocal } from "@/lib/dates";
import { useQuery } from "@/store";
import { TransactionList, useTransactions } from "@/components/TransactionList";
import { Card, Money, Chip, ChipRow, PressCard, Row, accountIcon } from "@/components/ui";
import { IconButton, ownHeaderItems } from "@/kit/IconButton";
import { C, R, S, Type, themed, Fonts, textDepth } from "@/constants/theme";
import { t } from "@/i18n";
import { acctName, groupName } from "@/lib/names";

export default function AccountScreen() {
  const hidden = usePrivate();
  const { id } = useLocalSearchParams<{ id: string }>();
  const edit = () => router.push({ pathname: "/account/edit", params: { id } });
  const acc = useQuery((db) => { const a = getRow(db, "accounts", id); return a ? { ...a, balance: accountBalanceMinor(db, a.id), planned: accountBalanceMinor(db, a.id, { includeFuture: true, includePending: true }) } : null; }, [id]);
  const rows = useTransactions("t.account_id=?", [id]);
  const canTransfer = useQuery((db) => listRows(db, "accounts", "deleted=0 AND archived=0").length > 1);
  if (!acc) return null;
  const deposit = acc.type === "deposit" ? depositOf(acc) : null;
  return (
    <>
      <Stack.Screen options={{ title: acctName(acc), headerLargeTitle: false,
        unstable_headerRightItems: ownHeaderItems(<IconButton icon="pencil" label={t("account.screen.edit")} size={36} flat onPress={edit} />) }} />
      <TransactionList rows={rows} header={
        <View style={styles.head}>
          <PressCard onPress={edit} style={styles.hero} accessibilityLabel={t("account.balanceA11y", { amount: `${secretMinor(acc.balance, acc.currency)} ${acc.currency}` })} accessibilityHint={t("account.screen.adjustHint")}>
            <View style={[styles.heroIcon, { backgroundColor: acc.color ?? (C.tintFill as unknown as string) }]}>
              <SymbolView name={accountIcon(acc.type)} size={22} tintColor={C.onTint} />
            </View>
            <Text style={styles.label}>{groupName(acc.group_name) || t("account.screen.balance")}</Text>
            <Money secret minor={acc.balance} currency={acc.currency} style={styles.value} />
          </PressCard>
          {deposit ? (
            <Text style={styles.pending}>{[
              `${String(deposit.rate_pct).replace(".", numberFormat().decimal)} %`,
              deposit.ends ? t("account.deposit.endsIn", { day: humanDayTime(deposit.ends, null, undefined, true), count: Math.max(0, depositDaysLeft(deposit, todayLocal()) ?? 0) }) : null,
              acc.balance > 0 && deposit.rate_pct > 0 ? t("account.deposit.earns", { amount: `${secretMinor(depositInterest(acc.balance, deposit, todayLocal()), acc.currency)} ${acc.currency}` }) : null,
            ].filter(Boolean).join(" · ")}</Text>
          ) : null}
          {acc.planned !== acc.balance ? <Text style={styles.pending}>{t("account.screen.afterPlanned")} <Money secret minor={acc.planned} currency={acc.currency} style={styles.pending} /></Text> : null}
          <ChipRow>
            <Chip label={t("account.screen.expense")} icon="minus" onPress={() => router.push({ pathname: "/transaction/[id]", params: { id: "new", account: id, kind: "expense" } })} />
            <Chip label={t("account.screen.income")} icon="plus" onPress={() => router.push({ pathname: "/transaction/[id]", params: { id: "new", account: id, kind: "income" } })} />
            {canTransfer && (acc.type === "deposit" || acc.type === "investment" || acc.type === "savings") ? <Chip label={t("account.screen.topUp")} icon="arrow.down.to.line" onPress={() => router.push({ pathname: "/transfer/[id]", params: { id: "new", to: id } })} /> : null}
            {canTransfer ? <Chip label={t("account.screen.transfer")} icon="arrow.left.arrow.right" onPress={() => router.push({ pathname: "/transfer/[id]", params: { id: "new", from: id } })} /> : null}
          </ChipRow>
          {deposit ? (
            <View style={styles.growth}>
              <Card raised>
                <Row title={t("account.growth.open")} subtitle={acc.balance > 0 && !hidden && deposit.ends ? t("account.growth.openSub", { amount: `${secretMinor(depositInterest(acc.balance, deposit, todayLocal()), acc.currency)} ${acc.currency}` }) : undefined}
                  icon="chart.line.uptrend.xyaxis" onPress={() => router.push({ pathname: "/deposit/[id]", params: { id } })} />
              </Card>
            </View>
          ) : null}
        </View>
      } />
    </>
  );
}

const styles = themed(() => StyleSheet.create({
  head: { paddingTop: S.md, paddingBottom: S.sm, gap: S.xs },
  hero: { marginHorizontal: S.lg, marginBottom: S.sm, padding: S.lg, gap: S.xs, borderRadius: R.card, backgroundColor: C.card },
  heroIcon: { width: 40, height: 40, borderRadius: R.md, alignItems: "center", justifyContent: "center", marginBottom: S.sm },
  label: { ...Type.footnote, color: C.secondary },
  value: { fontFamily: Fonts.rounded, fontSize: 34, fontWeight: "700", ...textDepth("hero") },
  growth: { marginTop: S.md },
  pending: { color: C.tertiary, fontSize: 13, paddingHorizontal: S.xl, marginBottom: S.sm },
}));
