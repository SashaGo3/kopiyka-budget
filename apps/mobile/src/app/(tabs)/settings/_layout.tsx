import { Stack } from "expo-router";
import { headerTitleFonts, useScreenContentStyle } from "@/constants/layout";

export default function Layout() {
  // `contentStyle` is where the iPad column is set: one place per stack, and the native header,
  // tab bar and sheets keep the full window (see constants/layout.ts). `screenLayout` re-mounts each
  // screen's content on a theme switch while the stack itself stays (src/lib/theme.ts).
  // Every Settings screen opens under a large title, as the root does: the screen says where you
  // are in words before any control, and the title folds away as soon as the list is scrolled.
  return <Stack screenOptions={{ headerLargeTitle: true, headerBackButtonDisplayMode: "minimal", headerLargeTitleShadowVisible: false, ...headerTitleFonts, contentStyle: useScreenContentStyle() }} />;
}
