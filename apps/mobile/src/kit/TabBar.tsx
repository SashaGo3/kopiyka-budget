import { memo, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Reanimated, { Easing, interpolate, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SymbolView, type SFSymbol } from "expo-symbols";
import * as Haptics from "expo-haptics";
import type { BottomTabBarProps } from "expo-router/build/react-navigation/bottom-tabs";
import { C, Extrude, Fonts, R, S, themed } from "@/constants/theme";
import { ClearOfSides } from "@/components/ui";
import { ButtonText } from "./ButtonText";
import { tabBarDown } from "./tabBarMotion";
import { TAB_BAR, tabIndicatorX } from "./press";
import { perfStart } from "@/lib/perf";

export interface TabItem { name: string; label: string; icon: SFSymbol; iconOn: SFSymbol; badge?: number }

/**
 * The app's tab bar, in place of the system one: a raised pill floating over the screen, with the
 * chosen tab marked by an accent pill that slides between places (on the UI thread, a transform).
 * Scrolling a list down shrinks it out of the way and scrolling up brings it back, as iOS 26's does
 * (`tabBarDown`). Symbols, the safe area and VoiceOver's tab semantics stay native.
 */
export const TabBar = memo(function TabBar({ state, navigation, items }: BottomTabBarProps & { items: TabItem[] }) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const slot = width ? (width - TAB_BAR.pad * 2) / items.length : 0;
  const x = useSharedValue(0);
  useEffect(() => {
    const to = tabIndicatorX(state.index, slot, TAB_BAR.pad);
    x.value = reduced || !slot ? to : withTiming(to, { duration: 240, easing: Easing.out(Easing.cubic) });
  }, [state.index, slot, reduced, x]);

  const indicator = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const bar = useAnimatedStyle(() => ({
    transform: [
      { translateY: interpolate(tabBarDown.value, [0, 1], [0, TAB_BAR.downShift]) },
      { scale: interpolate(tabBarDown.value, [0, 1], [1, TAB_BAR.downScale]) },
    ],
  }));
  const labels = useAnimatedStyle(() => ({ opacity: 1 - tabBarDown.value }));

  return (
    <ClearOfSides style={[styles.wrap, { bottom: Math.max(insets.bottom - S.sm, S.md) }]}>
      <Reanimated.View style={[styles.barWrap, bar]}>
        <View pointerEvents="none" style={styles.under} />
        <View style={styles.bar} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} accessibilityRole="tablist">
          {slot ? <Reanimated.View pointerEvents="none" style={[styles.indicator, { width: slot }, indicator]}>
            <View style={styles.indicatorUnder} /><View style={styles.indicatorFace} />
          </Reanimated.View> : null}
          {state.routes.map((route, i) => {
            const item = items.find((it) => it.name === route.name);
            if (!item) return null;
            const on = state.index === i;
            const press = () => {
              const e = navigation.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
              if (!on && !e.defaultPrevented) { perfStart(route.name); void Haptics.selectionAsync(); navigation.navigate(route.name, route.params); }
            };
            return (
              <Pressable key={route.key} onPress={press} onLongPress={() => navigation.emit({ type: "tabLongPress", target: route.key })}
                accessibilityRole="tab" accessibilityLabel={item.badge ? `${item.label}, ${item.badge}` : item.label} accessibilityState={{ selected: on }}
                style={styles.item}>
                <View>
                  <SymbolView name={on ? item.iconOn : item.icon} size={22} tintColor={on ? C.onTint : C.secondary} />
                  {item.badge ? <View style={styles.badge}><Text style={styles.badgeText} maxFontSizeMultiplier={1.2}>{item.badge > 99 ? "99+" : item.badge}</Text></View> : null}
                </View>
                <Reanimated.View style={labels}>
                  <ButtonText fit={1} style={[styles.label, on && styles.labelOn]} maxFontSizeMultiplier={1}>{item.label}</ButtonText>
                </Reanimated.View>
              </Pressable>
            );
          })}
        </View>
      </Reanimated.View>
    </ClearOfSides>
  );
});

const E = Extrude.card;
const styles = themed(() => StyleSheet.create({
  wrap: { position: "absolute", left: S.lg, right: S.lg, alignItems: "center" },
  barWrap: { width: "100%", maxWidth: TAB_BAR.maxWidth },
  under: { position: "absolute", left: E.x, top: E.y, right: -E.x, bottom: -E.y, borderRadius: R.pill, backgroundColor: C.edge },
  bar: { flexDirection: "row", padding: TAB_BAR.pad, borderRadius: R.pill, backgroundColor: C.card, borderWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  indicator: { position: "absolute", top: TAB_BAR.pad, bottom: TAB_BAR.pad, left: 0 },
  indicatorUnder: { position: "absolute", left: Extrude.control.x, top: Extrude.control.y, right: -Extrude.control.x, bottom: -Extrude.control.y, borderRadius: R.pill, backgroundColor: C.deep },
  indicatorFace: { flex: 1, borderRadius: R.pill, backgroundColor: C.tint },
  item: { flex: 1, minHeight: TAB_BAR.itemHeight, alignItems: "center", justifyContent: "center", gap: 2, paddingHorizontal: 2 },
  label: { fontSize: 11, fontFamily: Fonts.rounded, fontWeight: "700", color: C.secondary, alignSelf: "stretch", textAlign: "center" },
  labelOn: { fontFamily: Fonts.rounded, color: C.onTint, fontWeight: "800" },
  badge: { position: "absolute", top: -5, right: -12, minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 9, backgroundColor: C.red, alignItems: "center", justifyContent: "center" },
  badgeText: { fontFamily: Fonts.rounded, color: "#FFFFFF", fontSize: 11, fontWeight: "800", fontVariant: ["tabular-nums"] },
}));
