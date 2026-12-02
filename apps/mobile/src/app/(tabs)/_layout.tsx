import { Tabs } from "expo-router";
import { useQuery } from "@/store";
import { TabBar, type TabItem } from "@/kit/TabBar";
import { t } from "@/i18n";

/**
 * The four tabs, drawn by the kit's own `TabBar` (kit/TabBar.tsx) rather than UITabBar: a raised pill
 * like everything else you press. Each tab is its own stack with its own header, so the navigator
 * draws none. A screen keeps its state when you leave it (`lazy`, mounted once visited) and stops
 * rendering while hidden (`freezeOnBlur`), so the tabs you are not looking at cost nothing.
 *
 * No `animation`: with one, react-navigation drives each screen's attached state through an animated
 * value, and together with `freezeOnBlur` and the native stack inside each tab a screen could stay
 * detached after the switch — the tab came up blank (2026-12-02).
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
    <Tabs screenOptions={{ headerShown: false, lazy: true, freezeOnBlur: true }}
      tabBar={(props) => <TabBar {...props} items={items} />}>
      <Tabs.Screen name="transactions" />
      <Tabs.Screen name="budgets" />
      <Tabs.Screen name="insights" />
      <Tabs.Screen name="settings" />
    </Tabs>
  );
}
