import { useCallback, useEffect, useMemo, useState } from "react";
import { Linking, ScrollView, StyleSheet, View } from "react-native";
import { Stack, router, useFocusEffect } from "expo-router";
import { SymbolView } from "expo-symbols";
import * as Haptics from "expo-haptics";
import { HOME_RADIUS_M, listRows } from "@kopiyka/core";
import { Card, CategoryIcon, Footnote, Row, SectionHeader, Tap, ToggleRow } from "@/components/ui";
import { Alert } from "@/kit/Dialog";
import { C, S, themed } from "@/constants/theme";
import { useQuery } from "@/store";
import { newPickKey, usePickResult } from "@/store/pick";
import { getHomeLocation, getLocationEnabled, getLocationIgnoreIds, setHomeLocation, setLocationEnabled, setLocationIgnoreIds } from "@/lib/settings";
import { ensureLocationPermission, locationStatus, placeName, preciseLocation } from "@/lib/location";
import { catName } from "@/lib/names";
import { t } from "@/i18n";

/**
 * Settings → Location, on a screen of its own: the switch, home (where nothing is suggested), and
 * the categories that are never evidence of a place (DATA.md rule 7, `location_ignore`), listed one
 * per row so each can be seen and taken off, rather than one comma-separated line.
 */
export default function LocationSettingsScreen() {
  const prefs = useQuery(() => ({ on: getLocationEnabled(), home: getHomeLocation(), ignore: getLocationIgnoreIds() }));
  const cats = useQuery((db) => listRows(db, "categories", "deleted=0"));
  const ignored = useMemo(() => prefs.ignore.map((id) => cats.find((c) => c.id === id)).filter((c): c is NonNullable<typeof c> => !!c), [prefs.ignore, cats]);

  // Permission is read on every focus: the user may come back from the Settings app.
  const [perm, setPerm] = useState<"granted" | "denied" | "undetermined">("undetermined");
  const refresh = useCallback(() => { void locationStatus().then(setPerm); }, []);
  useEffect(refresh, [refresh]);
  useFocusEffect(refresh);
  const on = prefs.on && perm === "granted";
  const toggle = async (v: boolean) => {
    if (v && perm === "denied") { void Linking.openSettings(); return; }
    if (v && !(await ensureLocationPermission())) { refresh(); return; }
    setLocationEnabled(v);
    refresh();
  };

  const [readingHome, setReadingHome] = useState(false);
  const setHomeHere = async () => {
    setReadingHome(true);
    try {
      const c = await preciseLocation();
      if (!c) { Alert.alert(t("settings.home.noFixTitle"), t("settings.home.noFixMessage")); return; }
      setHomeLocation({ ...c, place: await placeName(c) });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } finally { setReadingHome(false); }
  };
  const pickHome = () => Alert.alert(t("settings.home.title"), t("settings.home.explain", { radius: HOME_RADIUS_M }), [
    { text: prefs.home ? t("settings.home.useCurrentInstead") : t("settings.home.useCurrent"), onPress: () => void setHomeHere() },
    ...(prefs.home ? [{ text: t("settings.home.forget"), style: "destructive" as const, onPress: () => setHomeLocation(null) }] : []),
    { text: t("common.cancel"), style: "cancel" as const },
  ]);

  const ignoreKey = useMemo(() => newPickKey("locignore"), []);
  usePickResult<string[]>(ignoreKey, useCallback((ids: string[]) => setLocationIgnoreIds(ids.filter((id) => id !== "none")), []));
  const addIgnored = () => router.push({ pathname: "/pick/categories", params: { key: ignoreKey, title: t("settings.locationIgnore.title"), selected: prefs.ignore.join(",") } });
  const remove = (id: string) => { void Haptics.selectionAsync(); setLocationIgnoreIds(prefs.ignore.filter((x) => x !== id)); };

  return (
    <>
      <Stack.Screen options={{ title: t("settings.section.location") }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 80 }}>
        <Card raised style={styles.first}>
          <ToggleRow icon="location" iconColor="#34C759" title={t("settings.location.title")} subtitle={perm === "denied" ? t("settings.location.denied") : t("settings.location.on")} value={on} onChange={(v) => void toggle(v)} />
        </Card>
        {on ? (
          <>
            <SectionHeader>{t("settings.home.title")}</SectionHeader>
            <Card raised>
              <Row icon="house" iconColor="#34C759" title={prefs.home ? (prefs.home.place ?? `${prefs.home.lat.toFixed(4)}, ${prefs.home.lon.toFixed(4)}`) : t("settings.home.useCurrent")}
                subtitle={readingHome ? t("settings.home.reading") : prefs.home ? t("settings.location.homeSet") : t("settings.home.unset")} onPress={readingHome ? undefined : pickHome} />
            </Card>
            <Footnote>{t("settings.home.explain", { radius: HOME_RADIUS_M })}</Footnote>

            <SectionHeader>{t("settings.locationIgnore.title")}</SectionHeader>
            <Card raised>
              {ignored.map((c, i) => (
                <Row key={c.id} title={catName(c)} style={i > 0 ? styles.divider : undefined}
                  left={<CategoryIcon name={catName(c)} icon={c.icon} color={c.color} size={28} />}
                  right={<Tap onPress={() => remove(c.id)} hitSlop={12} accessibilityRole="button" accessibilityLabel={t("settings.locationIgnore.removeA11y", { name: catName(c) })}>
                    <SymbolView name="minus.circle.fill" size={22} tintColor={C.red} />
                  </Tap>} />
              ))}
              <Row icon="plus" title={t("settings.locationIgnore.add")} onPress={addIgnored} style={ignored.length ? styles.divider : undefined} />
            </Card>
            <Footnote>{t("settings.locationIgnore.hint")}</Footnote>
          </>
        ) : <View />}
      </ScrollView>
    </>
  );
}

const styles = themed(() => StyleSheet.create({
  first: { marginTop: S.lg },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
}));
