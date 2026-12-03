import { useCallback, useMemo } from "react";
import { IconButton, ownHeaderItems } from "@/kit/IconButton";
import { useTabBarScroll } from "@/kit/tabBarMotion";
import { usePerfJank, usePerfScreen } from "@/lib/perf";
import { ScrollView, StyleSheet, View } from "react-native";
import { Stack, router } from "expo-router";
import { listRows, type Insight } from "@kopiyka/core";
import { useQuery } from "@/store";
import { newPickKey, usePickResult } from "@/store/pick";
import { Empty, AppearList, Appear } from "@/components/ui";
import { InsightCard } from "@/components/InsightCard";
import { PeriodPill } from "@/components/PeriodPill";
import { S, themed } from "@/constants/theme";
import { currentPeriod, getPeriodStartDay, periodContaining, shiftPeriod, usePeriod } from "@/lib/period";
import { shownInsights } from "@/lib/insights";
import { InsightHints } from "@/components/InsightHints";
import { t } from "@/i18n";

/**
 * User-added statistics cards. Each card is computed in core from its stored params, for the month
 * Budgets and Transactions are showing — the pill at the top says which, and a tap on it picks
 * another. A card opens to its details (`[id].tsx`), where it is also edited.
 */
export default function InsightsScreen() {
  const onTabScroll = useTabBarScroll();
  usePerfScreen("insights"); usePerfJank("insights");
  const insights = shownInsights(useQuery((db) => listRows(db, "insights", "deleted=0", [], "sort, rowid") as Insight[]));
  const canReorder = insights.length > 1;
  // Siriusia appears once a screen: on the first card that draws her.
  const catOwner = insights.find((i) => i.kind === "forecast" || i.kind === "savings_goal")?.id;
  const reorder = () => router.push("/insight/reorder");
  const [period, setPeriod] = usePeriod();
  const monthKey = useMemo(() => newPickKey("imonth"), []);
  usePickResult<string>(monthKey, useCallback((d: string) => setPeriod(periodContaining(`${d.slice(0, 8)}${String(Math.min(getPeriodStartDay(), 28)).padStart(2, "0")}`)), [setPeriod]));
  return (
    <>
      {/* Reorder and Add on the right, the kit's own round buttons with a gap between, so a thumb
          aiming for one never lands on the other. */}
      <Stack.Screen options={{ title: t("insights.screenTitle"), headerLargeTitle: true,
        // The app's own round buttons, not the system's glass bubbles.
        unstable_headerRightItems: ownHeaderItems(
          <View style={styles.headerButtons}>
            {canReorder ? <IconButton icon="line.3.horizontal" label={t("insights.reorder.title")} size={36} flat onPress={reorder} /> : null}
            <IconButton icon="plus" accent label={t("insights.add")} size={36} flat onPress={() => router.push({ pathname: "/insight/edit", params: { id: "new" } })} />
          </View>
        ) }} />
      <ScrollView onScroll={onTabScroll} scrollEventThrottle={16} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 120, paddingTop: S.sm, gap: S.md }}>
        <AppearList>
        {/* The same month control as Transactions and Budgets, arrows included (2026-12-03): one way
            to move through time across the tabs. */}
        {insights.length ? (
          <View style={styles.pills}>
            <PeriodPill period={period} onPrev={() => setPeriod(shiftPeriod(period, -1))} onNext={() => setPeriod(shiftPeriod(period, 1))} onReset={() => setPeriod(currentPeriod())}
              onPick={() => router.push({ pathname: "/pick/month", params: { key: monthKey, selected: period.start, now: currentPeriod().start } })} />
          </View>
        ) : null}
        {/* Cards worth adding, from how the app is used: the way in for someone new, and a nudge later. */}
        <InsightHints insights={insights} />
        {insights.length === 0 ? <Empty title={t("insights.empty")} hint={t("insights.emptyHint")} /> : null}
        {insights.map((i) => <Appear key={i.id}><InsightCard insight={i} cat={i.id === catOwner} /></Appear>)}
      </AppearList>
      </ScrollView>
    </>
  );
}

const styles = themed(() => StyleSheet.create({
  headerButtons: { flexDirection: "row", gap: S.sm },
  pills: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: S.sm, paddingHorizontal: S.lg, paddingTop: S.xs },
}));
