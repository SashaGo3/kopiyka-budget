import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Animated, Easing, FlatList, Pressable, SectionList, StyleSheet, Switch, Text, View, useWindowDimensions, type ColorValue, type GestureResponderEvent, type LayoutChangeEvent, type PressableProps, type StyleProp, type ViewStyle, type TextStyle, type TextProps, type FlatListProps, type SectionListProps } from "react-native";
import { Collapsible } from "@/components/Collapsible";
import { reduceMotion } from "@/lib/motion";
import Reanimated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { SymbolView, type SFSymbol } from "expo-symbols";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useWindowInsets } from "@/constants/layout";
import { C, R, S, Type, themeTone, themed } from "@/constants/theme";
import { iconFor, numberFormat, tagColor } from "@kopiyka/core";
import { t } from "@/i18n";
import { SHRINK_STEPS, breaksMidWord } from "@/lib/wordBreak";

/** Sheet skeleton: informational top, inputs pinned to the bottom. */
export function SheetFrame({ top, bottom, onLayout }: { top: ReactNode; bottom: ReactNode; onLayout?: (e: LayoutChangeEvent) => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ backgroundColor: C.bgGrouped }} onLayout={onLayout}>
      {/* Only the top: on the folded iPhone Duo the camera and the clock cover the sheet's top corner,
          and nothing below it, so the keypad keeps the sheet's whole width. */}
      <ClearOfSides>{top}</ClearOfSides>
      <View style={{ paddingBottom: Math.max(insets.bottom, S.md), paddingTop: S.md, gap: S.md }}>{bottom}</View>
    </View>
  );
}

/**
 * Pads its content clear of the window's side insets, but only by as much as it actually overlaps
 * them. A presented screen (a modal, a sheet) reports no side inset of its own, while the folded
 * iPhone Duo keeps its camera and clock in a strip down one side of the window; and a sheet floating
 * in the middle of the unfolded screen is nowhere near the strip, so the full inset would only
 * waste width there. Measured in the window, again on every layout (folding is a layout).
 */
