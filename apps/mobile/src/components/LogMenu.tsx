import { useEffect, useRef } from "react";
import { AccessibilityInfo, Platform, Pressable, StyleSheet, Text, View, findNodeHandle, useWindowDimensions } from "react-native";
import Reanimated, { Easing, FadeIn, FadeOut, Keyframe } from "react-native-reanimated";
import { FullWindowOverlay } from "react-native-screens";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { C, Fonts, R, S, SCRIM, Type, themed } from "@/constants/theme";
import { Surface } from "@/kit/Surface";
import { ButtonText } from "@/kit/ButtonText";

export interface LogMenuItem { key: string; icon: SFSymbol; label: string; color?: string; onPress: () => void }
export interface Anchor { x: number; y: number; w: number; h: number }

export const MENU_WIDTH = 260;

export function menuPlacement(a: Anchor, screen: { width: number; height: number }, width = MENU_WIDTH): { left: number; bottom: number; width: number } {
  const w = Math.min(width, screen.width - S.lg * 2);
  const centre = a.x + a.w / 2;
  const third = screen.width / 3;
  const want = centre < third ? a.x : centre > third * 2 ? a.x + a.w - w : centre - w / 2;
  const left = Math.max(S.lg, Math.min(screen.width - S.lg - w, want));
  return { left, bottom: Math.max(S.lg, screen.height - a.y + S.md), width: w };
}

const rise = new Keyframe({
  0: { opacity: 0, transform: [{ translateY: 12 }, { scale: 0.92 }] },
  100: { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }], easing: Easing.out(Easing.cubic) },
}).duration(220);

export function LogMenu({ anchor, items, title, onClose }: { anchor: Anchor; items: LogMenuItem[]; title: string; onClose: () => void }) {
  const screen = useWindowDimensions();
  const place = menuPlacement(anchor, screen);
  const head = useRef<View>(null);
  useEffect(() => {
    const id = setTimeout(() => { const n = head.current && findNodeHandle(head.current); if (n) AccessibilityInfo.setAccessibilityFocus(n); }, 250);
    return () => clearTimeout(id);
  }, []);
  const pick = (it: LogMenuItem) => { onClose(); setTimeout(it.onPress, 0); };
  const body = (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal onAccessibilityEscape={onClose}>
      <Reanimated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(120)} style={[StyleSheet.absoluteFill, styles.scrim]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} importantForAccessibility="no" />
      </Reanimated.View>
      <Reanimated.View entering={rise} exiting={FadeOut.duration(120)} style={[styles.wrap, { left: place.left, bottom: place.bottom, width: place.width }]}>
        <Surface raised size="card" radius={R.xl} style={styles.card}>
          <View ref={head} accessible accessibilityRole="header" accessibilityLabel={title} style={styles.head}><Text style={styles.title}>{title}</Text></View>
          {items.map((it) => (
            <Pressable key={it.key} onPress={() => pick(it)} accessibilityRole="button" accessibilityLabel={it.label}
              style={({ pressed }) => [styles.row, styles.line, pressed && styles.pressed]}>
              <View style={[styles.icon, { backgroundColor: it.color ?? C.tintFill }]}><SymbolView name={it.icon} size={17} tintColor={C.onTint} weight="semibold" /></View>
              <ButtonText style={styles.label}>{it.label}</ButtonText>
            </Pressable>
          ))}
        </Surface>
      </Reanimated.View>
    </View>
  );
  return Platform.OS === "ios" ? <FullWindowOverlay>{body}</FullWindowOverlay> : body;
}

const styles = themed(() => StyleSheet.create({
  scrim: { backgroundColor: SCRIM },
  wrap: { position: "absolute" },
  card: { overflow: "hidden" },
  head: { paddingHorizontal: S.lg, paddingTop: S.md, paddingBottom: S.sm },
  title: { ...Type.caption, color: C.secondary, textTransform: "uppercase", letterSpacing: 0.5 },
  row: { flexDirection: "row", alignItems: "center", gap: S.md, minHeight: 52, paddingHorizontal: S.lg, paddingVertical: S.sm },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  pressed: { backgroundColor: C.fill },
  icon: { width: 30, height: 30, borderRadius: R.sm, alignItems: "center", justifyContent: "center" },
  label: { ...Type.body, flex: 1, fontFamily: Fonts.rounded, fontWeight: "600", color: C.label, textAlign: "left" },
}));
