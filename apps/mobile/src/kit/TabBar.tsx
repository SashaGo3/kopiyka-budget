import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Reanimated, { Easing, interpolate, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withTiming, type SharedValue } from "react-native-reanimated";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { useNavigation, useRoute } from "expo-router";
import * as Haptics from "expo-haptics";
import type { BottomTabBarProps } from "expo-router/build/react-navigation/bottom-tabs";
import { C, Extrude, Fonts, R, S, themed } from "@/constants/theme";
import { ClearOfSides } from "@/components/ui";
import { PageFade } from "@/components/PageFade";
import { ButtonText } from "./ButtonText";
import { TAB_SWITCH_MS, isTabBarDown, setTabBarDown, tabBarDown } from "./tabBarMotion";
import { TAB_HOLD_MS, currentTabTap, fireTabGesture, type LastTap } from "./tabGestures";
import { scrollToTop } from "@/lib/bridge";
import { TAB_BAR, TAB_BAR_HEIGHT, tabAt, tabBarBottom, tabBarClearance, tabOffsets, tabSlots } from "./press";
import { perfStart } from "@/lib/perf";
import { TiltSource, useTiltLean } from "./tilt";

export interface TabItem { name: string; label: string; icon: SFSymbol; iconOn: SFSymbol; badge?: number; holdLabel?: string }

const FADE_ABOVE = S.lg;
const MOVE = { duration: TAB_SWITCH_MS, easing: Easing.out(Easing.cubic) };

export function useOverTabBar(): boolean {
  const nav = useNavigation();
  const route = useRoute();
  if (nav.getParent()?.getState()?.type !== "tab") return false;
  return nav.getState()?.routes[0]?.key === route.key;
}