export function ClearOfSides({ children, style }: { children?: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { width: windowWidth } = useWindowDimensions();
  const { left, right } = useWindowInsets();
  const ref = useRef<View>(null);
  const [frame, setFrame] = useState<{ x: number; width: number } | null>(null);
  const measure = useCallback(() => {
    ref.current?.measureInWindow((x, _y, width) => {
      if (width) setFrame((was) => (was?.x === x && was.width === width ? was : { x, width }));
    });
  }, []);
  const x = frame?.x ?? 0;
  const width = frame?.width ?? windowWidth;
  // Before the first measurement a view is taken to fill the window, which is what most of them do.
  const padLeft = left ? Math.max(0, left - x) : 0;
  const padRight = right ? Math.max(0, x + width - (windowWidth - right)) : 0;
  return <View ref={ref} onLayout={measure} style={[style, padLeft || padRight ? { paddingLeft: padLeft, paddingRight: padRight } : null]}>{children}</View>;
}

export function Title({ children, style, numberOfLines }: { children: ReactNode; style?: StyleProp<TextStyle>; numberOfLines?: number }) {
  return <Text style={[styles.title, style]} numberOfLines={numberOfLines}>{children}</Text>;
}
export function Subtle({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[styles.subtle, style]}>{children}</Text>;
}

/**
 * The words on anything you tap — a button, a chip, a pill, a header action, a key. They are never
 * cut short with "…": a button that does not say what it does is a guess, and a label ending in an
 * ellipsis is what makes a screen look unfinished, in every language. So this takes neither
 * `numberOfLines` nor `ellipsizeMode`.
 *
 * By default the label wraps onto as many lines as it needs and the button grows to hold them, which
 * is right wherever the button's height is free. `fit` is for a slot whose size is fixed — a keypad
 * key, a cell of a chip grid, a one-line amount — and allows that many lines, shrinking the text (to
 * half size at most) until it fits; past even that it is clipped (`ellipsizeMode="clip"`) rather
 * than printed with "…". test/buttons.test.ts holds every button label in the app to this.
 */
export function ButtonText({ fit, style, onTextLayout, ...rest }: Omit<TextProps, "numberOfLines" | "ellipsizeMode" | "adjustsFontSizeToFit" | "minimumFontScale"> & { fit?: 1 | 2 | 3 }) {
  // Wrapping is only ever between words: a word too wide for the slot shrinks the label a step at a
  // time (lib/wordBreak.ts) instead of being split wherever the line ran out. Starts over when the
  // words change.
  const words = typeof rest.children === "string" ? rest.children : undefined;
  const [shrink, setShrink] = useState({ words, step: 0 });
  const step = shrink.words === words ? shrink.step : 0;
  const base: TextStyle | null = step ? StyleSheet.flatten([fit ? styles.buttonFit : styles.buttonText, style]) : null;
  const shrunk = base ? { fontSize: (base.fontSize ?? 17) * SHRINK_STEPS[step]!, ...(base.lineHeight ? { lineHeight: base.lineHeight * SHRINK_STEPS[step]! } : null) } : null;
  const layout: TextProps["onTextLayout"] = (e) => {
    if (step < SHRINK_STEPS.length - 1 && breaksMidWord(e.nativeEvent.lines.map((l) => l.text))) setShrink({ words, step: step + 1 });
    onTextLayout?.(e);
  };
  return fit
    ? <Text {...rest} onTextLayout={layout} style={[styles.buttonFit, style, shrunk]} numberOfLines={fit} adjustsFontSizeToFit minimumFontScale={0.5} ellipsizeMode="clip" />
    : <Text {...rest} onTextLayout={layout} style={[styles.buttonText, style, shrunk]} />;
}

const AnimatedPressable = Reanimated.createAnimatedComponent(Pressable);

/**
 * Anything you tap that has no pressed look of its own. It dims the moment the finger lands and eases
 * back when it lifts, the way an iOS button does — so even a quick tap that opens a sheet a beat later
 * is seen to have landed. A `style` that is already faded (a disabled look) is dimmed from there, not
 * reset to full. Rows that highlight instead (`Row`) and controls that scale (`PressCard`, the keypad)
 * keep their own answer; this is for everything else, and a bare `Pressable` with an `onPress` and no
 * pressed state is the thing it replaces.
 */
export function Tap({ style, onPressIn, onPressOut, dim = 0.45, ...rest }: Omit<PressableProps, "style"> & { style?: StyleProp<ViewStyle>; dim?: number }) {
  const lit = useSharedValue(1);
  const base = Number(StyleSheet.flatten(style)?.opacity ?? 1);
  const fade = useAnimatedStyle(() => ({ opacity: base * lit.value }), [base]);
  return (
    <AnimatedPressable {...rest} style={[style, fade]}
      onPressIn={(e: GestureResponderEvent) => { lit.value = withTiming(dim, { duration: 70 }); onPressIn?.(e); }}
      onPressOut={(e: GestureResponderEvent) => { lit.value = withTiming(1, { duration: 240 }); onPressOut?.(e); }} />
  );
}

/**
 * How much the reader's text size enlarges type, never below 1 and capped at `max`. For drawing that
 * sits beside text — an SF Symbol, an icon square, a round button — so it grows with the words
 * instead of staying a speck next to them, and for chrome that must keep to its slot.
 */
export function useTextScale(max = 2): number {
  const { fontScale } = useWindowDimensions();
  return Math.min(Math.max(fontScale, 1), max);
}

/** Chips sit in a bar of controls: their words grow, but only so far (DESIGN.md rule 9). */
const CHIP_SCALE = 1.5;

export function Chip({ label, icon, active, onPress, onLongPress, a11yHint, tint, compact, disabled, cell }: { label: string; icon?: SFSymbol; active?: boolean; onPress?: () => void; tint?: string; compact?: boolean; disabled?: boolean;
  /** A second answer on the same chip, for whoever knows it is there; say what it does in `a11yHint`. */
  onLongPress?: () => void; a11yHint?: string;
  /**
   * Fills one cell of a `ChipGrid`: the icon sits above the label, so the label has the cell's whole
   * width (beside the icon, "Повернення" had a third of the room it needs), and shrinks to fit it on
   * one line — never an ellipsis.
   */
  cell?: boolean }) {
  const flat = useContext(FlatCells) && cell;
  const scale = useTextScale(cell ? 1.3 : CHIP_SCALE);
  return (
    <Tap onPress={onPress} onLongPress={onLongPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={a11yHint} accessibilityState={{ selected: !!active, disabled: !!disabled }}
      accessibilityActions={onLongPress ? [{ name: "longpress", label: a11yHint ?? label }] : undefined} onAccessibilityAction={onLongPress ? (e) => { if (e.nativeEvent.actionName === "longpress") onLongPress(); } : undefined}
      style={[styles.chip, compact && styles.chipCompact, cell && styles.chipCell, flat && styles.chipCellFlat, active && styles.chipActive, disabled && { opacity: 0.4 }]}>
      {icon ? <SymbolView name={icon} size={Math.round(15 * scale)} tintColor={active ? C.onTint : tint ?? C.tint} /> : null}
      {cell
        ? <ButtonText fit={1} style={[styles.chipText, styles.chipCellText, flat && styles.chipCellFlatText, active && styles.chipTextActive]} maxFontSizeMultiplier={1.3}>{label}</ButtonText>
        : <ButtonText style={[styles.chipText, active && styles.chipTextActive]} maxFontSizeMultiplier={CHIP_SCALE}>{label}</ButtonText>}
    </Tap>
  );
}

/** A `ChipGrid` short of height: its cells put the icon beside the label instead of above it. */
const FlatCells = createContext(false);

/**
 * Chips in fixed cells, `rows` rows high whatever the language or the text size: each chip has its
 * place and keeps it, so the thumb learns where Photo is rather than reading for it. A chip that
 * cannot be used right now is drawn dimmed in its cell rather than taken out, for the same reason.
 * Pass `Chip`s with `cell`. A child that is `null` or `false` is left out altogether (a feature that is
 * switched off), so keep anything that comes and goes at the end, where it moves nothing else.
 */
export function ChipGrid({ children, rows = 2, flat = false }: { children: ReactNode[]; rows?: number; flat?: boolean }) {
  const items = children.filter((c) => c != null && c !== false);
  const columns = Math.max(1, Math.ceil(items.length / rows));
  return (
    <FlatCells.Provider value={flat}>
    <View style={styles.chipGrid}>
      {Array.from({ length: rows }, (_, r) => (
        <View key={r} style={styles.chipGridRow}>
          {Array.from({ length: columns }, (_, c) => <View key={c} style={styles.chipGridCell}>{items[r * columns + c] ?? null}</View>)}
        </View>
      ))}
    </View>
    </FlatCells.Provider>
  );
}

/** SF Symbol for an account type. */
export function accountIcon(type: string): SFSymbol {
  switch (type) {
    case "cash": return "banknote";
    case "card": return "creditcard";
    case "investment": return "chart.line.uptrend.xyaxis";
    case "savings": return "building.columns";
    case "deposit": return "lock.square";
    default: return "building.columns.fill";
  }
}

/**
 * Amount pill like Budget Flow: red tint for expenses, green for income. `warn` draws a negative in
 * orange instead — a budget gone over is a warning about the rest of the month, not an error.
 */
export function AmountPill({ minor, currency, neutral, warn }: { minor: number; currency: string; neutral?: boolean; warn?: boolean }) {
  const neg = minor < 0;
  const negColor = warn ? C.orange : C.red;
  return (
    <View style={[styles.pill, neutral ? styles.pillNeutral : neg ? (warn ? styles.pillWarn : styles.pillNeg) : styles.pillPos]}>
      <Money minor={minor} currency={currency} style={[styles.pillText, { color: neutral ? C.label : neg ? negColor : C.green }]} sign={!neutral && !neg} />
    </View>
  );
}

/** Wrapping row of chips. Used inside form sheets, where a ScrollView would be hoisted by react-native-screens. */
export function ChipRow({ children }: { children: ReactNode }) {
  return <View style={styles.chipRow}>{children}</View>;
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string; color?: string }[]; onChange: (v: T) => void }) {
  return (
    <View style={styles.seg}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Tap key={o.value} onPress={() => onChange(o.value)} accessibilityRole="button" accessibilityLabel={o.label} accessibilityState={{ selected: on }} style={[styles.segItem, on && styles.segOn]}>
            {/* One line, shrinking to fit: a segment is a third of a row, and "Автоматично" broke mid-word. */}
            <ButtonText fit={1} style={[styles.segText, on && { color: o.color ?? C.label, fontWeight: "600" }]}>{o.label}</ButtonText>
          </Tap>
        );
      })}
    </View>
  );
}

