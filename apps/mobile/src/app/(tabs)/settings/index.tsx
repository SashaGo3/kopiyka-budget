import { useCallback, useEffect, useMemo, useState } from "react";
import { useTabBarScroll } from "@/kit/tabBarMotion";
import { usePerfJank, usePerfScreen } from "@/lib/perf";
import { Linking, ScrollView, StyleSheet, Text } from "react-native";
import { Alert } from "@/kit/Dialog";
import { Stack, router, useFocusEffect } from "expo-router";
import { formatMinor, listRows, personBalances } from "@kopiyka/core";
import { useQuery , notifyChange } from "@/store";
import { newPickKey, usePickResult } from "@/store/pick";
import { Card, Row, SectionHeader, ToggleRow } from "@/components/ui";
import { getPeriodStartDay, setPeriodStartDay } from "@/lib/period";
import { C, S, Type, themed } from "@/constants/theme";
import { APP_MARKETING_VERSION, APP_VERSION, privacyPolicyUrl, termsUrl } from "@/constants/app";
import { releasesToRead } from "@/lib/whatsNew";
import { AUTOMATION_MIN_IOS, AUTOMATION_SUPPORTED } from "@/constants/features";
import { lastBackupLine, useBackupState } from "@/lib/backup";
import { getLocationEnabled, getShowBalance, getShowPerDay, setShowBalance, setShowPerDay } from "@/lib/settings";
import { locationStatus } from "@/lib/location";
import { eventIcon, tripLine, tripLook, useActiveTrip, useTripStats } from "@/lib/travel";
import { dayMonth, humanDayTime } from "@/lib/dates";
import { appearanceName, themeName } from "@/components/ThemePicker";
import { useAppearance, useTheme } from "@/lib/theme";
import { setPrivate, usePrivate } from "@/lib/privacy";
import { LANGUAGES, deviceLanguage, getLanguage, isFollowingDevice, setLanguage, t, type LanguageCode } from "@/i18n";

const ordinal = (day: number) => t("settings.startDay.ordinal", { day });

