import { Stack } from "expo-router";
import { headerTitleFonts, useScreenContentStyle } from "@/constants/layout";
import { TabScene } from "@/kit/TabScene";

export const unstable_settings = { initialRouteName: "index" };

export default function Layout() {
  return <TabScene index={3}><Stack screenOptions={{ headerLargeTitle: true, headerBackButtonDisplayMode: "minimal", headerLargeTitleShadowVisible: false, ...headerTitleFonts, contentStyle: useScreenContentStyle() }} /></TabScene>;
}
