import { useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { ActionSheetIOS, Alert } from "@/kit/Dialog";
import ReanimatedSwipeable, { type SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import { SymbolView } from "expo-symbols";
import * as Haptics from "expo-haptics";
import { FloatingAction, useScrollHide } from "@/components/BottomBar";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { formatMinor, listBetween, listPeople, owingCounts, pairBalances, personBalances, recordOwe, removePerson, save, settleUpPlan, type PairBalance, type Person, type PersonBalance } from "@kopiyka/core";
import { PersonAvatar } from "@/components/PersonAvatar";
import { mutate, useQuery } from "@/store";
import { newPickKey, usePickResult } from "@/store/pick";
import { ButtonText, Card, Empty, Money, Row, ScreenNote, SectionHeader, AppearList, Footnote } from "@/components/ui";
import { C, S, Type, themed, Fonts } from "@/constants/theme";
import { offerUndo } from "@/lib/undo";
import { todayLocal } from "@/lib/dates";
import { t } from "@/i18n";

type Friend = Person & { balances: PersonBalance[] };

export default function DebtsSettings() {
  const { visible, onScroll } = useScrollHide();
  const data = useQuery((db) => {
    const balances = personBalances(db);
    const people = listPeople(db, { archived: true });
    const friends: Friend[] = people.filter((p) => !p.archived || balances.some((b) => b.person_id === p.id))
      .map((p) => ({ ...p, balances: balances.filter((b) => b.person_id === p.id) }));
    const pairs = pairBalances(listBetween(db));
    return { friends, pairs, plan: settleUpPlan(pairs), totals: totalsOf(balances), counts: owingCounts(balances), names: new Map(people.map((p) => [p.id, p.name])) };
  });
  const name = useCallback((id: string) => data.names.get(id) ?? "?", [data.names]);
  const payKey = useMemo(() => newPickKey("pairpay"), []);
  const personKey = useMemo(() => newPickKey("newperson"), []);
  const del = (p: Friend, close: () => void) => {
    if (!mutate((db) => removePerson(db, p.id))) {
      close();
      Alert.alert(t("people.list.inUseTitle", { name: p.name }), t("people.list.inUseBody"), [
        { text: t("common.cancel"), style: "cancel" },
        { text: t("people.list.openPage"), onPress: () => router.push({ pathname: "/person/[id]", params: { id: p.id } }) },
      ]);
      return;
    }
    offerUndo({ label: t("misc.deleted", { count: 1 }), undo: () => mutate((db) => save(db, "people", { ...p, deleted: 0 } as Person)) });
  };
  const owing = data.friends.filter((p) => p.balances.length > 0);
  const everyone = data.friends.filter((p) => !p.archived);
  const paying = useRef<PairBalance | null>(null);
  usePickResult<number>(payKey, useCallback((minor: number) => {
    const p = paying.current;
    if (!p || !minor) return;
    mutate((db) => recordOwe(db, { debtor: p.creditor, creditor: p.debtor, amount_minor: Math.min(Math.abs(minor), p.owed_minor), currency: p.currency, day: todayLocal(), names: data.names }));
  }, [data.names]));
  const openPair = (p: PairBalance) => {
    paying.current = p;
    router.push({ pathname: "/pick/amount", params: { key: payKey, title: t("people.between.paidTitle", { debtor: name(p.debtor), creditor: name(p.creditor) }), currency: p.currency, value: String(p.owed_minor) } });
  };
  const add = () => {
    const modes = ["owes", "owe", "between"] as const;
    ActionSheetIOS.showActionSheetWithOptions({ options: [t("people.add.person"), t("people.add.owesMe"), t("people.add.iOwe"), t("people.add.between"), t("common.cancel")], cancelButtonIndex: 4 }, (i) => {
      if (i === 0) { router.push({ pathname: "/pick/people", params: { key: personKey, single: "1", title: t("people.add.person") } }); return; }
      const mode = modes[i - 1];
      if (mode) router.push({ pathname: "/debt/edit", params: { id: "new", mode } });
    });
  };
  const { add: asked } = useLocalSearchParams<{ add?: string }>();
  const answered = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!asked || answered.current === asked) return;
    const id = setTimeout(() => { answered.current = asked; add(); }, 450);
    return () => clearTimeout(id);
  }, [asked]);
  const fewer = data.plan.length < data.pairs.length;

  return (
    <>
      <Stack.Screen options={{ title: t("settingsLists.debts.title"), headerLargeTitle: true }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 180 }} onScroll={onScroll} scrollEventThrottle={16}>
        <AppearList>
        <ScreenNote more={t("settingsLists.debts.introMore")}>{t("settingsLists.debts.introShort")}</ScreenNote>
        {data.totals.length ? <Summary totals={data.totals} /> : null}
        {data.counts.owe_you || data.counts.you_owe ? (
          <Text style={styles.counts}>{[
            data.counts.owe_you ? t("people.list.oweYouCount", { count: data.counts.owe_you }) : null,
            data.counts.you_owe ? t("people.list.youOweCount", { count: data.counts.you_owe }) : null,
          ].filter(Boolean).join(" · ")}</Text>
        ) : null}
        {owing.length || data.pairs.length ? (
          <Card raised>
            <Row title={t("people.statement.open")} icon="square.and.arrow.up" onPress={() => router.push("/debts/statement")} />
          </Card>
        ) : null}
        {owing.length ? <SectionHeader>{t("people.list.debts")}</SectionHeader> : null}
        {owing.length ? (
          <Card raised>
            {owing.map((p, i) => (
              <Row appear key={p.id} title={p.name} left={<PersonAvatar person={p} />} style={i ? styles.divider : undefined} subtitle={balanceLine(p.balances)}
                onPress={() => router.push({ pathname: "/person/[id]", params: { id: p.id } })} />
            ))}
          </Card>
        ) : !data.pairs.length ? <Empty title={t("settingsLists.debts.emptyTitle")} hint={t("settingsLists.debts.emptyHint")} /> : null}
        {data.pairs.length ? <SectionHeader>{t("people.between.title")}</SectionHeader> : null}
        {data.pairs.length ? (
          <Card raised>
            {data.pairs.map((p, i) => (
              <Row key={`${p.debtor}|${p.creditor}|${p.currency}`} title={t("people.between.owes", { debtor: name(p.debtor), creditor: name(p.creditor) })}
                subtitle={t("people.between.tapToPay")} style={i ? styles.divider : undefined}
                right={<Money minor={p.owed_minor} currency={p.currency} style={styles.money} />} onPress={() => openPair(p)} />
            ))}
          </Card>
        ) : null}
        {fewer ? (
          <Footnote>{t("people.between.fewer", { list: data.plan.map((p) => t("people.between.pays", { debtor: name(p.debtor), creditor: name(p.creditor), amount: `${formatMinor(p.owed_minor, p.currency)} ${p.currency}` })).join(", ") })}</Footnote>
        ) : null}
        {everyone.length ? <SectionHeader>{t("people.list.title")}</SectionHeader> : null}
        {everyone.length ? (
          <Card raised>
            {everyone.map((p, i) => (
              <SwipeToDelete key={p.id} label={t("people.page.deleteAction")} onDelete={(close) => del(p, close)} divider={i > 0}>
                <Row title={p.name} left={<PersonAvatar person={p} />} subtitle={balanceLine(p.balances)}
                  onPress={() => router.push({ pathname: "/person/[id]", params: { id: p.id } })} />
              </SwipeToDelete>
            ))}
          </Card>
        ) : null}
      </AppearList>
      </ScrollView>
      <FloatingAction visible={visible} icon="plus" label={t("settingsLists.debts.add")} onPress={add} a11y={t("settingsLists.debts.addA11y")} />
    </>
  );
}

