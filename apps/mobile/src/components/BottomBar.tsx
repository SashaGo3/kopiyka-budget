import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, StyleSheet, View, useWindowDimensions, type ColorValue, type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { reduceMotion } from "@/lib/motion";
import { scrollDirection, setTabBarDown } from "@/kit/tabBarMotion";
import { useOverTabBar } from "@/kit/TabBar";
import { EXTRUDE, tabBarClearance } from "@/kit/press";
import { PageFade } from "@/components/PageFade";
import { router } from "expo-router";
import { SymbolView, type SFSymbol } from "expo-symbols";
import * as Haptics from "expo-haptics";
import { C, R, S, themed, Fonts } from "@/constants/theme";
import { Raised } from "@/kit/Raised";
import { ButtonText } from "@/components/ui";
import { PAD_BUTTON_WIDTH, columnOverhang, isPad } from "@/constants/layout";
import { takePhoto } from "@/lib/camera";
import Reanimated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from "react-native-reanimated";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import { clampLogPoint, logSpotKey, logSpotPoint, nearestLogSpot, parseLogSpot, stepLogSpot, type LogRoom, type LogSpot } from "@/lib/logSpot";
import { getLogSpot, setLogSpot } from "@/lib/settings";
import { useQuery } from "@/store";
import { useTiltLean } from "@/kit/tilt";
import { t } from "@/i18n";

/**
 * Floating controls in the thumb zone: bottom left of the screen, where a right hand reaches most
 * easily. The first child is nearest the thumb, and buttons that do not fit wrap onto a second line.
 *
 * On an iPad the same controls stand in a column down the right-hand side of the *window* instead.
 * A tablet is held at its edges and read down the middle, so a row across the foot of the page is
 * both further from either hand and sitting on top of what is being read; a column at the right
 * edge is where a hand already is, and Log stays at the bottom of it — nearest the corner, and the
 * same "primary action last" order the row has. The bar renders inside the centred content column
 * like everything else, so it steps out of it by `columnOverhang` to reach the screen edge and stop
 * covering the list. Every button in the column takes the same width, or the stack has a ragged
 * edge and the eye reads the sizes as meaning something.
 *
 * This used to mirror to the right for left-handed people, behind a Handedness preference. The
 * setting was removed in 2026-09: it bought one rarely-changed choice at the price of every bottom
 * bar in the app being laid out twice.
 */
export function BottomBar({ children, above, style, visible = true }: { children: ReactNode; above?: ReactNode; style?: StyleProp<ViewStyle>; visible?: boolean }) {
  const { width } = useWindowDimensions();
  const [anim] = useState(() => new Animated.Value(1));
  useEffect(() => { Animated.timing(anim, { toValue: visible ? 1 : 0, duration: reduceMotion() ? 0 : 220, useNativeDriver: true }).start(); }, [visible, anim]);
  const opacity = anim;
  // How far up the fade reaches: the bar's own height (it wraps onto a second line in selection
  // mode) on a phone; on an iPad the column is tall, so only as high as Log at its foot.
  const [barHeight, setBarHeight] = useState<number>(TAB_BUTTON);
  // Over a tab's first screen the tab bar (kit/TabBar.tsx) is at the foot, so the bar stands clear of
  // it and its extrusion, with a group's gap between them and room for Log's own extrusion; anywhere
  // else (a pushed screen, where the tab bar is hidden) it stands on the home indicator's inset.
  const insets = useSafeAreaInsets();
  const over = useOverTabBar();
  const base = (over ? tabBarClearance(insets.bottom) : Math.max(insets.bottom, S.md)) + S.lg + EXTRUDE.hero.y;
  const bottom = (StyleSheet.flatten(style)?.bottom as number | undefined) ?? base;
  return (
    <>
    <BottomFade height={bottom + (isPad ? 56 : barHeight) + FADE_ABOVE} visible={visible} anim={anim} />
    <Animated.View onLayout={(e) => setBarHeight(Math.round(e.nativeEvent.layout.height))} pointerEvents={visible ? "box-none" : "none"} style={[styles.wrap, isPad ? styles.alignRight : styles.alignLeft,
      isPad ? { right: EDGE - columnOverhang(width) } : null, { bottom }, style,
      // Far enough to clear a column of five buttons, so scrolling down slides it away rather than
      // leaving the top of it hanging on screen.
      { opacity, transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [isPad ? 420 : 160, 0] }) }] }]}>
      {above}
      <View style={isPad ? styles.column : styles.row}>{children}</View>
    </Animated.View>
    </>
  );
}

/** How far above the top of the bar the fade still reaches. */
const FADE_ABOVE = 16;

