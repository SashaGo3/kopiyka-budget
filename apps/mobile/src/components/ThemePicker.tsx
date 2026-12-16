import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import * as Haptics from "expo-haptics";
import { SEASON_THEME, THEMES, THEME_IDS, inSeason, themeOffered, type ThemeId, type ThemeSide } from "@kopiyka/core";
import { Image } from "expo-image";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { ButtonText, Card, Segmented, Tap } from "@/components/ui";
import { C, S, themed, Fonts } from "@/constants/theme";
import { getAppIcon, setAppIcon } from "@/lib/bridge";
import { getTheme, switchAppearance, switchTheme, useAppearance, type AppearanceChoice, type TapPoint } from "@/lib/theme";
import { t } from "@/i18n";

export function themeName(id: ThemeId): string {
  return t(`theme.name.${id}`);
}

export function appearanceName(a: AppearanceChoice): string {
  return t(`theme.appearance.${a || "auto"}`);
}

export function AppearancePicker() {
  const appearance = useAppearance();
  const options: { value: AppearanceChoice; label: string }[] = [
    { value: "", label: appearanceName("") },
    { value: "light", label: appearanceName("light") },
    { value: "dark", label: appearanceName("dark") },
  ];
  const touch = useRef<TapPoint | undefined>(undefined);
  return (
    <View style={styles.appearance} onTouchStart={(e) => { touch.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY }; }}>
      <Segmented value={appearance} options={options} onChange={(v) => { void Haptics.selectionAsync(); void switchAppearance(v, touch.current); }} />
    </View>
  );
}

const SEASON_ICONS = ["pine", "red", "gold"] as const;

const ICON_PREVIEW: Record<string, number> = {
  graphite: require("@/../assets/icons/preview/graphite.png"),
  siri: require("@/../assets/icons/preview/siri.png"),
  tadeusz: require("@/../assets/icons/preview/tadeusz.png"),
  catppuccin: require("@/../assets/icons/preview/catppuccin.png"),
  "santa-pine": require("@/../assets/icons/preview/santa-pine.png"),
  "santa-red": require("@/../assets/icons/preview/santa-red.png"),
  "santa-gold": require("@/../assets/icons/preview/santa-gold.png"),
};

function iconChoices(now: Date): { id: string; name: string }[] {
  const themes = THEME_IDS.filter((id) => id !== SEASON_THEME).map((id) => ({ id: id as string, name: themeName(id) }));
  if (!inSeason(now)) return themes;
  return [...SEASON_ICONS.map((v) => ({ id: `${SEASON_THEME}-${v}`, name: t(`theme.icon.santa.${v}`) })), ...themes];
}

function offeredThemes(now: Date): ThemeId[] {
  const ids = THEME_IDS.filter((id) => themeOffered(id, now));
  return [...ids.filter((id) => id === SEASON_THEME), ...ids.filter((id) => id !== SEASON_THEME)];
}

export function AppIconPicker() {
  const [icon, setIcon] = useState<string | null>(null);
  useEffect(() => { void getAppIcon().then(setIcon); }, []);
  const pick = (id: string) => {
    if (id === icon) return;
    void Haptics.selectionAsync();
    const before = icon;
    setIcon(id);
    setAppIcon(id).catch(() => setIcon(before));
  };
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.icons}>
      {iconChoices(new Date()).map(({ id, name }) => {
        const on = id === icon;
        return (
          <Tap key={id} onPress={() => pick(id)} accessibilityRole="button" accessibilityState={{ selected: on }}
            accessibilityLabel={t("theme.icon.a11y", { name })} style={styles.iconCell}>
            <View style={[styles.iconRing, on && styles.iconRingOn]}>
              <Image source={ICON_PREVIEW[id]} style={styles.icon} />
            </View>
            <ButtonText fit={3} style={[styles.iconName, on && styles.nameOn]}>{name}</ButtonText>
          </Tap>
        );
      })}
    </ScrollView>
  );
}