function SwipeToDelete({ label, onDelete, divider, children }: { label: string; onDelete: (close: () => void) => void; divider: boolean; children: ReactNode }) {
  const ref = useRef<SwipeableMethods>(null);
  return (
    <View style={divider ? styles.divider : undefined}>
      <ReanimatedSwipeable ref={ref} friction={1.4} rightThreshold={90} overshootRight={false}
        renderRightActions={() => (
          <View style={styles.swipeAction} importantForAccessibility="no-hide-descendants">
            <SymbolView name="trash" size={18} tintColor="#FFFFFF" />
            <ButtonText style={styles.swipeText}>{label}</ButtonText>
          </View>
        )}
        onSwipeableWillOpen={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); }}
        onSwipeableOpen={() => onDelete(() => ref.current?.close())}>
        <View style={styles.swipeFace}>{children}</View>
      </ReanimatedSwipeable>
    </View>
  );
}

type Total = { currency: string; owed_to_me_minor: number; i_owe_minor: number };

function totalsOf(balances: PersonBalance[]): Total[] {
  const by = new Map<string, Total>();
  for (const b of balances) {
    const e = by.get(b.currency) ?? { currency: b.currency, owed_to_me_minor: 0, i_owe_minor: 0 };
    if (b.owed_minor > 0) e.owed_to_me_minor += b.owed_minor; else e.i_owe_minor -= b.owed_minor;
    by.set(b.currency, e);
  }
  return [...by.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

function balanceLine(balances: PersonBalance[]): string {
  if (!balances.length) return t("people.list.even");
  return balances.map((b) => {
    const amount = `${formatMinor(Math.abs(b.owed_minor), b.currency)} ${b.currency}`;
    return t(b.owed_minor > 0 ? "people.list.owes" : "people.list.owed", { amount });
  }).join(" · ");
}

function Summary({ totals }: { totals: Total[] }) {
  return (
    <View style={styles.summary}>
      {totals.map((tot) => (
        <View key={tot.currency} style={styles.summaryRow}>
          {tot.owed_to_me_minor ? (
            <View style={styles.summaryItem}>
              <Text style={styles.summaryLabel}>{t("settingsLists.debts.owedToYou")}</Text>
              <Money minor={tot.owed_to_me_minor} currency={tot.currency} colored style={styles.summaryMoney} />
            </View>
          ) : null}
          {tot.i_owe_minor ? (
            <View style={styles.summaryItem}>
              <Text style={styles.summaryLabel}>{t("settingsLists.debts.youOwe")}</Text>
              <Money minor={-tot.i_owe_minor} currency={tot.currency} style={[styles.summaryMoney, { color: C.red }]} />
            </View>
          ) : null}
        </View>
      ))}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  counts: { fontSize: 13, color: C.secondary, paddingHorizontal: S.xl, marginBottom: S.sm },
  money: { fontFamily: Fonts.rounded, fontSize: 17, fontWeight: "600" },
  swipeAction: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: S.sm, paddingHorizontal: S.lg, backgroundColor: C.red },
  swipeText: { ...Type.footnote, fontFamily: Fonts.rounded, color: "#FFFFFF", fontWeight: "600" },
  swipeFace: { backgroundColor: C.card },
  summary: { paddingHorizontal: S.xl, paddingTop: S.md, paddingBottom: S.sm, gap: S.sm },
  summaryRow: { flexDirection: "row", gap: S.xl },
  summaryItem: { gap: 1 },
  summaryMoney: { fontFamily: Fonts.rounded, fontSize: 20, fontWeight: "700" },
  summaryLabel: { fontSize: 12, color: C.secondary },
}));