export const TabBar = memo(function TabBar({ state, navigation, items }: BottomTabBarProps & { items: TabItem[] }) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const lean = useTiltLean();
  const [width, setWidth] = useState(0);
  const [needs, setNeeds] = useState<number[]>(() => items.map(() => TAB_BAR.minSlot));
  const slots = width ? tabSlots(width - TAB_BAR.pad * 2, needs) : [];
  const offsets = tabOffsets(slots, TAB_BAR.pad);
  const nested = (state.routes[state.index]?.state?.index ?? 0) > 0;

  const x = useSharedValue<number>(TAB_BAR.pad);
  const w = useSharedValue(0);
  const lift = useSharedValue(0);
  const sink = useSharedValue(0);
  const dragging = useSharedValue(false);
  const hover = useSharedValue(state.index);
  const offs = useSharedValue<number[]>([]);
  const sls = useSharedValue<number[]>([]);
  const hidden = useSharedValue(nested ? 1 : 0);
  const [over, setOver] = useState<number | null>(null);
  const shown = over ?? state.index;

  const slotKey = slots.map((s) => Math.round(s)).join(",");
  useEffect(() => {
    offs.set(offsets); sls.set(slots);
    if (!slots.length || dragging.get()) return;
    const to = offsets[state.index] ?? TAB_BAR.pad;
    const tw = slots[state.index] ?? 0;
    hover.set(state.index);
    if (reduced || !w.get()) { x.set(to); w.set(tw); return; }
    x.set(withTiming(to, MOVE));
    w.set(withTiming(tw, MOVE));
    lift.set(withSequence(withTiming(1, { duration: 110 }), withTiming(0, { duration: 230, easing: Easing.out(Easing.quad) })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.index, slotKey, reduced]);

  useEffect(() => { setTabBarDown(false); }, [state.index, nested]);
  useEffect(() => { hidden.set(reduced ? (nested ? 1 : 0) : withTiming(nested ? 1 : 0, { duration: 240, easing: Easing.out(Easing.cubic) })); }, [nested, reduced, hidden]);

  const select = useCallback((i: number) => {
    const st = navigation.getState();
    const route = st.routes[i];
    if (!route) return;
    const e = navigation.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
    if (st.index === i || e.defaultPrevented) return;
    perfStart(route.name);
    void Haptics.selectionAsync();
    navigation.navigate(route.name, route.params);
  }, [navigation]);
  const hoverTo = useCallback((i: number) => {
    setOver(i);
    if (navigation.getState().index === i) { void Haptics.selectionAsync(); return; }
    select(i);
  }, [navigation, select, setOver]);
  const lastTap = useRef<LastTap | null>(null);
  const tapCurrent = useCallback((i: number) => {
    const route = navigation.getState().routes[i];
    if (!route) return;
    const r = currentTabTap(isTabBarDown(), lastTap.current, route.name, Date.now());
    lastTap.current = r.last;
    if (r.action === "expand") { setTabBarDown(false); void Haptics.selectionAsync(); return; }
    if (r.action === "double") { void Haptics.selectionAsync(); if (!fireTabGesture(route.name, "double")) void scrollToTop(); }
  }, [navigation]);
  const holdTab = useCallback((i: number) => {
    const route = navigation.getState().routes[i];
    if (!route) return;
    lastTap.current = null;
    setTabBarDown(false);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    fireTabGesture(route.name, "long");
  }, [navigation]);
  const land = useCallback((i: number) => { if (navigation.getState().index !== i) select(i); setOver(null); }, [navigation, select, setOver]);

  useEffect(() => {
    const id = setTimeout(() => {
      const st = navigation.getState();
      for (const r of st.routes) if (r.key !== st.routes[st.index]?.key && !(st as { preloadedRouteKeys?: string[] }).preloadedRouteKeys?.includes(r.key)) navigation.preload(r.name, r.params);
    }, 1500);
    return () => clearTimeout(id);
  }, [navigation]);

  const pan = Gesture.Pan().activeOffsetX([-10, 10]).failOffsetY([-24, 24])
    .onStart((e) => {
      dragging.set(true);
      const o = offs.get();
      if (o.length) { const i = tabAt(e.x, o); if (i !== hover.get()) { hover.set(i); w.set(withTiming(sls.get()[i] ?? w.get(), { duration: 120 })); } scheduleOnRN(hoverTo, i); }
      lift.set(reduced ? 0 : withTiming(1, { duration: 120 }));
    })
    .onUpdate((e) => {
      const o = offs.get();
      if (!o.length) return;
      const i = tabAt(e.x, o);
      const tw = sls.get()[i] ?? w.get();
      if (i !== hover.get()) { hover.set(i); w.set(withTiming(tw, { duration: 120 })); scheduleOnRN(hoverTo, i); }
      const end = (o[o.length - 1] ?? 0) + (sls.get()[o.length - 1] ?? 0);
      x.set(Math.min(end - w.get(), Math.max(TAB_BAR.pad, e.x - w.get() / 2)));
    })
    .onFinalize(() => {
      if (!dragging.get()) return;
      dragging.set(false);
      const i = hover.get();
      x.set(withTiming(offs.get()[i] ?? TAB_BAR.pad, MOVE));
      w.set(withTiming(sls.get()[i] ?? w.get(), MOVE));
      lift.set(withTiming(0, { duration: 200 }));
      scheduleOnRN(land, i);
    });

  const indicator = useAnimatedStyle(() => ({ width: w.get(), transform: [{ translateX: x.get() }, { scale: 1 + 0.04 * lift.get() }] }));
  const face = useAnimatedStyle(() => {
    const d = sink.get() - lift.get() * 0.7;
    return { transform: [{ translateX: Extrude.control.x * d }, { translateY: Extrude.control.y * d }] };
  });
  const clearance = tabBarClearance(insets.bottom);
  const bar = useAnimatedStyle(() => ({
    opacity: 1 - hidden.get(),
    transform: [
      { translateY: interpolate(tabBarDown.value, [0, 1], [0, TAB_BAR.downShift]) + hidden.get() * (clearance + S.lg) },
      { scale: interpolate(tabBarDown.value, [0, 1], [1, TAB_BAR.downScale]) },
    ],
  }));
  const fadeShift = TAB_BAR.downShift + (TAB_BAR_HEIGHT * (1 - TAB_BAR.downScale)) / 2;
  const fade = useAnimatedStyle(() => ({ opacity: 1 - hidden.get(), transform: [{ translateY: tabBarDown.value * fadeShift }] }));

  return (
    <>
      {nested || reduced ? null : <TiltSource />}
      <Reanimated.View pointerEvents={nested ? "none" : "auto"} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={[styles.fade, { height: clearance + FADE_ABOVE }, fade]}>
        <PageFade />
      </Reanimated.View>
      <ClearOfSides style={[styles.wrap, { bottom: tabBarBottom(insets.bottom) }]}>
        <Reanimated.View pointerEvents={nested ? "none" : "box-none"} accessibilityElementsHidden={nested} style={[styles.barWrap, bar]}>
          <Reanimated.View pointerEvents="none" style={[styles.under, lean]} />
          <GestureHandlerRootView>
            <GestureDetector gesture={pan}>
              <View style={styles.bar} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} accessibilityRole="tablist">
                {items.map((it, i) => (
                  <Text key={it.name} style={[styles.label, styles.labelOn, styles.measure]} maxFontSizeMultiplier={1} accessible={false}
                    onLayout={(e) => {
                      const need = Math.max(TAB_BAR.minSlot, Math.ceil(e.nativeEvent.layout.width) + TAB_BAR.labelPad * 2 + Extrude.control.x);
                      setNeeds((was) => (was[i] === need ? was : was.map((v, j) => (j === i ? need : v))));
                    }}>{it.label}</Text>
                ))}
                {slots.length ? <Reanimated.View pointerEvents="none" style={[styles.indicator, indicator]}>
                  <View style={styles.indicatorUnder} />
                  <Reanimated.View style={[styles.indicatorFace, face]} />
                </Reanimated.View> : null}
                {state.routes.map((route, i) => {
                  const item = items.find((it) => it.name === route.name);
                  if (!item) return null;
                  return <TabButton key={route.key} item={item} on={shown === i} current={state.index === i} width={slots[i]} sink={state.index === i ? sink : undefined}
                    reduced={reduced} onSelect={() => select(i)} onCurrent={() => tapCurrent(i)} onHold={() => holdTab(i)} />;
                })}
              </View>
            </GestureDetector>
          </GestureHandlerRootView>
        </Reanimated.View>
      </ClearOfSides>
    </>
  );
});

