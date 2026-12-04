import { useCallback, useMemo } from "react";
import { IconButton, ownHeaderItems } from "@/kit/IconButton";
import { useTabBarScroll } from "@/kit/tabBarMotion";
import { useTabGesture } from "@/kit/tabGestures";
import { ActionSheetIOS } from "@/kit/Dialog";
import { usePerfJank, usePerfScreen } from "@/lib/perf";
import { ScrollView, StyleSheet, View } from "react-native";
import { Stack, router } from "expo-router";
import { listRows, type Insight } from "@kopiyka/core";
import { useQuery } from "@/store";
import { newPickKey, usePickResult } from "@/store/pick";
import { Empty, AppearList, Appear } from "@/components/ui";
import { InsightCard } from "@/components/InsightCard";
import { PeriodPill, periodBar } from "@/components/PeriodPill";
import { S, themed } from "@/constants/theme";
import { currentPeriod, getPeriodStartDay, periodContaining, shiftPeriod, usePeriod } from "@/lib/period";
import { shownInsights } from "@/lib/insights";
import { InsightHints } from "@/components/InsightHints";
import { t } from "@/i18n";

export default function InsightsScreen() {
  const onTabScroll = useTabBarScroll();
  usePerfScreen("insights"); usePerfJank("insights");
  const insights = shownInsights(useQuery((db) => listRows(db, "insights", "deleted=0", [], "sort, rowid") as Insight[]));
  const canReorder = insights.length > 1;
  const catOwner = insights.find((i) => i.kind === "forecast" || i.kind === "savings_goal")?.id;
  const reorder = () => router.push("/insight/reorder");
  const add = () => router.push({ pathname: "/insight/edit", params: { id: "new" } });
  useTabGesture("insights", "long", () => {
    if (!canReorder) { add(); return; }
    ActionSheetIOS.showActionSheetWithOptions({ options: [t("insights.add"), t("insights.reorder.title"), t("common.cancel")], cancelButtonIndex: 2 }, (i) => {
      if (i === 0) add(); else if (i === 1) reorder();
    });
  });
  const [period, setPeriod] = usePeriod();
  const monthKey = useMemo(() => newPickKey("imonth"), []);
  usePickResult<string>(monthKey, useCallback((d: string) => setPeriod(periodContaining(`${d.slice(0, 8)}${String(Math.min(getPeriodStartDay(), 28)).padStart(2, "0")}`)), [setPeriod]));
  return (
    <>
      <Stack.Screen options={{ title: t("insights.screenTitle"), headerLargeTitle: true,
        unstable_headerRightItems: ownHeaderItems(
          <View style={styles.headerButtons}>
            {canReorder ? <IconButton icon="line.3.horizontal" label={t("insights.reorder.title")} size={36} flat onPress={reorder} /> : null}
            <IconButton icon="plus" accent label={t("insights.add")} size={36} flat onPress={add} />
          </View>
        ) }} />
      <ScrollView onScroll={onTabScroll} scrollEventThrottle={16} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 120, paddingTop: insights.length ? 0 : S.sm, gap: S.md }}>
        <AppearList>
        {insights.length ? (
          <View style={styles.pills}>
            <PeriodPill period={period} onPrev={() => setPeriod(shiftPeriod(period, -1))} onNext={() => setPeriod(shiftPeriod(period, 1))} onReset={() => setPeriod(currentPeriod())}
              onPick={() => router.push({ pathname: "/pick/month", params: { key: monthKey, selected: period.start, now: currentPeriod().start } })} />
          </View>
        ) : null}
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
  pills: periodBar,
}));
