import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Reanimated, { Easing, interpolate, useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming, type SharedValue } from "react-native-reanimated";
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
import { setTabBarDown, tabBarDown } from "./tabBarMotion";
import { TAB_BAR, TAB_BAR_HEIGHT, tabAt, tabBarBottom, tabBarClearance, tabOffsets, tabSlots } from "./press";
import { perfStart } from "@/lib/perf";
import { TiltSource, useTiltLean } from "./tilt";

export interface TabItem { name: string; label: string; icon: SFSymbol; iconOn: SFSymbol; badge?: number }

/** How far above the bar the fade behind it still reaches. */
const FADE_ABOVE = S.lg;
const MOVE = { duration: 260, easing: Easing.out(Easing.cubic) };

/**
 * Whether a screen stands over the tab bar: the first screen of a tab's own stack. Anything pushed
 * further in, and anything outside the tabs (a pushed root screen, a sheet), has the bar out of the
 * way, as `TabBar` hides it there — so floating buttons sit at the foot instead (BottomBar).
 */
export function useOverTabBar(): boolean {
  const nav = useNavigation();
  const route = useRoute();
  if (nav.getParent()?.getState()?.type !== "tab") return false;
  return nav.getState()?.routes[0]?.key === route.key;
}

/**
 * The app's tab bar, in place of the system one: a raised pill floating over the screen, with the
 * chosen tab marked by an accent pill that slides between places (on the UI thread, a transform).
 *
 * - A tab switches the moment a finger lands, as UITabBar does, and the accent pill can be held and
 *   dragged to another tab (a tick at each one it passes), like iOS 26's.
 * - Each slot is as wide as its label needs: a long word ("Налаштування") takes room from the
 *   others instead of shrinking (`tabSlots`).
 * - Scrolling a list down shrinks it and scrolling up brings it back (`tabBarDown`); the labels fade
 *   and the icons settle into the middle.
 * - Below it the page's colour fades in, so rows are neither read nor tapped through the gap.
 * - It is hidden on a screen pushed inside a tab: only a tab's first screen is a place to switch from.
 */
export const TabBar = memo(function TabBar({ state, navigation, items }: BottomTabBarProps & { items: TabItem[] }) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const lean = useTiltLean();
  const [width, setWidth] = useState(0);
  const [needs, setNeeds] = useState<number[]>(() => items.map(() => TAB_BAR.minSlot));
  const slots = width ? tabSlots(width - TAB_BAR.pad * 2, needs) : [];
  const offsets = tabOffsets(slots, TAB_BAR.pad);
  const nested = (state.routes[state.index]?.state?.index ?? 0) > 0;

  // The indicator: where it is, how wide, how far it is lifted off its extrusion (while it travels
  // or is held), and how far it is pressed into it.
  const x = useSharedValue<number>(TAB_BAR.pad);
  const w = useSharedValue(0);
  const lift = useSharedValue(0);
  const sink = useSharedValue(0);
  const dragging = useSharedValue(false);
  const hover = useSharedValue(state.index);
  const offs = useSharedValue<number[]>([]);
  const sls = useSharedValue<number[]>([]);
  const hidden = useSharedValue(nested ? 1 : 0);
  // The tab under the finger while the pill is dragged, drawn as the chosen one (filled icon, label
  // on the accent) so the icon beneath the pill is always the one it is over; null when not dragging.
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
    // It rises off its base as it leaves and settles into it as it lands: the depth of the icon's К.
    lift.set(withSequence(withTiming(1, { duration: 110 }), withTiming(0, { duration: 230, easing: Easing.out(Easing.quad) })));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- slotKey stands for slots/offsets
  }, [state.index, slotKey, reduced]);

  // A new tab, or a screen pushed or popped, starts with the bar full size.
  useEffect(() => { setTabBarDown(false); }, [state.index, nested]);
  useEffect(() => { hidden.set(reduced ? (nested ? 1 : 0) : withTiming(nested ? 1 : 0, { duration: 240, easing: Easing.out(Easing.cubic) })); }, [nested, reduced, hidden]);

  // Read from the navigator at the moment it is called, not from this render: a gesture ending, or a
  // press that began a render ago, must act on where the app is now.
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
  const hoverTo = useCallback((i: number) => { setOver(i); void Haptics.selectionAsync(); }, [setOver]);
  const land = useCallback((i: number) => { select(i); setOver(null); }, [select, setOver]);

  // Every tab is rendered once, out of sight, a moment after launch: the first visit to Insights or
  // Settings then only attaches a screen that is already built, instead of building it under the finger.
  useEffect(() => {
    const id = setTimeout(() => {
      const st = navigation.getState();
      for (const r of st.routes) if (r.key !== st.routes[st.index]?.key && !(st as { preloadedRouteKeys?: string[] }).preloadedRouteKeys?.includes(r.key)) navigation.preload(r.name, r.params);
    }, 1500);
    return () => clearTimeout(id);
  }, [navigation]);

  // Hold the accent pill and slide it: it follows the finger, ticks at each tab and lands on the
  // last one. The taps underneath are cancelled once it moves, so a drag never also taps.
  const pan = Gesture.Pan().activeOffsetX([-10, 10]).failOffsetY([-24, 24])
    .onStart((e) => {
      dragging.set(true);
      const o = offs.get();
      if (o.length) { const i = tabAt(e.x, o); if (i !== hover.get()) { hover.set(i); w.set(withTiming(sls.get()[i] ?? w.get(), { duration: 120 })); } scheduleOnRN(setOver, i); }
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
  // The fade shrinks with the bar: its top comes down by as much as the bar's does.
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
                {/* Each label at its natural width, unseen, so a slot can be made as wide as its word. */}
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
                    reduced={reduced} onSelect={() => select(i)} onLongPress={() => navigation.emit({ type: "tabLongPress", target: route.key })} />;
                })}
              </View>
            </GestureDetector>
          </GestureHandlerRootView>
        </Reanimated.View>
      </ClearOfSides>
    </>
  );
});