/**
 * The band behind the bar: the page's own colour, solid at the foot of the screen and gone by the top
 * of the bar, so rows slide under the buttons and the tab bar instead of sitting beside them in plain
 * view. A plain gradient, not a blur: a blur is drawn again on every frame the list scrolls under it.
 * It also catches taps. A row half-visible between the buttons, or just above the tab bar, opened on
 * a tap meant for the bar. It hides with the bar, and the rows underneath can be tapped again.
 */
function BottomFade({ height, visible, anim }: { height: number; visible: boolean; anim: Animated.Value }) {
  return (
    <Animated.View pointerEvents={visible ? "auto" : "none"} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[styles.fade, { height, opacity: anim }]}>
      <PageFade />
    </Animated.View>
  );
}

/**
 * Hide the bar while scrolling down and bring it back on the way up, like the native
 * tab bar. Attach `onScroll` to the screen's list (scrollEventThrottle 16).
 */
export function useScrollHide(): { visible: boolean; onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => void } {
  const [visible, setVisible] = useState(true);
  const last = useRef(0);
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    const max = Math.max(0, e.nativeEvent.contentSize.height - e.nativeEvent.layoutMeasurement.height);
    const dir = scrollDirection(y, last.current, max);
    last.current = y;
    if (dir === null) return;
    // The tab bar shrinks and comes back with the floating buttons, on the UI thread (kit/tabBarMotion.ts).
    setVisible(!dir);
    setTabBarDown(dir);
  }, []);
  return { visible, onScroll };
}

/**
 * Primary LOG action, half the screen wide so it is hard to miss with a thumb. Tap opens the
 * entry sheet (Expense / Income / Transfer is chosen there). A long press goes to the receipt
 * first: the camera opens at once (lib/camera.ts), and the new expense opens with the photo, which
 * shows over it with what it says (photo/view) — read, filled in, and saved from there.
 */
export function LogButton({ account }: { account?: string } = {}) {
  const scan = async () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const shot = await takePhoto();
    if (shot) router.push({ pathname: "/transaction/[id]", params: { id: "new", kind: "expense", shot, ...(account ? { account } : {}) } });
  };
  // The screen's one main action, so the one raised thing on it (DESIGN.md rule 11). On a phone it
  // takes the rest of the row; in the iPad column it takes the width of the buttons above it.
  return (
    <Raised onPress={() => router.push({ pathname: "/transaction/[id]", params: { id: "new", kind: "expense", ...(account ? { account } : {}) } })}
      onLongPress={() => void scan()} haptic="light" tone="accent" size="hero" radius={R.pill}
      style={[styles.fab, isPad ? { width: PAD_BUTTON_WIDTH } : styles.fabPhone]} accessibilityRole="button" accessibilityLabel={t("ui.logA11y")} accessibilityHint={t("ui.logHint")}>
      <SymbolView name="plus" size={20} tintColor={C.onTint} weight="bold" />
      <ButtonText fit={1} style={styles.text} maxFontSizeMultiplier={1.4}>{t("ui.log")}</ButtonText>
    </Raised>
  );
}

/** The round Log button's face, and how far a raised spot stands above a low one. */
const LOG_SIZE = 64;
const LOG_LIFT = 150;

/**
 * Log on a phone: a round button that stands where the person puts it (2026-12-03). Dragged, it
 * follows the finger but never leaves the screen, and let go it settles on the nearest of six spots
 * (lib/logSpot.ts) so it always lines up with the edges. Tap and hold do what they always did; a tap
 * that ends a drag opens nothing. VoiceOver moves it with the rotor's actions instead.
 */