/**
 * `titleNode` draws something else where the title text goes (a tag's pill); `title` is still what VoiceOver reads.
 *
 * The icon square: `iconColor` is a chrome colour named as an iOS system hex, redrawn in the current
 * theme's colour for that role (`themeTone` — an iOS indigo square clashes on Gruvbox); `iconFill` is
 * the user's own colour (an account's, a category's) and is drawn exactly as chosen. Neither: the accent.
 */
export function Row({ title, titleNode, subtitle, subtitleColor, left, right, onPress, icon, iconColor, iconFill, destructive, badge, style }: {
  title: string; titleNode?: ReactNode; subtitle?: string; subtitleColor?: ColorValue; left?: ReactNode; right?: ReactNode; onPress?: () => void; icon?: SFSymbol; iconColor?: string; iconFill?: string | null; destructive?: boolean;
  /** A short label beside the title ("Beta"), read after it by VoiceOver. */
  badge?: string; style?: StyleProp<ViewStyle>;
}) {
  const tone = iconFill ? { fill: iconFill, glyph: "white" } : iconColor ? themeTone(iconColor) : { fill: C.tint, glyph: C.onTint };
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? "button" : undefined} accessibilityLabel={[title, badge, subtitle].filter(Boolean).join(", ")} style={({ pressed }) => [styles.row, pressed && { backgroundColor: C.fill }, style]}>
      {left ?? (icon ? <View style={[styles.iconBox, { backgroundColor: tone.fill }]}><SymbolView name={icon} size={16} tintColor={tone.glyph} /></View> : null)}
      <View style={{ flex: 1, minWidth: 0 }}>
        {titleNode ? <View style={{ flexDirection: "row" }}>{titleNode}</View> : badge ? (
          <View style={styles.rowTitleLine}>
            <Text style={[styles.rowTitle, { flexShrink: 1 }, destructive && { color: C.red }]}>{title}</Text>
            <View style={styles.badge}><Text style={styles.badgeText} maxFontSizeMultiplier={1.3}>{badge}</Text></View>
          </View>
        ) : <Text style={[styles.rowTitle, destructive && { color: C.red }]}>{title}</Text>}
        {subtitle ? <Text style={[styles.rowSub, subtitleColor && { color: subtitleColor }]}>{subtitle}</Text> : null}
      </View>
      {right}
      {onPress && !right ? <SymbolView name="chevron.right" size={13} tintColor={C.tertiary} /> : null}
    </Pressable>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionHeader({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <View style={styles.sectionHeader} accessibilityRole="header">
      <Text style={styles.sectionText}>{children}</Text>
      {right}
    </View>
  );
}

