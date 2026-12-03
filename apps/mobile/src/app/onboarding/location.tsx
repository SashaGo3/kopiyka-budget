import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Alert } from "@/kit/Dialog";
import { router } from "expo-router";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { HOME_RADIUS_M } from "@kopiyka/core";
import { OnboardingFrame } from "@/components/Onboarding";
import { ButtonText, FadeIn, Tap } from "@/components/ui";
import { C, R, S, themed, Fonts } from "@/constants/theme";
import { ensureLocationPermission, placeName, preciseLocation } from "@/lib/location";
import { getHomeLocation, setHomeLocation, setLocationEnabled } from "@/lib/settings";
import { t } from "@/i18n";

const points = (): { icon: SFSymbol; title: string; text: string }[] => [
  { icon: "wand.and.stars", title: t("onboarding.location.pickedTitle"), text: t("onboarding.location.pickedText") },
  { icon: "iphone", title: t("onboarding.location.openTitle"), text: t("onboarding.location.openText") },
  { icon: "lock", title: t("onboarding.location.localTitle"), text: t("onboarding.location.localText") },
];

export default function OnboardingLocation() {
  const [granted, setGranted] = useState(false);
  const [asking, setAsking] = useState(false);
  const [home, setHome] = useState(getHomeLocation());
  const [settingHome, setSettingHome] = useState(false);
  const next = () => router.push("/onboarding/account");

  const ask = async () => {
    if (asking) return;
    setAsking(true);
    try {
      if (!(await ensureLocationPermission())) { next(); return; }
      setLocationEnabled(true);
      setGranted(true);
    } finally { setAsking(false); }
  };

  const setHomeHere = async () => {
    setSettingHome(true);
    try {
      const c = await preciseLocation();
      if (!c) { Alert.alert(t("onboarding.location.noFixTitle"), t("onboarding.location.noFixBody")); return; }
      const spot = { ...c, place: await placeName(c) };
      setHomeLocation(spot);
      setHome(spot);
    } finally { setSettingHome(false); }
  };

  const where = home ? home.place ?? `${home.lat.toFixed(4)}, ${home.lon.toFixed(4)}` : null;
  return (
    <OnboardingFrame step={3}
      title={granted ? t("onboarding.location.homeTitle") : t("onboarding.location.title")}
      subtitle={granted ? t("onboarding.location.homeSubtitle", { radius: HOME_RADIUS_M }) : t("onboarding.location.subtitle")}
      primary={{ label: !granted && asking ? t("onboarding.location.asking") : t("onboarding.continue"), onPress: granted ? next : () => void ask(), disabled: asking }}>
      {granted ? (
        <View style={styles.list}>
          <FadeIn delay={80} style={styles.point}>
            <View style={styles.badge}><SymbolView name="house" size={22} tintColor={C.tint} /></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.pointTitle}>{where ?? t("onboarding.location.notSet")}</Text>
              <Text style={styles.pointText}>{where ? t("onboarding.location.homeHere", { radius: HOME_RADIUS_M }) : t("onboarding.location.homeNone")}</Text>
            </View>
          </FadeIn>
          <Tap onPress={() => void setHomeHere()} disabled={settingHome} accessibilityRole="button"
            accessibilityLabel={home ? t("onboarding.location.useInsteadA11y") : t("onboarding.location.useA11y")}
            style={[styles.action, settingHome && { opacity: 0.4 }]}>
            <SymbolView name="location.fill" size={15} tintColor={C.tint} />
            <ButtonText style={styles.actionText}>{settingHome ? t("onboarding.location.reading") : home ? t("onboarding.location.useInstead") : t("onboarding.location.use")}</ButtonText>
          </Tap>
        </View>
      ) : (
        <View style={styles.list}>
          {points().map((p, i) => (
            <FadeIn key={p.title} delay={200 + i * 90} style={styles.point}>
              <View style={styles.badge}><SymbolView name={p.icon} size={22} tintColor={C.tint} /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.pointTitle}>{p.title}</Text>
                <Text style={styles.pointText}>{p.text}</Text>
              </View>
            </FadeIn>
          ))}
        </View>
      )}
    </OnboardingFrame>
  );
}

const styles = themed(() => StyleSheet.create({
  list: { gap: S.md, paddingTop: S.md },
  point: { flexDirection: "row", gap: S.md, alignItems: "center", backgroundColor: C.card, borderRadius: R.card, padding: S.md },
  badge: { width: 44, height: 44, borderRadius: R.md, backgroundColor: C.fill, alignItems: "center", justifyContent: "center" },
  pointTitle: { fontFamily: Fonts.rounded, fontSize: 17, fontWeight: "700", color: C.label },
  pointText: { fontSize: 15, color: C.secondary, marginTop: 2, lineHeight: 19 },
  action: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 44 },
  actionText: { fontFamily: Fonts.rounded, fontSize: 15, fontWeight: "600", color: C.tint },
}));