/**
 * One tab. It switches on touch-down (a quick flick between tabs never misses), and again on the
 * lift if touch-down did not (VoiceOver's activation); a press on the tab already shown is passed on
 * as `tabPress`, which takes its stack back to the top. Pressed, the icon sinks a little, and on the
 * chosen tab the accent pill sinks into its extrusion with it.
 */
function TabButton({ item, on, current, width, sink, reduced, onSelect, onLongPress }: { item: TabItem; on: boolean; current: boolean; width?: number; sink?: SharedValue<number>; reduced: boolean; onSelect: () => void; onLongPress: () => void }) {
  const pressed = useSharedValue(0);
  // Whether the press began on the tab already shown. Touch-down switches tabs, so by the lift this
  // tab is the current one either way; only a press that started on it is a re-tap (back to the top).
  // A press with no touch-down (VoiceOver's activation) acts on the lift.
  const press = useRef<{ began: boolean; wasCurrent: boolean }>({ began: false, wasCurrent: false });
  const icon = useAnimatedStyle(() => ({
    transform: [{ translateY: tabBarDown.value * TAB_BAR.labelShift }, { scale: 1 - 0.1 * pressed.get() }],
  }));
  const labels = useAnimatedStyle(() => ({ opacity: 1 - tabBarDown.value }));
  const down = (v: number, ms: number) => {
    const to = reduced ? 0 : v;
    pressed.set(withTiming(to, { duration: ms }));
    if (sink) sink.set(withTiming(to, { duration: ms }));
  };
  return (
    <Pressable onPressIn={() => { press.current = { began: true, wasCurrent: current }; down(1, 90); if (!current) onSelect(); }} onPressOut={() => down(0, 160)} onPress={() => { const p = press.current; press.current = { began: false, wasCurrent: false }; if (!p.began || p.wasCurrent) onSelect(); }} onLongPress={onLongPress}
      accessibilityRole="tab" accessibilityLabel={item.badge ? `${item.label}, ${item.badge}` : item.label} accessibilityState={{ selected: current }}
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
  // The pill and its extrusion share the slot, so the extrusion stays inside the bar's padding and
  // follows its rounded ends instead of hanging past them beside the bar's own (2026-12-03).
  indicatorUnder: { position: "absolute", left: Extrude.control.x, top: Extrude.control.y, right: 0, bottom: 0, borderRadius: R.pill, backgroundColor: C.deep },
  indicatorFace: { position: "absolute", left: 0, top: 0, right: Extrude.control.x, bottom: Extrude.control.y, borderRadius: R.pill, backgroundColor: C.tint },
  // Centred on the pill's face, which is the slot less its extrusion.
  item: { minHeight: TAB_BAR.itemHeight, alignItems: "center", justifyContent: "center", gap: 2, paddingLeft: TAB_BAR.labelPad / 2, paddingRight: TAB_BAR.labelPad / 2 + Extrude.control.x, paddingBottom: Extrude.control.y },
  itemFlex: { flex: 1 },
  labelWrap: { alignSelf: "stretch" },
  label: { fontSize: 11, fontFamily: Fonts.rounded, fontWeight: "700", color: C.secondary, textAlign: "center" },
  labelOn: { fontFamily: Fonts.rounded, color: C.onTint, fontWeight: "800" },
  badge: { position: "absolute", top: -5, right: -12, minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 9, backgroundColor: C.red, alignItems: "center", justifyContent: "center" },
  badgeText: { fontFamily: Fonts.rounded, color: "#FFFFFF", fontSize: 11, fontWeight: "800", fontVariant: ["tabular-nums"] },
}));
