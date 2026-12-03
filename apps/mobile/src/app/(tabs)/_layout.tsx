import { Tabs } from "expo-router";
import { useQuery } from "@/store";
import { TabBar, type TabItem } from "@/kit/TabBar";
import { t } from "@/i18n";

/**
 * The four tabs, drawn by the kit's own `TabBar` (kit/TabBar.tsx) rather than UITabBar: a raised pill
 * like everything else you press. Each tab is its own stack with its own header, so the navigator
 * draws none. A screen keeps its state when you leave it (`lazy`, mounted once visited); a hidden
 * one is detached natively, so it draws nothing.
 *
 * No `freezeOnBlur`, and no `animation`. Freezing a tab suspends it, and with the native stack inside
 * each tab a tab switched to quickly (Settings → Insights → Budgets) could stay suspended while the
 * one before it stayed on screen: the tab bar said Budgets and the screen still showed Insights
 * (2026-12-03). An animation did the same through the attached state (a blank tab, 2026-12-02). A
 * hidden tab re-rendering on a write costs a few milliseconds (the data layer is that fast); a tab
 * that does not switch costs the app's trust.
 */
export default function TabsLayout() {
  // Entries waiting in the Pending queue — the same number the app icon carries. On the tab because
  // that is where they are dealt with, and because a badge needs no permission to be read here.
  const pending = useQuery((db) => db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM transactions WHERE deleted=0 AND pending=1`)?.n ?? 0);
  const items: TabItem[] = [
    { name: "transactions", label: t("tabs.transactions"), icon: "list.bullet.rectangle.portrait", iconOn: "list.bullet.rectangle.portrait.fill", badge: pending || undefined },
    { name: "budgets", label: t("tabs.budgets"), icon: "chart.pie", iconOn: "chart.pie.fill" },
    { name: "insights", label: t("tabs.insights"), icon: "sparkles.rectangle.stack", iconOn: "sparkles.rectangle.stack.fill" },
    { name: "settings", label: t("tabs.settings"), icon: "gearshape", iconOn: "gearshape.fill" },
  ];
  return (
    // No transition at all: the screen is there the moment the finger lands. A "fade" drives each
    // screen's attached state through an animated value, and a switch made while one was running
    // (Insights → Settings) could leave the new tab detached and the old one showing (2026-12-03).
    // "shift" also kept a large title's margins at 0. `hasTwoStates` is the fast path: attach, detach.
    <Tabs screenOptions={{ headerShown: false, lazy: true, animation: "none" }}
      tabBar={(props) => <TabBar {...props} items={items} />}>
      <Tabs.Screen name="transactions" />
      <Tabs.Screen name="budgets" />
      <Tabs.Screen name="insights" />
      <Tabs.Screen name="settings" />
    </Tabs>
  );
}
