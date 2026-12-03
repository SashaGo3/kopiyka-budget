import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Stack, router } from "expo-router";
import { BarButton, BottomBar, useScrollHide } from "@/components/BottomBar";
import { accountBalanceMinor, depositOf, listRows, numberFormat, type Account } from "@kopiyka/core";
import { humanDayTime } from "@/lib/dates";
import { useQuery } from "@/store";
import { Card, Money, Row, ScreenNote, SectionHeader, accountIcon, Empty, AppearList } from "@/components/ui";
import { NetWorth } from "@/components/AccountsSummary";
import { C, S, themed } from "@/constants/theme";
import { getCurrentAccount } from "@/lib/settings";
import { t } from "@/i18n";
import { acctName, groupName } from "@/lib/names";

const TYPES = ["cash", "bank", "card", "investment", "savings", "deposit", "other"] as const;
/** "Card", "Готівка": an account's type as shown; anything unknown reads as Other. */
const typeLabel = (type: string) => t(`settingsLists.accounts.type.${(TYPES as readonly string[]).includes(type) ? (type as (typeof TYPES)[number]) : "other"}`);

export default function AccountsSettings() {
  const { visible, onScroll } = useScrollHide();
  const data = useQuery((db) => {
    const current = getCurrentAccount();
    const accounts = listRows(db, "accounts", "deleted=0", [], "archived, sort, name").map((a) => ({ ...a, balance: accountBalanceMinor(db, a.id), label: depositLine(a) ?? (a.id === current ? t("settingsLists.accounts.current", { type: typeLabel(a.type) }) : typeLabel(a.type)) }));
    const nw = new Map<string, number>();
    for (const a of accounts) if (!a.archived && a.include_in_net_worth) nw.set(a.currency, (nw.get(a.currency) ?? 0) + a.balance);
    return { accounts, totals: [...nw].map(([currency, minor]) => ({ currency, minor })) };
  });
  const groups = new Map<string, typeof data.accounts>();
  for (const a of data.accounts.filter((a) => !a.archived)) (groups.get(a.group_name) ?? groups.set(a.group_name, []).get(a.group_name)!).push(a);
  const archived = data.accounts.filter((a) => a.archived);
  return (
    <>
      <Stack.Screen options={{ title: t("settingsLists.accounts.title") }} />
      <ScrollView onScroll={onScroll} scrollEventThrottle={16} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 180 }}>
        <AppearList>
        <ScreenNote more={t("settingsLists.accounts.introMore")}>{t("settingsLists.accounts.introShort")}</ScreenNote>
        {data.accounts.length ? <NetWorth totals={data.totals} /> : <Empty title={t("settingsLists.accounts.emptyTitle")} hint={t("settingsLists.accounts.emptyHint")} />}
        {[...groups].map(([group, accounts]) => (
          <SectionGroup key={group} title={groupName(group) || t("settingsLists.accounts.group")} accounts={accounts} />
        ))}
        {/* A deposit is an account with a rate and an end (core deposits.ts): its own way in, so it is found. */}
        <Card raised style={{ marginTop: S.lg }}>
          <Row title={t("settingsLists.accounts.addDeposit")} icon="lock.square" onPress={() => router.push({ pathname: "/account/edit", params: { id: "new", type: "deposit" } })} />
        </Card>
        {archived.length ? <SectionGroup title={t("settingsLists.accounts.archived")} accounts={archived} disabled /> : null}
      </AppearList>
      </ScrollView>
      {/* The one thing this screen is for, where the thumb is (DESIGN.md rule 8: one primary action). */}
      <BottomBar visible={visible}><BarButton primary icon="plus" label={t("settingsLists.accounts.add")} a11y={t("settingsLists.accounts.add")} onPress={() => router.push({ pathname: "/account/edit", params: { id: "new" } })} /></BottomBar>
    </>
  );
}

/** "Deposit · 5,5 % · until 12 Mar 2027" for a deposit; null for any other account. */
function depositLine(a: Account): string | null {
  const terms = a.type === "deposit" ? depositOf(a) : null;
  if (!terms) return null;
  const rate = `${String(terms.rate_pct).replace(".", numberFormat().decimal)} %`;
  return [typeLabel("deposit"), rate, terms.ends ? t("settingsLists.accounts.until", { day: humanDayTime(terms.ends, null, undefined, true) }) : null].filter(Boolean).join(" · ");
}

function SectionGroup({ title, accounts, disabled }: { title: string; accounts: { id: string; name: string; type: string; label: string; currency: string; balance: number; color: string | null }[]; disabled?: boolean }) {
  return (
    <>
      <SectionHeader right={accounts.length > 1 ? <GroupTotal accounts={accounts} /> : undefined}>{title}</SectionHeader>
      <Card raised>
        {accounts.map((a, i) => (
          <Row appear key={a.id} title={acctName(a)} subtitle={disabled ? t("settingsLists.accounts.archivedType", { type: typeLabel(a.type) }) : a.label} icon={accountIcon(a.type)} iconFill={a.color}
            right={<Money secret minor={a.balance} currency={a.currency} />} onPress={() => router.push({ pathname: "/accounts/[id]", params: { id: a.id } })}
            style={[i > 0 ? styles.divider : undefined, disabled && styles.disabled]} />
        ))}
      </Card>
    </>
  );
}

/** Per-currency sum for a group's header row; currencies are never added together (see NetWorth). */
function GroupTotal({ accounts }: { accounts: { balance: number; currency: string }[] }) {
  const totals = new Map<string, number>();
  for (const a of accounts) totals.set(a.currency, (totals.get(a.currency) ?? 0) + a.balance);
  const entries = [...totals];
  const shown = entries.slice(0, 2);
  const extra = entries.length - shown.length;
  return (
    <View style={styles.total}>
      {shown.map(([currency, minor], i) => (
        <View key={currency} style={styles.totalItem}>
          {i > 0 ? <Text style={styles.totalSep}>·</Text> : null}
          <Money secret minor={minor} currency={currency} style={styles.totalMoney} />
        </View>
      ))}
      {extra > 0 ? <Text style={styles.totalSep}>+{extra}</Text> : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator }, disabled: { opacity: 0.45 },
  total: { flexDirection: "row", alignItems: "center", gap: 4 },
  totalItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  totalSep: { color: C.tertiary, fontSize: 13 },
  totalMoney: { fontSize: 13, fontWeight: "500", color: C.secondary },
}));