export function Money({ minor, currency, style, colored, sign, approx }: { minor: number; currency: string; style?: StyleProp<TextStyle>; colored?: boolean; sign?: boolean; approx?: boolean }) {
  const neg = minor < 0;
  const abs = Math.abs(minor);
  const d = 2;
  // The separators follow the language ("1 234.56" / "1 234,56"), as `formatMinor` does.
  const { decimal, grouping } = numberFormat();
  const int = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, grouping);
  const frac = String(abs % 100).padStart(d, "0");
  const color = colored ? (neg ? C.label : C.green) : C.label;
  return (
    <Text style={[styles.money, { color }, style]} maxFontSizeMultiplier={2}>
      {approx ? "≈" : ""}{neg ? "−" : sign ? "+" : ""}{int}{decimal}{frac} <Text style={{ opacity: 0.55, fontSize: 13 }}>{currency}</Text>
    </Text>
  );
}

/** Progress bar whose fill eases to its value; `ratio` 0..1. */
export function ProgressBar({ ratio, color, height = 6 }: { ratio: number; color: string | ColorValue; height?: number }) {
  // The fill is a full-width bar slid in from the left, so it moves on the UI thread (a transform)
  // rather than re-laying the row out every frame (a width); its rounded right end stays round.
  // Made once and kept in state rather than a ref: it is read while rendering.
  const clamped = Math.max(0, Math.min(1, ratio));
  const [anim] = useState(() => new Animated.Value(reduceMotion() ? clamped : 0));
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (reduceMotion()) { anim.setValue(clamped); return; }
    Animated.timing(anim, { toValue: clamped, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [clamped, anim]);
  return (
    <View style={{ height, borderRadius: height / 2, backgroundColor: C.fill, overflow: "hidden" }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(ratio * 100) }}>
      <Animated.View style={{ height, borderRadius: height / 2, backgroundColor: color, width: "100%", opacity: width ? 1 : 0,
        transform: [{ translateX: anim.interpolate({ inputRange: [0, 1], outputRange: [-width, 0] }) }] }} />
    </View>
  );
}

/** Fades and lifts its children in on mount (cards, list groups). */
export function FadeIn({ children, delay = 0, style }: { children: ReactNode; delay?: number; style?: StyleProp<ViewStyle> }) {
  // With Reduce Motion it is simply there: no fade, no lift, no wait.
  const [anim] = useState(() => new Animated.Value(reduceMotion() ? 1 : 0));
  useEffect(() => { if (!reduceMotion()) Animated.timing(anim, { toValue: 1, duration: 320, delay, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(); }, [anim, delay]);
  return <Animated.View style={[style, { opacity: anim, transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }]}>{children}</Animated.View>;
}

/**
 * A card that is a button as a whole and answers a touch the way an iOS 26 control does: it sinks a
 * little and dims while the finger is on it, springs back on release, and a hold (`onLongPress`)
 * knocks before its menu opens. Not glass — this is content, and glass laid over an opaque card reads
 * as grey mud (components/glass.tsx). Buttons inside it are their own and take the touch first.
 */
export function PressCard({ children, style, onPress, onLongPress, accessibilityLabel, accessibilityHint, disabled }: {
  children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; onLongPress?: () => void; accessibilityLabel?: string; accessibilityHint?: string; disabled?: boolean;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (v: number) => Animated.spring(scale, { toValue: v, useNativeDriver: true, speed: 40, bounciness: 0 }).start();
  return (
    <Pressable onPress={onPress} disabled={disabled} delayLongPress={400}
      onLongPress={onLongPress ? () => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); to(1); onLongPress(); } : undefined}
      onPressIn={() => to(0.96)} onPressOut={() => to(1)}
      accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityHint={accessibilityHint}>
      {({ pressed }) => (
        <Animated.View style={[style, styles.pressCard, { transform: [{ scale }] }]}>
          {children}
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.pressVeil, { opacity: pressed ? 1 : 0 }]} />
        </Animated.View>
      )}
    </Pressable>
  );
}

/** Small tag pill: visibly different from note text. */
export function TagPill({ name, color, onPress }: { name: string; color?: string | null; onPress?: () => void }) {
  // No colour of its own: one derived from the name, so a row of tags is not a row of identical pills.
  const tint = tagColor(name, color);
  return (
    <Tap onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? "button" : undefined} accessibilityLabel={t("ui.tagA11y", { name })} style={[styles.tag, { backgroundColor: tint + "22", borderColor: tint + "55" }]}>
      <ButtonText style={[styles.tagText, { color: tint }]}>#{name}</ButtonText>
    </Tap>
  );
}

/**
 * Three-slot sheet header: the actions on either side always get their full width and never wrap, in
 * any language; the title is what gives way (shrinks a little, then truncates). While there is room
 * both side slots are as wide as the wider action, so the title stays centred on the sheet.
 */
export function HeaderBar({ title, left, right, style }: { title: string; left?: ReactNode; right?: ReactNode; style?: StyleProp<ViewStyle> }) {
  const [w, setW] = useState({ row: 0, l: 0, r: 0 });
  const measure = (k: "row" | "l" | "r") => (e: LayoutChangeEvent) => {
    const v = Math.ceil(e.nativeEvent.layout.width);
    setW((p) => (p[k] === v ? p : { ...p, [k]: v }));
  };
  // Equal sides centre the title, but only while that still leaves it a usable width; past that the
  // title takes whatever the actions leave and sits off-centre rather than vanishing.
  const side = Math.max(w.l, w.r);
  const balance = w.row > 0 && w.row - 2 * S.lg - 2 * side - 2 * S.sm >= 96;
  return (
    <View style={[styles.headerBar, style]} onLayout={measure("row")}>
      {/* A row, with the action itself not allowed to shrink: inside a slot pinned to the width measured
          last time, a column would clamp the action to that width, so a label that grew ("Done" →
          "Done (2)") measured as the old width, never widened its slot and stayed cut off. */}
      <View style={[styles.headerSide, { justifyContent: "flex-start" }, balance && { width: side }]}><View style={styles.headerAction} onLayout={measure("l")}>{left}</View></View>
      <Text style={styles.modalTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.3}>{title}</Text>
      <View style={[styles.headerSide, { justifyContent: "flex-end" }, balance && { width: side }]}><View style={styles.headerAction} onLayout={measure("r")}>{right}</View></View>
    </View>
  );
}

