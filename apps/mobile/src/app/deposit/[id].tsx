import { Stack, useLocalSearchParams } from "expo-router";
import { accountBalanceMinor, depositOf, getRow } from "@kopiyka/core";
import { Empty } from "@/components/ui";
import { future } from "@/components/future/lazy";
import { useQuery } from "@/store";
import { usePrivate } from "@/lib/privacy";
import { acctName } from "@/lib/names";
import { t } from "@/i18n";

export default function DepositScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const hidden = usePrivate();
  const acc = useQuery((db) => { const a = getRow(db, "accounts", id); return a && !a.deleted ? { ...a, balance: accountBalanceMinor(db, a.id) } : null; }, [id]);
  const terms = acc ? depositOf(acc) : null;
  const title = <Stack.Screen options={{ title: acc ? acctName(acc) : "" }} />;
  if (!acc || !terms) return <>{title}<Empty title={t("account.growth.noTerms")} /></>;
  if (hidden) return <>{title}<Empty title={t("account.growth.private")} /></>;
  const { DepositGrowth } = future();
  return <>{title}<DepositGrowth balance={acc.balance} currency={acc.currency} terms={terms} /></>;
}
