import { ScrollView, StyleSheet } from "react-native";
import { Stack } from "expo-router";
import { AppIconPicker, ThemePicker } from "@/components/ThemePicker";
import { SectionHeader } from "@/components/ui";
import { S, themed } from "@/constants/theme";
import { t } from "@/i18n";
import { useKeptScroll } from "@/lib/keptScroll";

export default function ThemeScreen() {
  const kept = useKeptScroll("settings.theme");
  return (
    <>
      <Stack.Screen options={{ title: t("theme.title") }} />
      <ScrollView {...kept} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
        <SectionHeader>{t("theme.icon.title")}</SectionHeader>
        <AppIconPicker />
        <SectionHeader>{t("theme.title")}</SectionHeader>
        <ThemePicker />
      </ScrollView>
    </>
  );
}

const styles = themed(() => StyleSheet.create({
  content: { paddingTop: S.lg, paddingBottom: 60 },
}));
