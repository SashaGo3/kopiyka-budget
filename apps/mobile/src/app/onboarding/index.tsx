import { useCallback, useEffect, useRef, useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { Alert } from "@/kit/Dialog";
import { router, useFocusEffect } from "expo-router";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { eraseAll, listRows } from "@kopiyka/core";
import { db } from "@/db";
import { mutate } from "@/store";
import { OnboardingFrame } from "@/components/Onboarding";
import { FadeIn, Tap } from "@/components/ui";
import { reduceMotion } from "@/lib/motion";
import { C, R, S, themed, Fonts } from "@/constants/theme";
import { pickAndImport } from "@/lib/importers";
import { errorText } from "@/lib/errors";
import { setOnboarded } from "@/lib/onboarding";
import { markBooted } from "@/lib/boot";
import { findRestorable, markContainerSeen, restoreBackup, type BackupEntry } from "@/lib/backup";
import { humanDayTime } from "@/lib/dates";
import { newPickKey, usePickResult } from "@/store/pick";
import { LANGUAGES, deviceLanguage, getLanguage, isFollowingDevice, setLanguage, t, type LanguageCode } from "@/i18n";

const points = (): { icon: SFSymbol; title: string; text: string }[] => [
  { icon: "iphone", title: t("onboarding.welcome.localTitle"), text: t("onboarding.welcome.localText") },
  { icon: "applewatch", title: t("onboarding.welcome.quickTitle"), text: t("onboarding.welcome.quickText") },
  { icon: "icloud", title: t("onboarding.welcome.icloudTitle"), text: t("onboarding.welcome.icloudText") },
];

const ownName = (code: string) => LANGUAGES.find((l) => l.code === code)?.name ?? code;

const LOOK_EVERY_MS = 4_000;
const LOOK_FOR_MS = 2 * 60_000;

export default function Welcome() {
  const [busy, setBusy] = useState(false);
  const [cloud, setCloud] = useState<"idle" | "restoring">("idle");
  const working = useRef(false);
  useEffect(() => { markBooted(); }, []);
  const [langKey] = useState(() => newPickKey("oblanguage"));
  usePickResult<string>(langKey, useCallback((v: string) => {
    setTimeout(() => setLanguage(v === "system" ? null : (v as LanguageCode)), 450);
  }, []));
  const pickLanguage = () => router.push({ pathname: "/pick/option", params: {
    key: langKey, title: t("common.language.title"), selected: isFollowingDevice() ? "system" : getLanguage(),
    options: JSON.stringify([
      { value: "system", label: t("common.language.system"), subtitle: ownName(deviceLanguage()), emoji: "📱" },
      ...LANGUAGES.map((l) => ({ value: l.code, label: l.name, subtitle: l.code === getLanguage() ? undefined : l.english, emoji: l.flag })),
    ]) } });
  const enter = () => {
    setOnboarded();
    router.replace(listRows(db, "accounts", "deleted=0").length > 0 ? "/transactions" : "/onboarding/account");
  };
  const restore = async () => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      const summary = await pickAndImport({ confirm: false });
      if (!summary) return;
      await markContainerSeen();
      Alert.alert(t("onboarding.restore.done"), summary, [{ text: t("onboarding.restore.continue"), onPress: enter }]);
    } catch (e) { Alert.alert(t("onboarding.restore.failed"), errorText(e)); }
    finally { working.current = false; setBusy(false); }
  };

  const autoRestore = useCallback(async (f: BackupEntry) => {
    working.current = true;
    setCloud("restoring");
    try {
      const summary = await restoreBackup(f, "merge", { photos: "background" });
      await markContainerSeen();
      Alert.alert(t("onboarding.welcome.cloudRestored"), t("onboarding.welcome.cloudRestoredBody", { date: humanDayTime(f.day), summary }), [
        { text: t("onboarding.welcome.startFresh"), style: "destructive", onPress: () => { mutate((d) => eraseAll(d, { everywhere: false })); working.current = false; setCloud("idle"); } },
        { text: t("onboarding.restore.continue"), onPress: enter },
      ]);
    } catch {
      working.current = false;
      setCloud("idle");
    }
  }, []);

  useFocusEffect(useCallback(() => {
    let alive = true, timer: ReturnType<typeof setTimeout> | undefined;
    const until = Date.now() + LOOK_FOR_MS;
    const look = async () => {
      if (!alive) return;
      const found = working.current ? null : await findRestorable().catch(() => null);
      if (!alive) return;
      if (found) void autoRestore(found);
      else if (Date.now() < until) timer = setTimeout(() => void look(), LOOK_EVERY_MS);
    };
    void look();
    return () => { alive = false; clearTimeout(timer); };
  }, [autoRestore]));

  return (
    <OnboardingFrame step={1} title={t("onboarding.welcome.title")} subtitle={t("onboarding.welcome.subtitle")}
      primary={cloud === "restoring"
        ? { label: t("onboarding.welcome.restoringCloud"), onPress: () => {}, disabled: true }
        : { label: t("onboarding.welcome.start"), onPress: () => router.push("/onboarding/theme") }}
      secondary={cloud === "restoring" ? undefined : { label: busy ? t("onboarding.restore.busy") : t("onboarding.welcome.restore"), onPress: () => void restore() }}>
      <View style={styles.hero}>
        <Image source={require("../../../assets/images/icon.png")} style={styles.icon} accessibilityIgnoresInvertColors />
      </View>
      <View style={styles.points}>
        {points().map((p, i) => (
          <FadeIn key={p.title} delay={reduceMotion() ? 0 : 200 + i * 90} style={styles.point}>
            <View style={styles.badge}><SymbolView name={p.icon} size={22} tintColor={C.tint} /></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.pointTitle}>{p.title}</Text>
              <Text style={styles.pointText}>{p.text}</Text>
            </View>
          </FadeIn>
        ))}
      </View>
      <Tap onPress={pickLanguage} hitSlop={8} accessibilityRole="button" accessibilityLabel={t("onboarding.welcome.languageA11y", { name: ownName(getLanguage()) })}
        style={styles.language}>
        <SymbolView name="globe" size={15} tintColor={C.secondary} />
        <Text style={styles.languageText}>{ownName(getLanguage())}</Text>
        <SymbolView name="chevron.up.chevron.down" size={11} tintColor={C.tertiary} />
      </Tap>
    </OnboardingFrame>
  );
}

const styles = themed(() => StyleSheet.create({
  hero: { alignItems: "center", paddingVertical: S.xl },
  icon: { width: 112, height: 112, borderRadius: R.xl },
  points: { gap: S.md },
  point: { flexDirection: "row", gap: S.md, alignItems: "center", backgroundColor: C.card, borderRadius: R.card, padding: S.md },
  badge: { width: 44, height: 44, borderRadius: R.md, backgroundColor: C.fill, alignItems: "center", justifyContent: "center" },
  pointTitle: { fontFamily: Fonts.rounded, fontSize: 17, fontWeight: "700", color: C.label },
  pointText: { fontSize: 15, color: C.secondary, marginTop: 2 },
  language: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, alignSelf: "center", minHeight: 44, marginTop: S.md, paddingHorizontal: S.md },
  languageText: { fontFamily: Fonts.rounded, fontSize: 15, fontWeight: "600", color: C.secondary },
}));