export function FloatingLog({ visible, account, onDrag }: { visible: boolean; account?: string; onDrag?: (dragging: boolean) => void }) {
  const insets = useSafeAreaInsets();
  const over = useOverTabBar();
  const base = (over ? tabBarClearance(insets.bottom) : Math.max(insets.bottom, S.md)) + S.lg + EXTRUDE.hero.y;
  const spot = parseLogSpot(useQuery(() => getLogSpot()));
  const [area, setArea] = useState<{ w: number; h: number } | null>(null);
  const room: LogRoom | null = area ? { width: area.w, bottom: area.h - base - LOG_SIZE - EXTRUDE.hero.y, lift: Math.min(LOG_LIFT, area.h * 0.2), edge: LOG_EDGE, size: LOG_SIZE + EXTRUDE.hero.x } : null;
  const x = useSharedValue(0), y = useSharedValue(0), sx = useSharedValue(0), sy = useSharedValue(0);
  const roomSV = useSharedValue<LogRoom>({ width: 0, bottom: 0, lift: 0, edge: LOG_EDGE, size: LOG_SIZE });
  const shown = useSharedValue(visible ? 1 : 0);
  const placed = useRef(false);
  /** Set when a touch turned into a drag, cleared when the next touch begins: that touch's release and hold are not a tap. */
  const moved = useSharedValue(false);
  const hold = useSharedValue(0);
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
  const pan = Gesture.Pan().minDistance(8)
    .onStart(() => { moved.value = true; cancelAnimation(hold); hold.value = withTiming(0, { duration: 120 }); sx.value = x.value; sy.value = y.value; scheduleOnRN(begin); })
    .onUpdate((e) => { const p = clampLogPoint({ x: sx.value + e.translationX, y: sy.value + e.translationY }, roomSV.value); x.value = p.x; y.value = p.y; })
    .onFinalize((_e, ok) => { if (ok) scheduleOnRN(drop, x.value, y.value); else scheduleOnRN(cancel); });
  // Placed at once the first time, and glides when the room or the spot changes after that.
  useEffect(() => {
    if (!room) return;
    roomSV.value = room;
    goTo(spot, room, placed.current);
    placed.current = true;
  }, [room?.width, room?.bottom, room?.lift, spot.x, spot.y]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { shown.value = withTiming(visible ? 1 : 0, { duration: 220 }); }, [visible, shown]);

  const style = useAnimatedStyle(() => ({ opacity: shown.value, transform: [{ translateX: x.value }, { translateY: y.value + (1 - shown.value) * 120 }] }));
  // A release that ends a drag is not a tap, and a hold that turned into a drag is not a photo.
  const settled = () => !moved.value;
  const open = () => { if (settled()) router.push({ pathname: "/transaction/[id]", params: { id: "new", kind: "expense", ...(account ? { account } : {}) } }); };
  const scan = async () => {
    if (!settled()) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const shot = await takePhoto();
    if (shot) router.push({ pathname: "/transaction/[id]", params: { id: "new", kind: "expense", shot, ...(account ? { account } : {}) } });
  };
  const move = (dir: "left" | "right" | "up" | "down") => setLogSpot(logSpotKey(stepLogSpot(spot, dir)));
  // Holding it says what holding does before it does it (2026-12-03): after a beat, a ring grows out
  // of the button and the plus turns into a camera, and when the ring is full the camera opens. Let
  // go before that and it was a tap; start dragging and it was a move.
  const lean = useTiltLean();
  const holdStart = () => { hold.value = withDelay(HOLD_QUIET, withTiming(1, { duration: HOLD_SHOW, easing: Easing.out(Easing.quad) })); };
  const holdEnd = () => { cancelAnimation(hold); hold.value = withTiming(0, { duration: 140 }); };
  const ring = useAnimatedStyle(() => ({ opacity: hold.value, transform: [{ scale: 1 + 0.28 * hold.value }] }));
  const plusIcon = useAnimatedStyle(() => ({ opacity: 1 - hold.value, transform: [{ rotate: `${hold.value * 90}deg` }, { scale: 1 - 0.4 * hold.value }] }));
  const camIcon = useAnimatedStyle(() => ({ opacity: hold.value, transform: [{ scale: 0.6 + 0.4 * hold.value }] }));
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill} onLayout={(e) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      {room ? (
        // Its own gesture root, the size of the button (as kit/Slider does): the app has none at the top.
        <Reanimated.View pointerEvents={visible ? "auto" : "none"} style={[styles.logSpot, style]}>
          <GestureHandlerRootView>
          <GestureDetector gesture={pan}>
          <View>
            <Reanimated.View pointerEvents="none" style={[styles.holdRing, ring]} />
            <Raised onPressIn={() => { moved.value = false; holdStart(); }} onPressOut={holdEnd} onPress={open} onLongPress={() => void scan()} delayLongPress={HOLD_QUIET + HOLD_SHOW} underMotion={lean} haptic="light" tone="accent" size="hero" radius={R.pill} style={styles.logRound}
              accessibilityRole="button" accessibilityLabel={t("ui.logA11y")} accessibilityHint={t("ui.logHint")}
              accessibilityActions={(["left", "right", "up", "down"] as const).map((d) => ({ name: d, label: t(`ui.logMove.${d}`) }))}
              onAccessibilityAction={(e) => move(e.nativeEvent.actionName as "left" | "right" | "up" | "down")}>
              <Reanimated.View style={plusIcon}><SymbolView name="plus" size={28} tintColor={C.onTint} weight="bold" /></Reanimated.View>
              <Reanimated.View style={[styles.holdIcon, camIcon]}><SymbolView name="doc.text.viewfinder" size={26} tintColor={C.onTint} weight="semibold" /></Reanimated.View>
            </Raised>
          </View>
          </GestureDetector>
          </GestureHandlerRootView>
        </Reanimated.View>
      ) : null}
    </View>
  );
}

/** A spring that settles without bouncing (DESIGN.md rule 10). */
const SETTLE = { damping: 26, stiffness: 260, overshootClamping: true } as const;
const LOG_EDGE = 20;
/** How long a hold stays a tap before the camera starts to show, and how long it then takes to open. */
const HOLD_QUIET = 160;
const HOLD_SHOW = 420;

