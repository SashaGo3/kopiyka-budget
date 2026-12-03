import { Stack } from "expo-router";
import { screenContentStyle } from "@/constants/layout";

export default function OnboardingLayout() {
  return <Stack screenOptions={{ headerShown: false, animation: "slide_from_right", contentStyle: screenContentStyle }} />;
}