function Preview({ side, label }: { side: ThemeSide; label: string }) {
  return (
    <View style={[tile.screen, { backgroundColor: side.bg, borderColor: side.border }]} accessibilityLabel={label}>
      <View style={[tile.card, { backgroundColor: side.card }]}>
        <View style={[tile.line, { width: "72%", height: 4, backgroundColor: side.text }]} />
        <View style={[tile.line, { width: "48%", backgroundColor: side.muted }]} />
        <View style={tile.pills}>
          <View style={[tile.pill, { backgroundColor: side.red }]} />
          <View style={[tile.pill, { backgroundColor: side.green }]} />
        </View>
      </View>
      <View style={[tile.button, { backgroundColor: side.fill ?? side.accent }]}>
        <View style={[tile.line, { width: "44%", backgroundColor: side.onAccent }]} />
      </View>
    </View>
  );
}

function ThemeName({ name, on }: { name: string; on: boolean }) {
  const bold = useSharedValue(on ? 1 : 0);
  useEffect(() => { bold.value = withTiming(on ? 1 : 0, { duration: 220 }); }, [on, bold]);
  const boldStyle = useAnimatedStyle(() => ({ opacity: bold.value }));
  const regularStyle = useAnimatedStyle(() => ({ opacity: 1 - bold.value }));
  return (
    <View style={styles.nameBox}>
      <Animated.Text style={[styles.name, regularStyle]}>{name}</Animated.Text>
      <Animated.Text style={[styles.name, styles.nameOn, styles.nameOver, boldStyle]} accessible={false}>{name}</Animated.Text>
    </View>
  );
}

export function ThemePicker() {
  const [picked, setPicked] = useState<ThemeId | null>(getTheme);
  const pick = (id: ThemeId, at: TapPoint) => {
    if (id === picked) return;
    setPicked(null);
    void Haptics.selectionAsync();
    void switchTheme(id, at).catch(() => {}).finally(() => setPicked(getTheme()));
  };
  return (
    <>
    <AppearancePicker />
    <Card>
      {offeredThemes(new Date()).map((id, i) => {
        const theme = THEMES[id];
        const on = id === picked;
        return (
          <Pressable key={id} onPress={(e) => pick(id, { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY })} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={themeName(id)}
            style={({ pressed }) => [styles.row, i > 0 && styles.divider, pressed && { backgroundColor: C.fill }]}>
            <View style={styles.previews} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Preview side={theme.light} label={t("theme.light")} />
              <Preview side={theme.dark} label={t("theme.dark")} />
            </View>
            <ThemeName name={themeName(id)} on={on} />
          </Pressable>
        );
      })}
    </Card>
    </>
  );
}

const tile = StyleSheet.create({
  screen: { width: 54, height: 80, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, padding: 5, justifyContent: "space-between", overflow: "hidden" },
  card: { borderRadius: 5, padding: 5, gap: 4 },
  line: { height: 3, borderRadius: 2 },
  pills: { flexDirection: "row", gap: 3, marginTop: 1 },
  pill: { width: 14, height: 6, borderRadius: 3 },
  button: { height: 13, borderRadius: 7, alignItems: "center", justifyContent: "center" },
});

const styles = themed(() => StyleSheet.create({
  appearance: { paddingHorizontal: S.lg, marginBottom: S.md },
  icons: { paddingHorizontal: S.lg, gap: S.md, paddingBottom: S.sm },
  iconCell: { alignItems: "center", width: 76, gap: 6 },
  iconRing: { padding: 3, borderRadius: 19, borderWidth: 2, borderColor: "transparent" },
  iconRingOn: { borderColor: C.tint },
  icon: { width: 56, height: 56, borderRadius: 13 },
  iconName: { alignSelf: "stretch", textAlign: "center", fontSize: 12, color: C.secondary },
  row: { flexDirection: "row", alignItems: "center", gap: S.md, paddingHorizontal: S.lg, paddingVertical: S.md },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  previews: { flexDirection: "row", gap: S.sm },
  nameBox: { flex: 1 },
  name: { fontFamily: Fonts.rounded, fontSize: 17, color: C.label },
  nameOver: { position: "absolute", left: 0, top: 0 },
  nameOn: { fontFamily: Fonts.rounded, fontWeight: "600" },
}));