/**
 * Secondary round/pill button for the bar (sort, filter, add, multi-edit actions): a face in the
 * card's colour with a hairline edge and a `C.tint` icon/label, on the control-sized extrusion, so it
 * presses like Log without competing with its accent. `active` needs no look of its own — each button already says it in its content
 * (the filter button shows the count, the sort button swaps its icon), so it only bolds the label
 * and sets the accessibility state. `color` tints the icon (e.g. red for Delete).
 *
 * `onLongPress` is the shortcut a button can carry beside its tap (holding Filter offers to clear
 * them). It knocks harder than a tap — a gesture nobody made by accident deserves to be felt — and
 * `a11yHint` is where it gets said out loud, because a hidden gesture is no gesture at all.
 *
 * `wide` is for a bar's only button, whose label is a sentence ("Approve all 12"): it takes the width
 * it needs on one line instead of the usual cap that wraps a long label onto two.
 *
 * `primary` is for a bar whose button *is* the screen's main action (Add on a list of tags, Approve
 * all): raised and accent-filled like Log, the one raised thing on the screen (DESIGN.md rule 11).
 */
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
    // Raised like Log, one size smaller (2026-12-03): every button floating over a list stands on the
    // same extrusion and sinks into it when pressed, so they read as one set.
    <Raised size="control" onPress={onPress} haptic="selection"
      onLongPress={onLongPress ? () => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); onLongPress(); } : undefined}
      accessibilityRole="button" accessibilityLabel={a11y} accessibilityHint={a11yHint} accessibilityState={{ selected: !!active }}
      radius={R.pill} style={[styles.btn, isPad && styles.btnPad, wide && !isPad && styles.btnWide]}>
      <SymbolView name={icon} size={19} tintColor={tint} weight="semibold" />
      {label ? <ButtonText fit={wide ? 1 : 2} style={[styles.btnText, { color: tint }, active && styles.btnTextActive]} maxFontSizeMultiplier={1.4}>{label}</ButtonText> : null}
    </Raised>
  );
}

/**
 * Distance from the edge the bar floats at. On a phone it is the iOS 26 tab bar's own inset, and
 * the buttons take its height (`TAB_BUTTON`), so the row reads as a second line of that bar: the
 * left button sits over the tab capsule's edge, the right end over the search button's.
 */
const EDGE = isPad ? 16 : 28;
const TAB_BUTTON = 48;

const styles = themed(() => StyleSheet.create({
  wrap: { position: "absolute", left: EDGE, right: EDGE, gap: 10 },
  fade: { position: "absolute", left: 0, right: 0, bottom: 0 },
  alignLeft: { alignItems: "flex-start" },
  alignRight: { alignItems: "flex-end" },
  // Stretched across the bar so Log can grow to its right edge; buttons that do not grow stay left.
  row: { alignSelf: "stretch", flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" },
  // Log is the last child, so a plain column puts it at the bottom of the stack.
  column: { flexDirection: "column", alignItems: "flex-end", gap: 10 },
  fab: { minHeight: isPad ? 56 : 52, paddingHorizontal: 20, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  fabPhone: { flexGrow: 1 },
  logSpot: { position: "absolute", left: 0, top: 0 },
  logRound: { width: LOG_SIZE, height: LOG_SIZE, alignItems: "center", justifyContent: "center" },
  holdIcon: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  // The ring a hold grows: the accent's outline around the face, standing still under Reduce Motion
  // (Reanimated jumps to the end) but still drawn, so the change is never motion alone.
  holdRing: { position: "absolute", left: 0, top: 0, width: LOG_SIZE, height: LOG_SIZE, borderRadius: R.pill, borderWidth: 3, borderColor: C.tint },
  // A primary bar button takes the room its words need, not the row: it is not Log.
  primaryPhone: { paddingHorizontal: 24, minHeight: 52 },
  text: { fontFamily: Fonts.rounded, color: C.onTint, fontSize: 17, fontWeight: "700" },
  // A flat card-coloured round button with a hairline: it floats over the list, so it needs an edge, not a shadow.
  btn: { minWidth: isPad ? 52 : TAB_BUTTON, minHeight: isPad ? 52 : TAB_BUTTON, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, maxWidth: 190, borderWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  btnPad: { width: PAD_BUTTON_WIDTH, maxWidth: PAD_BUTTON_WIDTH },
  btnWide: { maxWidth: "100%", paddingHorizontal: 18 },
  btnText: { fontFamily: Fonts.rounded, color: C.tint, fontSize: 15, fontWeight: "600", flexShrink: 1 },
  btnTextActive: { fontFamily: Fonts.rounded, fontWeight: "700" },
}));
