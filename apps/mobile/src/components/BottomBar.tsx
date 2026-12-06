import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Platform, StyleSheet, View, useWindowDimensions, type ColorValue, type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { reduceMotion } from "@/lib/motion";
import { scrollDirection, setTabBarDown } from "@/kit/tabBarMotion";
import { useOverTabBar } from "@/kit/TabBar";
import { EXTRUDE, pressTravel, tabBarClearance } from "@/kit/press";
import { PageFade } from "@/components/PageFade";
import { router, useIsFocused } from "expo-router";
import { useHoldClearance } from "@/lib/floatClear";
import { SymbolView, type SFSymbol } from "expo-symbols";
import * as Haptics from "expo-haptics";
import { C, R, S, themed, Fonts } from "@/constants/theme";
import { Raised } from "@/kit/Raised";
import { ButtonText, CountBadge } from "@/components/ui";
import { PAD_BUTTON_WIDTH, columnOverhang, isPad } from "@/constants/layout";
import { takePhoto } from "@/lib/camera";
import Reanimated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, useReducedMotion, withDelay, withSpring, withTiming } from "react-native-reanimated";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import { clampLogPoint, logSpotKey, logSpotPoint, nearestLogSpot, parseLogSpot, stepLogSpot, type LogRoom, type LogSpot } from "@/lib/logSpot";
import { getLogSpot, setLogSpot } from "@/lib/settings";
import { useQuery } from "@/store";
import { useTiltLean } from "@/kit/tilt";
import { t } from "@/i18n";
import { LogMenu, type Anchor, type LogMenuItem } from "@/components/LogMenu";
import { freshNonce } from "@/lib/nav";
import { tripLook } from "@/lib/travel";

export function BottomBar({ children, above, style, visible = true }: { children: ReactNode; above?: ReactNode; style?: StyleProp<ViewStyle>; visible?: boolean }) {
  const { width } = useWindowDimensions();
  const [anim] = useState(() => new Animated.Value(1));
  useEffect(() => { Animated.timing(anim, { toValue: visible ? 1 : 0, duration: reduceMotion() ? 0 : 220, useNativeDriver: true }).start(); }, [visible, anim]);
  const opacity = anim;
  const [barHeight, setBarHeight] = useState<number>(TAB_BUTTON);
  const insets = useSafeAreaInsets();
  const over = useOverTabBar();
  const base = (over ? tabBarClearance(insets.bottom) : Math.max(insets.bottom, S.md)) + S.lg + EXTRUDE.hero.y;
  const bottom = (StyleSheet.flatten(style)?.bottom as number | undefined) ?? base;
  const focused = useIsFocused();
  useHoldClearance(visible && focused ? bottom + (isPad ? 56 : barHeight) : null);
  return (
    <>
    <BottomFade height={bottom + (isPad ? 56 : barHeight) + FADE_ABOVE} visible={visible} anim={anim} />
    <Animated.View onLayout={(e) => setBarHeight(Math.round(e.nativeEvent.layout.height))} pointerEvents={visible ? "box-none" : "none"} style={[styles.wrap, isPad ? styles.alignRight : styles.alignLeft,
      isPad ? { right: EDGE - columnOverhang(width) } : null, { bottom }, style,
      { opacity, transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [isPad ? 420 : 160, 0] }) }] }]}>
      {above}
      <View style={isPad ? styles.column : styles.row}>{children}</View>
    </Animated.View>
    </>
  );
}

const FADE_ABOVE = 16;
const BOTTOM_SEARCH = Platform.OS === "ios" && Number(Platform.Version) >= 26;
const SEARCH_BAR_ROOM = 64;

function BottomFade({ height, visible, anim }: { height: number; visible: boolean; anim: Animated.Value }) {
  return (
    <Animated.View pointerEvents={visible ? "auto" : "none"} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[styles.fade, { height, opacity: anim }]}>
      <PageFade />
    </Animated.View>
  );
}

export function useScrollHide(): { visible: boolean; onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => void } {
  const [visible, setVisible] = useState(true);
  const last = useRef(0);
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    const max = Math.max(0, e.nativeEvent.contentSize.height - e.nativeEvent.layoutMeasurement.height);
    const dir = scrollDirection(y, last.current, max);
    last.current = y;
    if (dir === null) return;
    setVisible(!dir);
    setTabBarDown(dir);
  }, []);
  return { visible, onScroll };
}

