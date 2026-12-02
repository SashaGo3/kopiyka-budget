import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, StyleSheet, View, useColorScheme, useWindowDimensions, type ColorValue, type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp, type ViewStyle } from "react-native";
import { reduceMotion } from "@/lib/motion";
import { setTabBarDown } from "@/kit/tabBarMotion";
import { router } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { SymbolView, type SFSymbol } from "expo-symbols";
import * as Haptics from "expo-haptics";
import { C, R, themed, Fonts } from "@/constants/theme";
import { THEMES, type ThemeId } from "@kopiyka/core";
import { useTheme } from "@/lib/theme";
import { Raised } from "@/kit/Raised";
import { ButtonText } from "@/components/ui";
import { PAD_BUTTON_WIDTH, columnOverhang, isPad } from "@/constants/layout";
import { takePhoto } from "@/lib/camera";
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
  // The app's own tab bar (kit/TabBar.tsx) stays at the foot on every device, the folded iPhone Duo
  // included, so the bar always stands above it.
  const bottom = (StyleSheet.flatten([styles.wrap, style]).bottom as number | undefined) ?? 0;
  return (
    <>
    <BottomFade height={bottom + (isPad ? 56 : barHeight) + FADE_ABOVE} visible={visible} anim={anim} />
    <Animated.View onLayout={(e) => setBarHeight(Math.round(e.nativeEvent.layout.height))} pointerEvents={visible ? "box-none" : "none"} style={[styles.wrap, isPad ? styles.alignRight : styles.alignLeft,
      isPad ? { right: EDGE - columnOverhang(width) } : null, style,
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
function BottomFade({ height, visible, anim, sides }: { height: number; visible: boolean; anim: Animated.Value; sides?: ViewStyle }) {
  // The gradient takes plain colours, so the page colour is resolved by hand; re-rendered on a switch.
  const page = pageColour(useTheme(), useColorScheme() === "dark");
  return (
    <Animated.View pointerEvents={visible ? "auto" : "none"} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[styles.fade, sides, { height, opacity: anim }]}>
      <LinearGradient colors={[page + "00", page + "E6", page]} locations={[0, 0.5, 1]} style={StyleSheet.absoluteFill} />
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
    const dy = y - last.current;
    last.current = y;
    // The tab bar shrinks and comes back with the floating buttons, on the UI thread (kit/tabBarMotion.ts).
    if (y <= 0) { setVisible(true); setTabBarDown(false, reduceMotion()); }   // back at the top
    else if (y > max) return;                     // bouncing at the bottom changes nothing
    else if (dy > 6) { setVisible(false); setTabBarDown(true, reduceMotion()); }
    else if (dy < -6) { setVisible(true); setTabBarDown(false, reduceMotion()); }
  }, []);
  return { visible, onScroll };
}

/**
 * Primary LOG action, half the screen wide so it is hard to miss with a thumb. Tap opens the
 * entry sheet (Expense / Income / Transfer is chosen there). A long press goes to the receipt
 * first: the camera opens at once (lib/camera.ts), and the new expense opens with the photo, which
 * shows over it with what it says (photo/view) — read, filled in, and saved from there.
 */
/** The theme's page colour as a plain string; takes the theme so the React Compiler re-computes it on a switch. */
function pageColour(theme: ThemeId, dark: boolean): string { return THEMES[theme][dark ? "dark" : "light"].bg; }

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

/**
 * Secondary round/pill button for the bar (sort, filter, add, multi-edit actions): a flat face in
 * the card's colour with a hairline edge and a `C.tint` icon/label, so it never competes with the
 * raised Log pill. `active` needs no look of its own — each button already says it in its content
 * (the filter button shows the count, the sort button swaps its icon), so it only bolds the label
 * and sets the accessibility state. `color` tints the icon (e.g. red for Delete).
 *
 * `onLongPress` is the shortcut a button can carry beside its tap (holding Filter offers to clear
 * them). It knocks harder than a tap — a gesture nobody made by accident deserves to be felt — and
 * `a11yHint` is where it gets said out loud, because a hidden gesture is no gesture at all.
 *
 * `wide` is for a bar's only button, whose label is a sentence ("Approve all 12"): it takes the width
 * it needs on one line instead of the usual cap that wraps a long label onto two.
 */
export function BarButton({ icon, label, onPress, onLongPress, active, a11y, a11yHint, color, wide }: { icon: SFSymbol; label?: string; onPress: () => void; onLongPress?: () => void; active?: boolean; a11y: string; a11yHint?: string; color?: ColorValue; wide?: boolean }) {
  const tint = color ?? C.tint;
  return (
    <Raised flat onPress={onPress} haptic="selection"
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
  wrap: { position: "absolute", left: EDGE, right: EDGE, bottom: 96, gap: 10 },
  fade: { position: "absolute", left: 0, right: 0, bottom: 0 },
  alignLeft: { alignItems: "flex-start" },
  alignRight: { alignItems: "flex-end" },
  // Stretched across the bar so Log can grow to its right edge; buttons that do not grow stay left.
  row: { alignSelf: "stretch", flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" },
  // Log is the last child, so a plain column puts it at the bottom of the stack.
  column: { flexDirection: "column", alignItems: "flex-end", gap: 10 },
  fab: { minHeight: isPad ? 56 : TAB_BUTTON, paddingHorizontal: 20, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  fabPhone: { flexGrow: 1 },
  text: { fontFamily: Fonts.rounded, color: C.onTint, fontSize: 17, fontWeight: "700" },
  // A flat card-coloured round button with a hairline: it floats over the list, so it needs an edge, not a shadow.
  btn: { minWidth: isPad ? 52 : TAB_BUTTON, minHeight: isPad ? 52 : TAB_BUTTON, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, maxWidth: 190, borderWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  btnPad: { width: PAD_BUTTON_WIDTH, maxWidth: PAD_BUTTON_WIDTH },
  btnWide: { maxWidth: "100%", paddingHorizontal: 18 },
  btnText: { fontFamily: Fonts.rounded, color: C.tint, fontSize: 15, fontWeight: "600", flexShrink: 1 },
  btnTextActive: { fontFamily: Fonts.rounded, fontWeight: "700" },
}));