/**
 * The one shape for a picker sheet (`picker` detents in _layout): the list *is* the screen and the
 * header rides in it as its first, sticky item. A sheet with detents sizes and scrolls its first
 * scroll view, so a header in a View above the list leaves the list unsized and the rows broken —
 * build every picker from `PickerList` / `PickerSections` + `PickerHeader` rather than by hand.
 *
 * A list redraws its rows only when `data` or `extraData` changes, and a picker's ticks live in
 * state its memoised data knows nothing about — so a tap changed the Done count and left every
 * tick where it was. `renderItem` is a fresh closure over that state on each render, so it is the
 * `extraData`: whatever the picker's state, the rows follow it.
 */
export function PickerList<T>({ header, style, contentContainerStyle, ...rest }: Omit<FlatListProps<T>, "ListHeaderComponent"> & { header: ReactNode }) {
  return <FlatList stickyHeaderIndices={[0]} extraData={rest.renderItem} {...rest} style={[styles.pickerList, style]} contentContainerStyle={[styles.pickerContent, contentContainerStyle]} ListHeaderComponent={<View style={styles.pickerHead}>{header}</View>} />;
}
export function PickerSections<T, S>({ header, style, contentContainerStyle, ...rest }: Omit<SectionListProps<T, S>, "ListHeaderComponent"> & { header: ReactNode }) {
  return <SectionList stickySectionHeadersEnabled={false} extraData={rest.renderItem} {...rest} style={[styles.pickerList, style]} contentContainerStyle={[styles.pickerContent, contentContainerStyle]} ListHeaderComponent={<View style={styles.pickerHead}>{header}</View>} />;
}

/**
 * A picker's title bar: an optional text action on the left (clear / "Any"), bold while nothing is
 * chosen, and the filled Done pill on the right, counting what will be handed back. `children` sit
 * under the bar (a search field, the transfer slots) and stay pinned with it.
 */
export function PickerHeader({ title, clear, done, children }: {
  title: string;
  clear?: { label: string; onPress: () => void; active?: boolean; a11y?: string };
  done: { onPress: () => void; count?: number; disabled?: boolean };
  children?: ReactNode;
}) {
  return (
    <>
      <HeaderBar style={styles.pickerBar} title={title}
        left={clear ? <Tap onPress={clear.onPress} hitSlop={10} accessibilityRole="button" accessibilityLabel={clear.a11y ?? clear.label}><ButtonText style={[styles.pickerLink, clear.active && { fontWeight: "700" }]} maxFontSizeMultiplier={1.3}>{clear.label}</ButtonText></Tap> : undefined}
        right={<Tap onPress={done.onPress} disabled={done.disabled} hitSlop={10} accessibilityRole="button" accessibilityLabel={t("common.done")} accessibilityState={{ disabled: !!done.disabled }} style={[styles.pickerDone, done.disabled && { opacity: 0.4 }]}><ButtonText style={styles.pickerDoneText} maxFontSizeMultiplier={1.3}>{done.count ? t("pick.doneCount", { count: done.count }) : t("common.done")}</ButtonText></Tap>} />
      {children}
    </>
  );
}

/** The tick a picker row ends with. */
export function PickCheck({ state }: { state: boolean | "half" }) {
  return <SymbolView name={state === "half" ? "minus.circle.fill" : state ? "checkmark.circle.fill" : "circle"} size={22} tintColor={state === true ? C.tint : C.tertiary} />;
}

/** Plain header for card modals: text actions only, no native glass bubbles. */
export function ModalHeader({ title, left, right }: { title: string; left?: { label: string; onPress: () => void }; right?: { label: string; onPress: () => void; disabled?: boolean; bold?: boolean } }) {
  return (
    <HeaderBar title={title} style={styles.modalHeader}
      left={left ? <Tap onPress={left.onPress} hitSlop={10} accessibilityRole="button" accessibilityLabel={left.label}><ButtonText style={styles.modalLink} maxFontSizeMultiplier={1.3}>{left.label}</ButtonText></Tap> : null}
      right={right ? <Tap onPress={right.onPress} disabled={right.disabled} hitSlop={10} accessibilityRole="button" accessibilityLabel={right.label} accessibilityState={{ disabled: !!right.disabled }}><ButtonText style={[styles.modalLink, right.bold !== false && { fontWeight: "700" }, right.disabled && { opacity: 0.4 }]} maxFontSizeMultiplier={1.3}>{right.label}</ButtonText></Tap> : null} />
  );
}