export function LogButton({ account }: { account?: string } = {}) {
  const anchorRef = useRef<View>(null);
  const menu = useLogMenu(account);
  const more = () => measure(anchorRef.current, menu.show);
  return (
    <View ref={anchorRef} collapsable={false}>
      <Raised onPress={() => router.push({ pathname: "/transaction/[id]", params: { id: "new", kind: "expense", ...(account ? { account } : {}) } })}
        onLongPress={more} haptic="light" tone="accent" size="hero" radius={R.pill}
        style={[styles.fab, isPad ? { width: PAD_BUTTON_WIDTH } : styles.fabPhone]} accessibilityRole="button" accessibilityLabel={t("ui.logA11y")} accessibilityHint={t("ui.logHint")}
        accessibilityActions={[{ name: "more", label: t("ui.logMenu.open") }]} onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === "more") more(); }}>
        <SymbolView name="plus" size={20} tintColor={C.onTint} weight="bold" />
        <ButtonText fit={1} style={styles.text} maxFontSizeMultiplier={1.4}>{t("ui.log")}</ButtonText>
      </Raised>
      {menu.anchor ? <LogMenu anchor={menu.anchor} items={menu.items} title={t("ui.logMenu.title")} onClose={menu.close} /> : null}
    </View>
  );
}

const LOG_SIZE = 64;
const LOG_LIFT = 150;

type FloatingControls = { settled: () => boolean; moveActions: { accessibilityActions: { name: string; label: string }[]; onAccessibilityAction: (e: { nativeEvent: { actionName: string } }) => void } };

export function Floating({ visible, onDrag, onLift, aboveSearch, children }: { visible: boolean; onDrag?: (dragging: boolean) => void; onLift?: () => void; aboveSearch?: boolean; children: (c: FloatingControls) => ReactNode }) {
  const insets = useSafeAreaInsets();
  const over = useOverTabBar();
  const base = (over ? tabBarClearance(insets.bottom) : Math.max(insets.bottom, S.md)) + S.lg + EXTRUDE.hero.y + (aboveSearch && BOTTOM_SEARCH ? SEARCH_BAR_ROOM : 0);
  const spot = parseLogSpot(useQuery(() => getLogSpot()));
  const [area, setArea] = useState<{ w: number; h: number } | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const room: LogRoom | null = area && size ? { width: area.w, bottom: area.h - base - size.h - EXTRUDE.hero.y, lift: Math.min(LOG_LIFT, area.h * 0.2), edge: LOG_EDGE, size: size.w + EXTRUDE.hero.x } : null;
  const x = useSharedValue(0), y = useSharedValue(0), sx = useSharedValue(0), sy = useSharedValue(0);
  const roomSV = useSharedValue<LogRoom>({ width: 0, bottom: 0, lift: 0, edge: LOG_EDGE, size: LOG_SIZE });
  const shown = useSharedValue(visible ? 1 : 0);
  const placed = useRef(false);
  const moved = useSharedValue(false);
  const goTo = (s: LogSpot, r: LogRoom, animate: boolean) => {
    const p = logSpotPoint(s, r);
    x.value = animate ? withSpring(p.x, SETTLE) : p.x;
    y.value = animate ? withSpring(p.y, SETTLE) : p.y;
  };
  const begin = () => { void Haptics.selectionAsync(); onDrag?.(true); };
  const cancel = () => onDrag?.(false);
  const drop = (px: number, py: number) => {
    onDrag?.(false);
    if (!room) return;
    const s = nearestLogSpot({ x: px, y: py }, room);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    goTo(s, room, true);
    if (logSpotKey(s) !== logSpotKey(spot)) setLogSpot(logSpotKey(s));
  };
  const lift = () => onLift?.();
  const pan = Gesture.Pan().minDistance(14)
    .onTouchesDown(() => { moved.value = false; })
    .onStart(() => { moved.value = true; sx.value = x.value; sy.value = y.value; scheduleOnRN(lift); scheduleOnRN(begin); })
    .onUpdate((e) => { const p = clampLogPoint({ x: sx.value + e.translationX, y: sy.value + e.translationY }, roomSV.value); x.value = p.x; y.value = p.y; })
    .onFinalize((_e, ok) => { if (ok) scheduleOnRN(drop, x.value, y.value); else scheduleOnRN(cancel); });
  useEffect(() => {
    if (!room) return;
    roomSV.value = room;
    goTo(spot, room, placed.current);
    placed.current = true;
  }, [room?.width, room?.bottom, room?.lift, room?.size, spot.x, spot.y]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { shown.value = withTiming(visible ? 1 : 0, { duration: 220 }); }, [visible, shown]);
  const focused = useIsFocused();
  useHoldClearance(visible && focused && room && area ? Math.round(area.h - logSpotPoint(spot, room).y) : null);
  const style = useAnimatedStyle(() => ({ opacity: room ? shown.value : 0, transform: [{ translateX: x.value }, { translateY: y.value + (1 - shown.value) * 120 }] }));
  const move = (dir: "left" | "right" | "up" | "down") => setLogSpot(logSpotKey(stepLogSpot(spot, dir)));
  const controls: FloatingControls = {
    settled: () => !moved.value,
    moveActions: {
      accessibilityActions: (["left", "right", "up", "down"] as const).map((d) => ({ name: d, label: t(`ui.logMove.${d}`) })),
      onAccessibilityAction: (e) => move(e.nativeEvent.actionName as "left" | "right" | "up" | "down"),
    },
  };
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill} onLayout={(e) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      <Reanimated.View pointerEvents={visible && room ? "auto" : "none"} style={[styles.logSpot, style]}
        onLayout={(e) => { const w = Math.round(e.nativeEvent.layout.width), h = Math.round(e.nativeEvent.layout.height); setSize((was) => (was && was.w === w && was.h === h ? was : { w, h })); }}>
        <GestureHandlerRootView>
          <GestureDetector gesture={pan}>
            <View>{children(controls)}</View>
          </GestureDetector>
        </GestureHandlerRootView>
      </Reanimated.View>
    </View>
  );
}