function TabButton({ item, on, current, width, sink, reduced, onSelect, onCurrent, onHold }: { item: TabItem; on: boolean; current: boolean; width?: number; sink?: SharedValue<number>; reduced: boolean; onSelect: () => void; onCurrent: () => void; onHold: () => void }) {
  const pressed = useSharedValue(0);
  const hold = useSharedValue(0);
  const press = useRef<{ began: boolean; wasCurrent: boolean }>({ began: false, wasCurrent: false });
  const holdable = !!item.holdLabel;
  const icon = useAnimatedStyle(() => ({
    transform: [{ translateY: tabBarDown.value * TAB_BAR.labelShift }, { scale: 1 - 0.1 * pressed.get() + 0.22 * hold.get() }],
  }));
  const labels = useAnimatedStyle(() => ({ opacity: 1 - tabBarDown.value }));
  const down = (v: number, ms: number) => {
    const to = reduced ? 0 : v;
    pressed.set(withTiming(to, { duration: ms }));
    if (sink) sink.set(withTiming(to, { duration: ms }));
  };
  const pressIn = () => {
    press.current = { began: true, wasCurrent: current };
    down(1, 90);
    if (holdable && !reduced) hold.set(withDelay(140, withTiming(1, { duration: TAB_HOLD_MS - 140, easing: Easing.in(Easing.quad) })));
    if (!current) onSelect();
  };
  const pressOut = () => {
    down(0, 160);
    hold.set(withTiming(0, { duration: 200, easing: Easing.out(Easing.cubic) }));
  };
  const tap = () => {
    const p = press.current;
    press.current = { began: false, wasCurrent: false };
    if (!p.began) { if (current) onCurrent(); else onSelect(); return; }
    if (p.wasCurrent) onCurrent();
  };
  const longPress = () => {
    press.current = { began: false, wasCurrent: false };
    hold.set(withTiming(0, { duration: 240, easing: Easing.out(Easing.cubic) }));
    onHold();
  };
  return (
    <Pressable onPressIn={pressIn} onPressOut={pressOut} onPress={tap} onLongPress={holdable ? longPress : undefined} delayLongPress={TAB_HOLD_MS}
      accessibilityRole="tab" accessibilityLabel={item.badge ? `${item.label}, ${item.badge}` : item.label} accessibilityState={{ selected: current }}
      accessibilityActions={item.holdLabel ? [{ name: "longpress", label: item.holdLabel }] : undefined}
      onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === "longpress") { if (!current) onSelect(); onHold(); } }}
      style={[styles.item, width ? { width } : styles.itemFlex]}>
      <Reanimated.View style={icon}>
        <SymbolView name={on ? item.iconOn : item.icon} size={22} tintColor={on ? C.onTint : C.secondary} />
        {item.badge ? <View style={styles.badge}><Text style={styles.badgeText} maxFontSizeMultiplier={1.2}>{item.badge > 99 ? "99+" : item.badge}</Text></View> : null}
      </Reanimated.View>
      <Reanimated.View style={[styles.labelWrap, labels]}>
        <ButtonText fit={1} style={[styles.label, on && styles.labelOn]} maxFontSizeMultiplier={1}>{item.label}</ButtonText>
      </Reanimated.View>
    </Pressable>
  );
}

