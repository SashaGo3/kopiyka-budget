import { Stack } from "expo-router";
import { headerTitleFonts, useScreenContentStyle } from "@/constants/layout";
import { TabScene } from "@/kit/TabScene";

export default function Layout() {
  return <TabScene index={2}><Stack screenOptions={{ headerBackButtonDisplayMode: "minimal", headerLargeTitleShadowVisible: false, ...headerTitleFonts, contentStyle: useScreenContentStyle() }} /></TabScene>;
}