export default function SettingsScreen() {
  const onTabScroll = useTabBarScroll();
  usePerfScreen("settings"); usePerfJank("settings");
  const appearance = useAppearance();
  const priv = usePrivate();
  const theme = useTheme();
  const backup = useBackupState();
  const prefs = useQuery(() => ({ startDay: getPeriodStartDay(), location: getLocationEnabled(), showBalance: getShowBalance(), showPerDay: getShowPerDay() }));
  const counts = useQuery((db) => {
    const balances = personBalances(db);
    const debtCurrencies = new Set(balances.map((b) => b.currency));
    const debtNet = debtCurrencies.size === 1 ? { currency: balances[0]!.currency, net: balances.reduce((a, b) => a + b.owed_minor, 0) } : null;
    return {
      accounts: listRows(db, "accounts").length,
      categories: listRows(db, "categories").length,
      tags: listRows(db, "tags").length,
      recurring: listRows(db, "recurring_rules", "deleted=0 AND active=1").length,
      tx: db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM transactions WHERE deleted=0`)?.n ?? 0,
      debts: new Set(balances.map((b) => b.person_id)).size,
      debtNet,
    };
  });
  const debtSubtitle = (() => {
    if (!counts.debts) return t("settings.debts.none");
    const open = t("settings.debts.open", { count: counts.debts });
    if (!counts.debtNet) return open;
    const diff = counts.debtNet.net;
    if (!diff) return open;
    const amount = `${formatMinor(Math.abs(diff), counts.debtNet.currency)} ${counts.debtNet.currency}`;
    return diff > 0 ? t("settings.debts.owedToYou", { open, amount }) : t("settings.debts.youOwe", { open, amount });
  })();
  const keys = useMemo(() => ({ day: newPickKey("startday"), custom: newPickKey("startcustom") }), []);
  const setDay = useCallback((v: string) => { setPeriodStartDay(Number(v)); notifyChange(); }, []);
  usePickResult<string>(keys.custom, setDay);
  usePickResult<string>(keys.day, useCallback((v: string) => {
    if (v !== "custom") { setDay(v); return; }
    setTimeout(() => router.push({ pathname: "/pick/option", params: { key: keys.custom, title: t("settings.startDay.pickDay"), selected: String(getPeriodStartDay()),
      options: JSON.stringify(Array.from({ length: 28 }, (_, i) => ({ value: String(i + 1), label: ordinal(i + 1) }))) } }), 450);
  }, [keys.custom, setDay]));
  const pickDay = () => router.push({ pathname: "/pick/option", params: { key: keys.day, title: t("settings.startDay.title"), selected: prefs.startDay === 1 || prefs.startDay === 15 ? String(prefs.startDay) : "custom",
    options: JSON.stringify([{ value: "1", label: ordinal(1), subtitle: t("settings.startDay.calendarMonth") }, { value: "15", label: ordinal(15), subtitle: t("settings.startDay.midMonth") }, { value: "custom", label: t("settings.startDay.customLabel"), subtitle: prefs.startDay !== 1 && prefs.startDay !== 15 ? t("settings.startDay.currently", { ordinal: ordinal(prefs.startDay) }) : t("settings.startDay.anyDay") }]) } });
  const langKey = useMemo(() => newPickKey("language"), []);
  usePickResult<string>(langKey, useCallback((v: string) => {
    setTimeout(() => setLanguage(v === "system" ? null : (v as LanguageCode)), 450);
  }, []));
  const ownName = (code: string) => LANGUAGES.find((l) => l.code === code)?.name ?? code;
  const pickLanguage = () => router.push({ pathname: "/pick/option", params: {
    key: langKey, title: t("common.language.title"), selected: isFollowingDevice() ? "system" : getLanguage(),
    options: JSON.stringify([
      { value: "system", label: t("common.language.system"), subtitle: ownName(deviceLanguage()), emoji: "📱" },
      ...LANGUAGES.map((l) => ({ value: l.code, label: l.name, subtitle: l.code === getLanguage() ? undefined : l.english, emoji: l.flag })),
    ]) } });
  const languageLine = isFollowingDevice() ? t("common.language.systemNow", { name: ownName(getLanguage()) }) : ownName(getLanguage());
  const trip = useActiveTrip();
  const tripStats = useTripStats(trip);
  const [perm, setPerm] = useState<{ loc: "granted" | "denied" | "undetermined" }>({ loc: "undetermined" });
  const refreshPerm = useCallback(() => { void locationStatus().then((loc) => setPerm({ loc })); }, []);
  useEffect(refreshPerm, [refreshPerm]);
  useFocusEffect(refreshPerm);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const askDemo = () => Alert.alert(t("settings.about.testDataTitle"), t("settings.about.testDataBody"), [
    { text: t("common.cancel"), style: "cancel" },
    { text: t("settings.about.testDataAction"), style: "destructive", onPress: () => {
      if (!__DEV__) return;
      setLoadingDemo(true);
      const { loadDemoData } = require("@/lib/demo") as typeof import("@/lib/demo"); // eslint-disable-line @typescript-eslint/no-require-imports
      void loadDemoData()
        .then((r) => Alert.alert(t("settings.about.testDataDone"), r.safety ? `${r.summary}\n\n${t("settings.about.testDataSafety", { name: r.safety })}` : r.summary))
        .catch((e: Error) => Alert.alert(t("settings.about.testDataFailed"), e.message))
        .finally(() => setLoadingDemo(false));
    } },
  ]);
  const inventory = t("settings.data.inventory", { count: counts.tx });
  const backupLine = !backup.supported ? inventory
    : backup.busy ? t("settings.data.backingUp")
    : backup.error ? t("settings.data.failed", { error: backup.error })
    : !backup.enabled ? t("settings.data.off", { inventory })
    : backup.last ? (backup.icloud ? lastBackupLine(backup.last.at) : t("settings.data.local", { last: lastBackupLine(backup.last.at) }))
    : t("settings.data.none", { inventory });
  const tripSubtitle = !tripStats ? t("settings.travel.off")
    : tripStats.days_left === 0 && trip?.ends ? t("settings.travel.onPlanned", { trip: tripLine(tripStats), date: humanDayTime(trip.ends) })
    : t("settings.travel.on", { trip: tripLine(tripStats) });
  const startDaySubtitle = prefs.startDay === 1 ? t("settings.startDay.calendar")
    : t("settings.startDay.custom", { ordinal: ordinal(prefs.startDay), from: dayMonth(prefs.startDay, 8), to: dayMonth(prefs.startDay - 1, 9) });

  return (
    <>
      <Stack.Screen options={{ title: t("settings.title"), headerLargeTitle: true }} />
      <ScrollView onScroll={onTabScroll} scrollEventThrottle={16} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 180 }}>
        <SectionHeader>{t("settings.section.tracking")}</SectionHeader>
        <Card raised>
          <Row icon="creditcard" title={t("settings.accounts.title")} subtitle={t("settings.accounts.subtitle", { count: counts.accounts })} onPress={() => router.push("/settings/accounts")} />
          <Row icon="folder" iconColor="#FF9F0A" title={t("settings.categories.title")} subtitle={t("settings.categories.subtitle", { count: counts.categories })} onPress={() => router.push("/settings/categories")} style={styles.divider} />
          <Row icon="number" iconColor="#5E5CE6" title={t("settings.tags.title")} subtitle={t("settings.tags.subtitle", { count: counts.tags })} onPress={() => router.push("/settings/tags")} style={styles.divider} />
          <Row icon="repeat" iconColor="#30D158" title={t("settings.recurring.title")} subtitle={t("settings.recurring.subtitle", { count: counts.recurring })} onPress={() => router.push("/settings/recurring")} style={styles.divider} />
          <Row icon="arrow.left.arrow.right.circle" iconColor="#FF9500" title={t("settings.debts.title")} subtitle={debtSubtitle} onPress={() => router.push("/settings/debts")} style={styles.divider} />
          <Row icon={(trip ? eventIcon(trip) : tripLook("event")).icon} iconColor={(trip ? eventIcon(trip) : tripLook("event")).color} title={t("settings.travel.title")} style={styles.divider} onPress={() => router.push("/settings/travel")}
            subtitle={tripSubtitle} />
        </Card>
        <SectionHeader>{t("settings.section.preferences")}</SectionHeader>
        <Card raised>
          <Row icon="paintpalette" iconColor="#AF52DE" title={t("theme.title")} subtitle={appearance ? `${themeName(theme)} · ${appearanceName(appearance)}` : themeName(theme)} onPress={() => router.push("/settings/theme")} />
          <Row icon="globe" iconColor="#0A84FF" title={t("common.language.title")} subtitle={languageLine} onPress={pickLanguage} style={styles.divider} />
          <Row icon="calendar" iconColor="#FF9F0A" title={t("settings.startDay.title")} subtitle={startDaySubtitle} onPress={pickDay} style={styles.divider} />
          <Row icon="location" iconColor="#34C759" title={t("settings.section.location")} onPress={() => router.push("/settings/location")} style={styles.divider}
            subtitle={perm.loc === "denied" ? t("settings.location.denied") : prefs.location && perm.loc === "granted" ? t("settings.location.on") : t("settings.location.off")} />
          <ToggleRow icon="eye" iconColor="#0A84FF" title={t("settings.showBalance.title")} subtitle={prefs.showBalance ? t("settings.showBalance.on") : t("settings.showBalance.off")} value={prefs.showBalance} onChange={setShowBalance} style={styles.divider} />
          <ToggleRow icon="calendar.badge.clock" iconColor="#34C759" title={t("settings.showPerDay.title")} subtitle={prefs.showPerDay ? t("settings.showPerDay.on") : t("settings.showPerDay.off")} value={prefs.showPerDay} onChange={setShowPerDay} style={styles.divider} />
          <ToggleRow icon="eye.slash" iconColor="#8E8E93" title={t("settings.private.title")} subtitle={priv ? t("settings.private.on") : t("settings.private.off")} value={priv} onChange={setPrivate} style={styles.divider} />
        </Card>
        <SectionHeader>{t("settings.section.dataAutomation")}</SectionHeader>
        <Card raised>
          <Row icon="externaldrive" iconColor="#8E8E93" title={t("settings.data.title")} subtitle={backupLine} onPress={() => router.push("/settings/data")} />
          <Row icon="bell.badge" iconColor="#FF9F0A" title={t("settings.shortcut.title")} badge={t("settings.shortcut.beta")} style={styles.divider}
            subtitle={AUTOMATION_SUPPORTED ? t("settings.shortcut.subtitle") : t("settings.shortcut.subtitleOld", { version: AUTOMATION_MIN_IOS })} onPress={() => router.push("/settings/shortcut")} />
        </Card>
        <SectionHeader>{t("settings.section.about")}</SectionHeader>
        <Card raised>
          <Row icon="hand.raised" iconColor="#8E8E93" title={t("settings.about.privacy")} subtitle={t("settings.about.privacySubtitle")}
            onPress={() => { void Linking.openURL(privacyPolicyUrl()); }} />
          <Row icon="doc.text" iconColor="#8E8E93" title={t("settings.about.terms")} subtitle={t("settings.about.termsSubtitle")}
            onPress={() => { void Linking.openURL(termsUrl()); }} style={styles.divider} />
          {releasesToRead().length ? <Row icon="sparkles" iconColor="#8E8E93" title={t("settings.about.whatsNew")} subtitle={t("settings.about.whatsNewSubtitle", { version: APP_MARKETING_VERSION })} onPress={() => router.push("/whats-new")} style={styles.divider} /> : null}
          {__DEV__ ? <Row icon="stethoscope" iconColor="#8E8E93" title={t("settings.about.diagnostics")} subtitle={t("settings.about.diagnosticsSubtitle")} onPress={() => router.push("/settings/diagnostics")} style={styles.divider} /> : null}
          {__DEV__ ? <Row icon="tray.and.arrow.down" iconColor="#8E8E93" title={t("settings.about.testData")} subtitle={loadingDemo ? t("settings.about.testDataLoading") : t("settings.about.testDataSubtitle")} onPress={loadingDemo ? undefined : askDemo} style={styles.divider} /> : null}
        </Card>
        <Text style={styles.foot}>{backup.enabled && backup.icloud ? t("settings.footICloud") : t("settings.foot")}</Text>
        <Text style={styles.version} selectable>{t("settings.version", { version: APP_VERSION })}</Text>
      </ScrollView>
    </>
  );
}

const styles = themed(() => StyleSheet.create({
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  foot: { ...Type.footnote, color: C.tertiary, textAlign: "center", marginTop: S.xxl, paddingHorizontal: S.xl },
  version: { ...Type.footnote, color: C.tertiary, textAlign: "center", marginTop: S.sm, fontVariant: ["tabular-nums"] },
}));