export function useLogMenu(account?: string): { items: LogMenuItem[]; anchor: Anchor | null; show: (a: Anchor) => void; close: () => void } {
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const items: LogMenuItem[] = [
    { key: "event", icon: "party.popper", color: tripLook("event").color, label: t("ui.logMenu.event"), onPress: () => router.push("/travel/start") },
    { key: "debt", icon: "arrow.left.arrow.right.circle", label: t("ui.logMenu.debt"), onPress: () => router.push({ pathname: "/settings/debts", params: { add: freshNonce() } }) },
    { key: "scan", icon: "doc.text.viewfinder", label: t("ui.logMenu.scan"), onPress: () => void (async () => {
      const shot = await takePhoto();
      if (shot) router.push({ pathname: "/transaction/[id]", params: { id: "new", kind: "expense", shot, ...(account ? { account } : {}) } });
    })() },
  ];
  const show = useCallback((a: Anchor) => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); setAnchor(a); }, []);
  const close = useCallback(() => setAnchor(null), []);
  return { items, anchor, show, close };
}

function measure(v: View | null, then: (a: Anchor) => void) {
  v?.measureInWindow((x, y, w, h) => then({ x, y, w, h }));
}

export function FloatingLog({ visible, account, onDrag }: { visible: boolean; account?: string; onDrag?: (dragging: boolean) => void }) {
  const hold = useSharedValue(0);
  const lean = useTiltLean();
  const anchorRef = useRef<View>(null);
  const menu = useLogMenu(account);
  const holdStart = () => { hold.value = withDelay(HOLD_QUIET, withTiming(1, { duration: HOLD_SHOW, easing: Easing.out(Easing.quad) })); };
  const holdEnd = () => { cancelAnimation(hold); hold.value = withTiming(0, { duration: 140 }); };
  const sink = pressTravel("hero", useReducedMotion());
  const ring = useAnimatedStyle(() => ({ opacity: hold.value, transform: [{ translateX: sink.x }, { translateY: sink.y }, { scale: 1 + 0.28 * hold.value }] }), [sink.x, sink.y]);
  const plusIcon = useAnimatedStyle(() => ({ transform: [{ rotate: `${hold.value * 45}deg` }] }));
  return (
    <>
      <Floating visible={visible} onDrag={onDrag} onLift={holdEnd}>
        {({ settled, moveActions }) => {
          const open = () => { if (settled()) router.push({ pathname: "/transaction/[id]", params: { id: "new", kind: "expense", ...(account ? { account } : {}) } }); };
          const more = () => { if (settled()) measure(anchorRef.current, menu.show); };
          return (
            <View ref={anchorRef} collapsable={false}>
              <Reanimated.View pointerEvents="none" style={[styles.holdRing, ring]} />
              <Raised onPressIn={holdStart} onPressOut={holdEnd} onPress={open} onLongPress={more} delayLongPress={HOLD_QUIET + HOLD_SHOW} underMotion={lean} haptic="light" tone="accent" size="hero" radius={R.pill} style={styles.logRound}
                accessibilityRole="button" accessibilityLabel={t("ui.logA11y")} accessibilityHint={t("ui.logHint")}
                accessibilityActions={[{ name: "more", label: t("ui.logMenu.open") }, ...moveActions.accessibilityActions]}
                onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === "more") more(); else moveActions.onAccessibilityAction(e); }}>
                <Reanimated.View style={plusIcon}><SymbolView name="plus" size={28} tintColor={C.onTint} weight="bold" /></Reanimated.View>
              </Raised>
            </View>
          );
        }}
      </Floating>
      {menu.anchor ? <LogMenu anchor={menu.anchor} items={menu.items} title={t("ui.logMenu.title")} onClose={menu.close} /> : null}
    </>
  );
}

