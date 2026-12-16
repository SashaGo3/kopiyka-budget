import { useEffect, useState } from "react";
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

const WIRE_TOP = 4;
const SAG = 9;
const STEPS = 4;
const PAD = 16;

function wireY(x: number, width: number): number {
  const span = (width - 2 * PAD) / Math.ceil((BULBS - 1) / (SWAG - 1));
  const f = ((x - PAD) % span) / span;
  return WIRE_TOP + SAG * Math.sin(Math.PI * f);
}

function wire(width: number): { x: number; y: number; len: number; deg: number }[] {
  const n = (BULBS - 1) * STEPS;
  const step = (width - 2 * PAD) / n;
  return Array.from({ length: n }, (_, i) => {
    const x0 = PAD + i * step, x1 = x0 + step;
    const y0 = wireY(x0, width), y1 = i === n - 1 ? WIRE_TOP : wireY(x1, width);
    const len = Math.hypot(x1 - x0, y1 - y0);
    return { x: (x0 + x1) / 2 - len / 2, y: (y0 + y1) / 2, len: len + 0.6, deg: (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI };
  });
}

function Bulb({ t, i, x, y }: { t: SharedValue<number>; i: number; x: number; y: number }) {
  const color = Festive.bulbs[i % Festive.bulbs.length];
  const phase = (i % 4) / 4;
  const halo = useAnimatedStyle(() => ({ opacity: 0.55 + 0.45 * (0.5 + 0.5 * Math.cos(2 * Math.PI * (t.value + phase))) }));
  return (
    <View style={[styles.bulb, { left: x - BULB_W / 2, top: y }]}>
      <Animated.View style={[styles.halo, halo]}>
        <View style={[styles.haloOuter, { backgroundColor: color }]} />
        <View style={[styles.haloMid, { backgroundColor: color }]} />
        <View style={[styles.haloInner, { backgroundColor: color }]} />
      </Animated.View>
      <View style={styles.cap} />
      <View style={[styles.glass, { backgroundColor: color }]}>
        <View style={styles.core} />
        <View style={styles.shine} />
      </View>
    </View>
  );
}

const BULB_W = 28;

export function Garland() {
  const t = useTwinkle();
  const [width, setWidth] = useState(0);
  const step = (width - 2 * PAD) / (BULBS - 1);
  return (
    <View style={styles.garland} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none">
      {width > 0 ? wire(width).map((w, i) => (
        <View key={`w${i}`} style={[styles.wire, { left: w.x, top: w.y, width: w.len, transform: [{ rotate: `${w.deg}deg` }] }]} />
      )) : null}
      {width > 0 ? Array.from({ length: BULBS }, (_, i) => {
        const x = PAD + i * step;
        return <Bulb key={i} t={t} i={i} x={x} y={i === BULBS - 1 ? WIRE_TOP : wireY(x, width)} />;
      }) : null}
    </View>
  );
}

const TIERS = [{ w: 44, h: 28 }, { w: 62, h: 32 }, { w: 80, h: 36 }];
const BAUBLES = [{ x: 34, y: 30 }, { x: 46, y: 50 }, { x: 28, y: 64 }, { x: 52, y: 74 }, { x: 20, y: 76 }, { x: 38, y: 74 }];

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
  garland: { height: 38 },
  wire: { position: "absolute", height: 1.5, borderRadius: R.pill, backgroundColor: Festive.wire },
  bulb: { position: "absolute", width: BULB_W, alignItems: "center" },
  halo: { position: "absolute", top: -4, width: BULB_W, height: BULB_W, alignItems: "center", justifyContent: "center" },
  haloOuter: { position: "absolute", width: BULB_W, height: BULB_W, borderRadius: R.pill, opacity: 0.12 },
  haloMid: { position: "absolute", width: 20, height: 20, borderRadius: R.pill, opacity: 0.2 },
  haloInner: { position: "absolute", width: 14, height: 16, borderRadius: R.pill, opacity: 0.35 },
  core: { position: "absolute", top: 3, left: 2, right: 2, bottom: 2, borderRadius: R.pill, backgroundColor: Festive.core },
  cap: { width: 5, height: 4, borderRadius: 1, backgroundColor: Festive.cap },
  glass: { width: 10, height: 13, borderRadius: R.pill },
  shine: { position: "absolute", top: 2, left: 2, width: 3, height: 4, borderRadius: R.pill, backgroundColor: Festive.shine },
  treeWrap: { alignItems: "center", paddingTop: S.xl },
  tree: { width: 80, alignItems: "center" },
  star: { marginBottom: -4, zIndex: 1 },
  tier: { width: 0, height: 0, borderLeftColor: "transparent", borderRightColor: "transparent" },
  trunk: { width: 14, height: 12, borderBottomLeftRadius: 3, borderBottomRightRadius: 3, backgroundColor: Festive.trunk },
  bauble: { position: "absolute", width: 8, height: 8, borderRadius: R.pill },
}));