/** Row with a native switch; the whole row toggles it too. */
export function ToggleRow({ title, subtitle, value, onChange, icon, iconColor, style }: { title: string; subtitle?: string; value: boolean; onChange: (v: boolean) => void; icon?: SFSymbol; iconColor?: string; style?: StyleProp<ViewStyle> }) {
  return (
    <Row title={title} subtitle={subtitle} icon={icon} iconColor={iconColor} onPress={() => onChange(!value)} style={style}
      right={<Switch value={value} onValueChange={onChange} accessibilityLabel={title} />} />
  );
}

/** Red text row for destructive actions, placed under the confirm bar. */
export function DeleteRow({ label, onPress, icon = "trash" }: { label: string; onPress: () => void; icon?: SFSymbol }) {
  return (
    <Tap onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={styles.deleteRow}>
      <SymbolView name={icon} size={15} tintColor={C.red} />
      <ButtonText style={styles.deleteText}>{label}</ButtonText>
    </Tap>
  );
}

/**
 * The alpha (hex) of a category tile: the category's colour, this faint, under its glyph in full. At
 * 15% the tile read as a brown or grey smudge on a dark card; 25% shows the colour on both sides.
 */
export const TILE_ALPHA = "40";

/** Category icon box using the auto-matched or explicit symbol. */
export function CategoryIcon({ name, icon, color, size = 30 }: { name: string; icon?: string | null; color?: string | null; size?: number }) {
  const m = iconFor(name, { icon: icon ?? null, color: color ?? null });
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.28, backgroundColor: m.color + TILE_ALPHA, alignItems: "center", justifyContent: "center" }}>
      <SymbolView name={m.icon as SFSymbol} size={size * 0.55} tintColor={m.color} />
    </View>
  );
}

/**
 * Several category icons as one overlapping stack, for something that covers more than one category
 * (a budget over a set of them). Each tile keeps its own icon and colour and is cut out of the
 * background behind it, so the pile reads as a pile rather than as one smudged tile.
 *
 * A folder stands for itself here: it arrives as one entry wearing its own icon, never expanded into
 * whatever is inside it — the whole point of scoping a budget to a folder is that its contents are
 * not a list you maintain. One entry is drawn exactly as `CategoryIcon` would draw it.
 */
export function CategoryIconStack({ items, size = 30, max = 3, cutout = C.card }: {
  items: { name: string; icon?: string | null; color?: string | null }[]; size?: number; max?: number; cutout?: ColorValue;
}) {
  const shown = items.slice(0, max);
  if (shown.length <= 1) return <CategoryIcon name={shown[0]?.name ?? "?"} icon={shown[0]?.icon} color={shown[0]?.color} size={size} />;
  // Each tile after the first is shrunk a little and slid over the one before it.
  const tile = size * 0.78;
  const step = tile * 0.62;
  return (
    <View style={{ width: step * (shown.length - 1) + tile, height: size, justifyContent: "center" }}>
      {shown.map((it, i) => {
        const m = iconFor(it.name, { icon: it.icon ?? null, color: it.color ?? null });
        return (
          <View key={`${it.name}-${i}`} style={{
            position: "absolute", left: i * step, width: tile, height: tile, borderRadius: tile * 0.28,
            backgroundColor: m.color + TILE_ALPHA, alignItems: "center", justifyContent: "center",
            // The ring is the background showing through, which is what makes the overlap legible.
            borderWidth: i ? 1.5 : 0, borderColor: cutout,
          }}>
            <SymbolView name={m.icon as SFSymbol} size={tile * 0.55} tintColor={m.color} />
          </View>
        );
      })}
    </View>
  );
}

export function BigButton({ label, onPress, destructive, disabled }: { label: string; onPress: () => void; destructive?: boolean; disabled?: boolean }) {
  return (
    <Tap onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} style={[styles.big, destructive && { backgroundColor: C.red }, disabled && { opacity: 0.5 }]}>
      <ButtonText style={styles.bigText}>{label}</ButtonText>
    </Tap>
  );
}

/**
 * The pair of totals that tops Budgets (Planned / Available) and Transactions (Income / Expenses).
 * The label is set small and tracked like a section header so the number, not the caption, is
 * what the eye lands on first.
 */
export function StatPair({ stats }: { stats: { label: string; minor: number; currency: string; color?: ColorValue; approx?: boolean; onPress?: () => void }[] }) {
  return (
    <View style={styles.stats}>
      {stats.map((s) => (
        <Tap key={s.label} onPress={s.onPress} disabled={!s.onPress} style={styles.stat}
          accessibilityRole={s.onPress ? "button" : undefined} accessibilityLabel={s.onPress ? t("ui.approxA11y", { label: s.label }) : undefined}>
          <Text style={styles.statLabel} maxFontSizeMultiplier={1.4}>{s.label}</Text>
          <Money minor={s.minor} currency={s.currency} approx={s.approx} style={[styles.statValue, s.color ? { color: s.color } : null]} />
        </Tap>
      ))}
    </View>
  );
}

/**
 * What a screen is for, in one or two sentences, above its list.
 *
 * These explanations used to live in the empty state, which meant they vanished the moment the
 * screen had anything on it — exactly when someone opening it for the second time is still working
 * out what a tag is for, or how a manual recurring rule differs from an automatic one. So the note
 * stays, and the empty state is left to say only that the list is empty.
 */
