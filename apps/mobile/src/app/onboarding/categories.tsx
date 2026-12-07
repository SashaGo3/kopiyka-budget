import { StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { CATEGORY_PRESET, presetCounts, presetKey, presetName, seedCategories } from "@kopiyka/core";
import { mutate } from "@/store";
import { OnboardingFrame } from "@/components/Onboarding";
import { FadeIn } from "@/components/ui";
import { C, R, S, themed, Fonts } from "@/constants/theme";
import { setOnboarded } from "@/lib/onboarding";
import { getLanguage, t } from "@/i18n";

export default function OnboardingCategories() {
  const { folders, categories } = presetCounts();
  const next = (seed: boolean) => {
    if (seed) mutate((d) => seedCategories(d, getLanguage()));
    setOnboarded();
    router.replace("/transactions");
  };
  const lang = getLanguage();
  return (
    <OnboardingFrame step={5} title={t("onboarding.categories.title")} subtitle={t("onboarding.categories.subtitle", { categories, folders })}
      primary={{ label: t("onboarding.categories.add"), onPress: () => next(true) }}
      secondary={{ label: t("onboarding.categories.none"), onPress: () => next(false) }}>
      <View style={styles.list}>
        {CATEGORY_PRESET.map((f, i) => (
          <FadeIn key={f.key} delay={150 + i * 40} style={styles.folder}>
            <View style={[styles.icon, { backgroundColor: f.color }]}><SymbolView name={f.icon as SFSymbol} size={18} tintColor="white" /></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{presetName(f.key, lang)}{f.kind === "income" ? <Text style={styles.kind}>  {t("onboarding.categories.income")}</Text> : null}</Text>
              <Text style={styles.cats}>{f.categories.map((c) => presetName(presetKey(f.key, c.key), lang)).join(" · ")}</Text>
            </View>
          </FadeIn>
        ))}
      </View>
    </OnboardingFrame>
  );
}

const styles = themed(() => StyleSheet.create({
  list: { gap: S.sm, paddingTop: S.sm },
  folder: { flexDirection: "row", gap: S.md, alignItems: "center", backgroundColor: C.card, borderRadius: R.card, padding: S.md },
  icon: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  name: { fontFamily: Fonts.rounded, fontSize: 17, fontWeight: "700", color: C.label },
  kind: { fontFamily: Fonts.rounded, fontSize: 12, fontWeight: "600", color: C.secondary },
  cats: { fontSize: 13, color: C.secondary, marginTop: 2, lineHeight: 18 },
}));