const E = Extrude.card;
const styles = themed(() => StyleSheet.create({
  fade: { position: "absolute", left: 0, right: 0, bottom: 0 },
  wrap: { position: "absolute", left: S.lg, right: S.lg, alignItems: "center" },
  barWrap: { width: "100%", maxWidth: TAB_BAR.maxWidth },
  under: { position: "absolute", left: E.x, top: E.y, right: -E.x, bottom: -E.y, borderRadius: R.pill, backgroundColor: C.edge },
  bar: { flexDirection: "row", padding: TAB_BAR.pad, borderRadius: R.pill, backgroundColor: C.card, borderWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  measure: { position: "absolute", opacity: 0, left: 0, top: 0 },
  indicator: { position: "absolute", top: TAB_BAR.pad, bottom: TAB_BAR.pad, left: 0 },
  indicatorUnder: { position: "absolute", left: Extrude.control.x, top: Extrude.control.y, right: 0, bottom: 0, borderRadius: R.pill, backgroundColor: C.deep },
  indicatorFace: { position: "absolute", left: 0, top: 0, right: Extrude.control.x, bottom: Extrude.control.y, borderRadius: R.pill, backgroundColor: C.tintFill },
  item: { minHeight: TAB_BAR.itemHeight, alignItems: "center", justifyContent: "center", gap: 2, paddingLeft: TAB_BAR.labelPad / 2, paddingRight: TAB_BAR.labelPad / 2 + Extrude.control.x, paddingBottom: Extrude.control.y },
  itemFlex: { flex: 1 },
  labelWrap: { alignSelf: "stretch" },
  label: { fontSize: 11, fontFamily: Fonts.rounded, fontWeight: "700", color: C.secondary, textAlign: "center" },
  labelOn: { fontFamily: Fonts.rounded, color: C.onTint, fontWeight: "800" },
  badge: { position: "absolute", top: -5, right: -12, minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 9, backgroundColor: C.red, alignItems: "center", justifyContent: "center" },
  badgeText: { fontFamily: Fonts.rounded, color: "#FFFFFF", fontSize: 11, fontWeight: "800", fontVariant: ["tabular-nums"] },
}));
