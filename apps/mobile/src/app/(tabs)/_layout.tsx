import { Tabs } from "expo-router";
import { useQuery } from "@/store";
import { TabBar, type TabItem } from "@/kit/TabBar";
import { t } from "@/i18n";

export default function TabsLayout() {
  const pending = useQuery((db) => db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM transactions WHERE deleted=0 AND pending=1`)?.n ?? 0);
  const items: TabItem[] = [
    { name: "transactions", label: t("tabs.transactions"), icon: "list.bullet.rectangle.portrait", iconOn: "list.bullet.rectangle.portrait.fill", badge: pending || undefined, holdLabel: t("tabs.hold.transactions") },
    { name: "budgets", label: t("tabs.budgets"), icon: "chart.pie", iconOn: "chart.pie.fill", holdLabel: t("budgets.add") },
    { name: "insights", label: t("tabs.insights"), icon: "sparkles.rectangle.stack", iconOn: "sparkles.rectangle.stack.fill", holdLabel: t("tabs.hold.insights") },
    { name: "settings", label: t("tabs.settings"), icon: "gearshape", iconOn: "gearshape.fill" },
  ];
  return (
    <Tabs screenOptions={{ headerShown: false, lazy: true, animation: "none" }}
      tabBar={(props) => <TabBar {...props} items={items} />}>
      <Tabs.Screen name="transactions" />
      <Tabs.Screen name="budgets" />
      <Tabs.Screen name="insights" />
      <Tabs.Screen name="settings" />
    </Tabs>
  );
}
