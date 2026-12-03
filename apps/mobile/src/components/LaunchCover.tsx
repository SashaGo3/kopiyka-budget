import { useEffect, useState } from "react";
import { Animated, StyleSheet, useColorScheme } from "react-native";
import { THEMES, themeColors, themeOf } from "@kopiyka/core";
import { coverPainted, onReveal } from "@/lib/boot";
import { getTheme } from "@/lib/theme";
import { reduceMotion } from "@/lib/motion";

const MARK_WIDTH = 96;
const MARK_ASPECT = 288 / 389;

const body = require("../../assets/splash/kay-body.png");
const face = require("../../assets/splash/kay-face.png");

function coverColours(dark: boolean) {
  const theme = themeOf(getTheme());
  const roles = themeColors(theme);
  const pick = (v: string, fallback: string) => (v.startsWith("#") ? v : fallback);
  const side = dark ? 1 : 0;
  const bg = THEMES[theme.id][dark ? "dark" : "light"].bg;
  return { bg, face: pick(roles.tint[side], dark ? "#E6E3DA" : "#141413"), body: pick(roles.deep[side], dark ? "#6C6B67" : "#8A8984") };
}

export function LaunchCover() {
  const dark = useColorScheme() === "dark";
  const [colours] = useState(() => coverColours(dark));
  const [fade] = useState(() => new Animated.Value(1));
  const [gone, setGone] = useState(false);
  useEffect(() => onReveal(() => {
    Animated.timing(fade, { toValue: 0, duration: 260, useNativeDriver: true }).start(() => setGone(true));
  }), [fade]);
  if (gone) return null;
  const scale = reduceMotion() ? 1 : fade.interpolate({ inputRange: [0, 1], outputRange: [1.12, 1] });
  return (
    <Animated.View pointerEvents="none" onLayout={coverPainted} style={[StyleSheet.absoluteFill, styles.cover, { backgroundColor: colours.bg, opacity: fade }]}>
      <Animated.View style={[styles.mark, { transform: [{ scale }] }]}>
        <Animated.Image source={body} style={[StyleSheet.absoluteFill, styles.art, { tintColor: colours.body }]} />
        <Animated.Image source={face} style={[StyleSheet.absoluteFill, styles.art, { tintColor: colours.face }]} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  cover: { alignItems: "center", justifyContent: "center" },
  mark: { width: MARK_WIDTH, aspectRatio: MARK_ASPECT },
  art: { width: "100%", height: "100%", resizeMode: "contain" },
});
