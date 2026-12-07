import { router } from "expo-router";
import { OnboardingFrame } from "@/components/Onboarding";
import { ThemePicker } from "@/components/ThemePicker";
import { t } from "@/i18n";

export default function OnboardingTheme() {
  return (
    <OnboardingFrame step={2} title={t("onboarding.theme.title")} subtitle={t("onboarding.theme.subtitle")}
      primary={{ label: t("onboarding.continue"), onPress: () => router.push("/onboarding/location") }}>
      <ThemePicker />
    </OnboardingFrame>
  );
}