export function ScreenNote({ children, more }: { children: ReactNode; more?: ReactNode }) {
  return <InfoNote more={more} style={styles.screenNote}>{children}</InfoNote>;
}

/**
 * The grey text under a group of rows: one short line with the fact that matters, and — when there
 * is more worth knowing — an ⓘ that unfolds the rest in place (tap again to fold it). The long
 * explanation is for the second visit, not something every visit has to scroll past.
 */
export function Footnote({ children, more, style }: { children: ReactNode; more?: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <InfoNote more={more} style={[styles.footnote, style]}>{children}</InfoNote>;
}

function InfoNote({ children, more, style }: { children: ReactNode; more?: ReactNode; style?: StyleProp<ViewStyle> }) {
  const [open, setOpen] = useState(false);
  const toggle = () => setOpen((v) => !v);
  return (
    <View style={style}>
      <View style={styles.noteRow}>
        <Text style={styles.noteText}>{children}</Text>
        {more ? (
          <Tap onPress={toggle} hitSlop={14} accessibilityRole="button" accessibilityLabel={t("common.moreInfo")} accessibilityState={{ expanded: open }} style={styles.noteInfo}>
            <SymbolView name={open ? "info.circle.fill" : "info.circle"} size={16} tintColor={C.secondary} />
          </Tap>
        ) : null}
      </View>
      {more ? <Collapsible open={open} lazy><Text style={[styles.noteText, styles.noteMore]}>{more}</Text></Collapsible> : null}
    </View>
  );
}

/**
 * An empty list. `action` is for an emptiness the app put there itself — a scope, a month, a filter —
 * so the way out is on the same screen as the nothing it caused.
 */
/**
 * A migration in progress, over the whole screen.
 *
 * Writes here are synchronous — one SQLite transaction on the JS thread — so while one runs nothing
 * renders, including this. It therefore has to be on screen *before* the work starts: put it up,
 * let two frames go by (`runBusy` below), then write. That also means there is no progress to
 * report: a transaction either happened or did not, and splitting it into reportable pieces would
 * trade a truthful spinner for a database that can be left half converted.
 */
export function BusyOverlay({ label }: { label: string }) {
  return (
    <View style={styles.busy} accessibilityRole="progressbar" accessibilityLabel={label} accessibilityViewIsModal>
      <View style={styles.busyCard}>
        <ActivityIndicator size="large" color={C.label} />
        <Text style={styles.busyText}>{label}</Text>
      </View>
    </View>
  );
}

/**
 * Show the overlay, then do the work. Two frames: one to commit the state change, one to let the
 * screen actually paint it — a single `requestAnimationFrame` still lands before the pixels do, and
 * the blocking write would then run behind an overlay nobody ever saw.
 */
export function runBusy(show: () => void, work: () => void, done: () => void): void {
  show();
  requestAnimationFrame(() => requestAnimationFrame(() => {
    try { work(); } finally { done(); }
  }));
}

export function Empty({ title, hint, action }: { title: string; hint?: string; action?: { label: string; onPress: () => void } }) {
  return (
    <View style={{ padding: S.xxl, alignItems: "center", gap: S.sm }}>
      <Text style={{ ...Type.headline, color: C.secondary, textAlign: "center" }}>{title}</Text>
      {hint ? <Text style={{ color: C.tertiary, textAlign: "center" }}>{hint}</Text> : null}
      {action ? (
        <Tap onPress={action.onPress} hitSlop={10} accessibilityRole="button" accessibilityLabel={action.label} style={{ paddingTop: S.xs }}>
          <ButtonText style={{ ...Type.callout, fontWeight: "600", color: C.tint }}>{action.label}</ButtonText>
        </Tap>
      ) : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  pickerList: { flex: 1, backgroundColor: C.bgGrouped },
  pickerContent: { paddingBottom: 60 },
  pickerHead: { backgroundColor: C.bgGrouped, paddingBottom: S.sm },
  pickerBar: { paddingTop: S.md },
  pickerLink: { color: C.tint, fontSize: 15 },
  pickerDone: { backgroundColor: C.tint, paddingHorizontal: 14, minHeight: 34, paddingVertical: 4, borderRadius: R.pill, justifyContent: "center" },
  pickerDoneText: { color: C.onTint, fontSize: 15, fontWeight: "700" },
  // Clipped so the veil follows whatever corners the card has.
  pressCard: { overflow: "hidden" },
  pressVeil: { backgroundColor: C.fill },
  busy: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.35)" },
  busyCard: { alignItems: "center", gap: S.md, paddingHorizontal: S.xl, paddingVertical: S.xl, borderRadius: R.card, backgroundColor: C.card, minWidth: 200 },
  busyText: { color: C.label, fontSize: 15, textAlign: "center" },
  screenNote: { paddingHorizontal: S.xl, paddingTop: S.md, paddingBottom: S.xs },
  footnote: { paddingHorizontal: S.xl, marginTop: S.sm },
  noteRow: { flexDirection: "row", alignItems: "flex-start", gap: S.sm },
  noteText: { flex: 1, color: C.tertiary, fontSize: 13, lineHeight: 18 },
  noteInfo: { paddingTop: 1 },
  noteMore: { marginTop: S.xs },
  title: { fontSize: 22, fontWeight: "700", color: C.label },
  subtle: { fontSize: 15, color: C.secondary },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: S.sm, paddingHorizontal: S.md },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: R.sm },
  pillNeg: { backgroundColor: C.redSoft },
  pillWarn: { backgroundColor: C.orangeSoft },
  pillPos: { backgroundColor: C.greenSoft },
  pillNeutral: { backgroundColor: C.fill },
  pillText: { fontSize: 15, fontWeight: "600" },
  chip: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 12, minHeight: 38, paddingVertical: 6, borderRadius: R.pill, backgroundColor: C.fill, flexGrow: 1, flexBasis: "auto", minWidth: 0, maxWidth: "100%" },
  chipCompact: { flexGrow: 0, flexBasis: "auto", minWidth: 0 },
  chipActive: { backgroundColor: C.tint },
  chipText: { color: C.label, fontSize: 15, fontWeight: "500" },
  chipTextActive: { color: C.onTint },
  chipCell: { flexDirection: "column", flexGrow: 1, flexShrink: 1, alignSelf: "stretch", minHeight: 50, paddingHorizontal: 4, paddingVertical: 6, gap: 3, borderRadius: R.md },
  /** Short of height (the folded iPhone Duo): icon beside the label, one 36 pt line. */
  chipCellFlat: { flexDirection: "row", alignItems: "center", justifyContent: "center", minHeight: 36, paddingVertical: 4, gap: 5 },
  chipCellFlatText: { alignSelf: "center", flexShrink: 1 },
  chipCellText: { alignSelf: "stretch", textAlign: "center", fontSize: 13 },
  // A label that wraps stays inside its button rather than pushing past it.
  buttonText: { flexShrink: 1, textAlign: "center" },
  buttonFit: { flexShrink: 1 },
  chipGrid: { gap: S.sm, paddingHorizontal: S.md },
  chipGridRow: { flexDirection: "row", gap: S.sm },
  chipGridCell: { flex: 1, minWidth: 0, flexDirection: "row" },
  seg: { flexDirection: "row", backgroundColor: C.fill, borderRadius: R.sm + 2, padding: 2, alignSelf: "stretch" },
  segItem: { flex: 1, minHeight: 32, paddingVertical: 4, paddingHorizontal: 4, alignItems: "center", justifyContent: "center", borderRadius: R.sm },
  segOn: { backgroundColor: C.card },
  segText: { color: C.secondary, fontSize: 15 },
  row: { flexDirection: "row", alignItems: "center", gap: S.md, paddingHorizontal: S.lg, paddingVertical: 8, minHeight: 50, backgroundColor: C.card },
  rowTitle: { fontSize: 17, color: C.label },
  rowTitleLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  // On the accent, whose text colour every theme keeps at 4.5:1 or better (packages/core/src/themes.ts).
  badge: { flexShrink: 0, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, backgroundColor: C.tint },
  badgeText: { fontSize: 11, fontWeight: "700", color: C.onTint, textTransform: "uppercase", letterSpacing: 0.4 },
  rowSub: { fontSize: 13, color: C.secondary, marginTop: 1 },
  iconBox: { width: 30, height: 30, borderRadius: R.sm, alignItems: "center", justifyContent: "center" },
  card: { backgroundColor: C.card, borderRadius: R.card, overflow: "hidden", marginHorizontal: S.lg },
  stats: { flexDirection: "row", gap: S.md, paddingHorizontal: S.lg, paddingTop: S.sm, paddingBottom: S.sm },
  stat: { flex: 1, backgroundColor: C.card, borderRadius: R.card, paddingHorizontal: S.md, paddingVertical: 10, gap: 3 },
  statLabel: { color: C.secondary, fontSize: 12, fontWeight: "600", textTransform: "uppercase", letterSpacing: 0.5 },
  statValue: { fontSize: 20, fontWeight: "700" },
  sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", paddingHorizontal: S.xl, paddingTop: S.xl, paddingBottom: S.sm },
  sectionText: { fontSize: 13, color: C.secondary, textTransform: "uppercase", letterSpacing: 0.4 },
  money: { fontSize: 17, fontVariant: ["tabular-nums"], fontWeight: "500" },
  deleteRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 44 },
  tag: { paddingHorizontal: 8, minHeight: 24, paddingVertical: 2, borderRadius: R.pill, borderWidth: 1, alignItems: "center", justifyContent: "center", maxWidth: 200 },
  tagText: { fontSize: 13, fontWeight: "600" },
  headerBar: { flexDirection: "row", alignItems: "center", paddingHorizontal: S.lg },
  modalHeader: { minHeight: 52 },
  headerSide: { flexDirection: "row", flexShrink: 0, flexGrow: 0 },
  headerAction: { flexShrink: 0 },
  modalTitle: { flex: 1, flexShrink: 1, minWidth: 0, marginHorizontal: S.sm, textAlign: "center", fontSize: 17, fontWeight: "600", color: C.label },
  modalLink: { color: C.tint, fontSize: 17 },
  deleteText: { color: C.red, fontSize: 15, fontWeight: "500" },
  big: { marginHorizontal: S.md, minHeight: 50, paddingVertical: 10, borderRadius: R.md, backgroundColor: C.tint, alignItems: "center", justifyContent: "center" },
  bigText: { color: C.onTint, fontSize: 17, fontWeight: "600" },
}));
