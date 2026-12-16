import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { SymbolView } from "expo-symbols";
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming, type SharedValue } from "react-native-reanimated";
import { SEASON_THEME } from "@kopiyka/core";
import { C, Festive, R, S, themed } from "@/constants/theme";
import { useTheme } from "@/lib/theme";

const TWINKLE_MS = 2400;
const BULBS = 13;
const SWAG = 7;

export function useFestive(): boolean {
  return useTheme() === SEASON_THEME;
}

function useTwinkle(): SharedValue<number> {
  const still = useReducedMotion();
  const t = useSharedValue(0);
  useEffect(() => {
    if (still) { t.value = 0; return; }
    t.value = withRepeat(withTiming(1, { duration: TWINKLE_MS, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(t);
  }, [still, t]);
  return t;
}

function Glow({ t, phase, style, children }: { t: SharedValue<number>; phase: number; style: object; children?: React.ReactNode }) {
  const glow = useAnimatedStyle(() => ({ opacity: 0.68 + 0.32 * Math.cos(2 * Math.PI * (t.value + phase)) }));
  return <Animated.View style={[style, glow]}>{children}</Animated.View>;
}

export function Garland() {
  const t = useTwinkle();
  return (
    <View style={styles.garland} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none">
      {Array.from({ length: BULBS }, (_, i) => (
        <View key={i} style={[styles.bulb, { marginTop: Math.round(8 * Math.sin((Math.PI * (i % (SWAG - 1))) / (SWAG - 1))) }]}>
          <View style={styles.cap} />
          <Glow t={t} phase={(i % 4) / 4} style={[styles.glass, { backgroundColor: Festive.bulbs[i % Festive.bulbs.length] }]} />
        </View>
      ))}
    </View>
  );
}

const TIERS = [{ w: 44, h: 28 }, { w: 62, h: 32 }, { w: 80, h: 36 }];
const BAUBLES = [{ x: 34, y: 30 }, { x: 46, y: 50 }, { x: 22, y: 62 }, { x: 54, y: 82 }, { x: 16, y: 88 }, { x: 38, y: 74 }];

export function FestiveTree() {
  const t = useTwinkle();
  return (
    <View style={styles.treeWrap} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none">
      <View style={styles.tree}>
        <Glow t={t} phase={0} style={styles.star}><SymbolView name="star.fill" size={20} tintColor={Festive.star} /></Glow>
        {TIERS.map((tier, i) => (
          <View key={i} style={[styles.tier, { marginTop: i ? -12 : 0, borderLeftWidth: tier.w / 2, borderRightWidth: tier.w / 2, borderBottomWidth: tier.h, borderBottomColor: Festive.pine }]} />
        ))}
        <View style={styles.trunk} />
        {BAUBLES.map((b, i) => (
          <Glow key={i} t={t} phase={i / BAUBLES.length} style={[styles.bauble, { left: b.x, top: b.y, backgroundColor: Festive.baubles[i % Festive.baubles.length] }]} />
        ))}
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  garland: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: S.lg, height: 30 },
  bulb: { alignItems: "center" },
  cap: { width: 5, height: 4, borderRadius: 1, backgroundColor: Festive.cap },
  glass: { width: 10, height: 13, borderRadius: R.pill },
  treeWrap: { alignItems: "center", paddingTop: S.xl },
  tree: { width: 80, alignItems: "center" },
  star: { marginBottom: -4, zIndex: 1 },
  tier: { width: 0, height: 0, borderLeftColor: "transparent", borderRightColor: "transparent" },
  trunk: { width: 14, height: 12, borderBottomLeftRadius: 3, borderBottomRightRadius: 3, backgroundColor: Festive.trunk },
  bauble: { position: "absolute", width: 8, height: 8, borderRadius: R.pill },
}));