export function FloatingAction({ visible = true, icon, label, onPress, a11y, onDrag, count, aboveSearch }: { visible?: boolean; icon: SFSymbol; label: string; onPress: () => void; a11y: string; onDrag?: (dragging: boolean) => void; count?: number; aboveSearch?: boolean }) {
  if (isPad) return <BottomBar visible={visible}><BarButton primary icon={icon} label={label} onPress={onPress} a11y={a11y} /></BottomBar>;
  return (
    <Floating visible={visible} onDrag={onDrag} aboveSearch={aboveSearch}>
      {({ settled, moveActions }) => (
        <Raised onPress={() => { if (settled()) onPress(); }} haptic="light" tone="accent" size="hero" radius={R.pill}
          accessibilityRole="button" accessibilityLabel={a11y} {...moveActions} style={[styles.fab, styles.primaryPhone, styles.floatingAction]}>
          <SymbolView name={icon} size={19} tintColor={C.onTint} weight="bold" />
          <ButtonText fit={1} style={styles.text} maxFontSizeMultiplier={1.4}>{label}</ButtonText>
          {count ? <CountBadge count={count} onAccent /> : null}
        </Raised>
      )}
    </Floating>
  );
}

const SETTLE = { damping: 26, stiffness: 260, overshootClamping: true } as const;
const LOG_EDGE = 20;
const HOLD_QUIET = 160;
const HOLD_SHOW = 420;

export function BarButton({ icon, label, onPress, onLongPress, active, a11y, a11yHint, color, wide, primary }: { icon: SFSymbol; label?: string; onPress: () => void; onLongPress?: () => void; active?: boolean; a11y: string; a11yHint?: string; color?: ColorValue; wide?: boolean; primary?: boolean }) {
  if (primary) return (
    <Raised onPress={onPress} haptic="light" tone="accent" size="hero" radius={R.pill}
      accessibilityRole="button" accessibilityLabel={a11y} accessibilityHint={a11yHint}
      style={[styles.fab, isPad ? { width: PAD_BUTTON_WIDTH } : styles.primaryPhone]}>
      <SymbolView name={icon} size={19} tintColor={C.onTint} weight="bold" />
      {label ? <ButtonText fit={1} style={styles.text} maxFontSizeMultiplier={1.4}>{label}</ButtonText> : null}
    </Raised>
  );
  const tint = color ?? C.tint;
  return (
    <Raised size="control" onPress={onPress} haptic="selection"
      onLongPress={onLongPress ? () => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); onLongPress(); } : undefined}
      accessibilityRole="button" accessibilityLabel={a11y} accessibilityHint={a11yHint} accessibilityState={{ selected: !!active }}
      radius={R.pill} style={[styles.btn, isPad && styles.btnPad, wide && !isPad && styles.btnWide]}>
      <SymbolView name={icon} size={19} tintColor={tint} weight="semibold" />
      {label ? <ButtonText fit={wide ? 1 : 2} style={[styles.btnText, { color: tint }, active && styles.btnTextActive]} maxFontSizeMultiplier={1.4}>{label}</ButtonText> : null}
    </Raised>
  );
}

const EDGE = isPad ? 16 : 28;
const TAB_BUTTON = 48;

const styles = themed(() => StyleSheet.create({
  wrap: { position: "absolute", left: EDGE, right: EDGE, gap: 10 },
  fade: { position: "absolute", left: 0, right: 0, bottom: 0 },
  alignLeft: { alignItems: "flex-start" },
  alignRight: { alignItems: "flex-end" },
  row: { alignSelf: "stretch", flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" },
  column: { flexDirection: "column", alignItems: "flex-end", gap: 10 },
  fab: { minHeight: isPad ? 56 : 52, paddingHorizontal: 20, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  fabPhone: { flexGrow: 1 },
  logSpot: { position: "absolute", left: 0, top: 0 },
  logRound: { width: LOG_SIZE, height: LOG_SIZE, alignItems: "center", justifyContent: "center" },
  holdRing: { position: "absolute", left: 0, top: 0, width: LOG_SIZE, height: LOG_SIZE, borderRadius: R.pill, borderWidth: 3, borderColor: C.tint },
  primaryPhone: { paddingHorizontal: 24, minHeight: 52 },
  floatingAction: { maxWidth: 280 },
  text: { fontFamily: Fonts.rounded, color: C.onTint, fontSize: 17, fontWeight: "700" },
  btn: { minWidth: isPad ? 52 : TAB_BUTTON, minHeight: isPad ? 52 : TAB_BUTTON, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, maxWidth: 190, borderWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  btnPad: { width: PAD_BUTTON_WIDTH, maxWidth: PAD_BUTTON_WIDTH },
  btnWide: { maxWidth: "100%", paddingHorizontal: 18 },
  btnText: { fontFamily: Fonts.rounded, color: C.tint, fontSize: 15, fontWeight: "600", flexShrink: 1 },
  btnTextActive: { fontFamily: Fonts.rounded, fontWeight: "700" },
}));
