import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Animated, Easing, FlatList, Pressable, ScrollView, SectionList, StyleSheet, Text, View, useWindowDimensions, type ColorValue, type GestureResponderEvent, type LayoutChangeEvent, type PressableProps, type StyleProp, type ViewStyle, type TextStyle, type FlatListProps, type SectionListProps } from "react-native";
import { Collapsible } from "@/components/Collapsible";
import { reduceMotion } from "@/lib/motion";
import Reanimated, { FadeIn as FadeInAnim, FadeOut, LayoutAnimationConfig, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { SymbolView, type SFSymbol } from "expo-symbols";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSheetRoom, useWindowInsets } from "@/constants/layout";
import { C, Extrude, Fonts, R, S, Type, textDepth, themeTone, themed, userTone } from "@/constants/theme";
import { Raised, raisedText } from "@/kit/Raised";
import { Surface } from "@/kit/Surface";
import { Switch } from "@/kit/Switch";
import { iconFor, numberFormat, tagColor } from "@kopiyka/core";
import { t } from "@/i18n";
import { HIDDEN, usePrivate } from "@/lib/privacy";
import { ButtonText, ShrinkGroup } from "@/kit/ButtonText";

export function SheetFrame({ top, bottom, onHeight, scroll = true }: { top: ReactNode; bottom: ReactNode; onHeight?: (height: number) => void; scroll?: boolean }) {
  const insets = useSafeAreaInsets();
  const room = useSheetRoom();
  const sizes = useRef({ top: 0, bottom: 0 });
  const [over, setOver] = useState(false);
  const report = () => {
    const { top: a, bottom: b } = sizes.current;
    if (!a || !b) return;
    setOver(a + b > room);
    onHeight?.(a + b);
  };
  const onTop = (e: LayoutChangeEvent) => { sizes.current.top = e.nativeEvent.layout.height; report(); };
  const onBottom = (e: LayoutChangeEvent) => { sizes.current.bottom = e.nativeEvent.layout.height; report(); };
  return (
    <View style={{ backgroundColor: C.bgGrouped, maxHeight: room }}>
      <View collapsable={false} style={styles.sheetLead} />
      {scroll ? (
        <ScrollView style={styles.sheetTop} scrollEnabled={over} bounces={false} showsVerticalScrollIndicator={over} keyboardShouldPersistTaps="always">
          <View onLayout={onTop}><ClearOfSides>{top}</ClearOfSides></View>
        </ScrollView>
      ) : (
        <View onLayout={onTop} style={styles.sheetTop}><ClearOfSides style={styles.sheetTop}>{top}</ClearOfSides></View>
      )}
      <View onLayout={onBottom} style={{ paddingBottom: Math.max(S.lg, insets.bottom - S.lg), paddingTop: S.md, gap: S.md }}>{bottom}</View>
    </View>
  );
}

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

export { ButtonText, ShrinkGroup };

const AnimatedPressable = Reanimated.createAnimatedComponent(Pressable);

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

export function useTextScale(max = 2): number {
  const { fontScale } = useWindowDimensions();
  return Math.min(Math.max(fontScale, 1), max);
}

export function useLargeText(): boolean {
  return useWindowDimensions().fontScale >= 1.6;
}

const CHIP_SCALE = 1.5;

export function CountBadge({ count, onAccent }: { count: number; onAccent?: boolean }) {
  return (
    <View style={[styles.count, { backgroundColor: onAccent ? C.onTint : C.tintFill }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Text style={[styles.countText, { color: onAccent ? C.tint : C.onTint }]} maxFontSizeMultiplier={1.3}>{count}</Text>
    </View>
  );
}

export function Chip({ label, icon, active, onPress, onLongPress, a11yHint, a11yLabel, tint, compact, disabled, cell, trailing, raised, count }: { label: string; icon?: SFSymbol; active?: boolean; onPress?: () => void; tint?: string; compact?: boolean; disabled?: boolean;
  raised?: boolean;
  count?: number;
  trailing?: SFSymbol;
  a11yLabel?: string;
  onLongPress?: () => void; a11yHint?: string;
  cell?: boolean }) {
  const flat = useContext(FlatCells) && cell;
  const scale = useTextScale(cell ? 1.3 : CHIP_SCALE);
  return (
    <Raised onPress={onPress} onLongPress={onLongPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={a11yLabel ?? label} accessibilityHint={a11yHint} accessibilityState={{ selected: !!active, disabled: !!disabled }}
      accessibilityActions={onLongPress ? [{ name: "longpress", label: a11yHint ?? label }] : undefined} onAccessibilityAction={onLongPress ? (e) => { if (e.nativeEvent.actionName === "longpress") onLongPress(); } : undefined}
      flat={!raised} size="control" tone={active ? "accent" : "plain"} face={active ? undefined : raised ? C.card : C.fill} radius={cell ? R.md : R.pill} haptic="selection"
      style={[styles.chip, compact && styles.chipCompact, cell && styles.chipCell, flat && styles.chipCellFlat, raised && !active && styles.chipRaised]}>
      {icon ? <SymbolView name={icon} size={Math.round(15 * scale)} tintColor={active ? C.onTint : tint ?? C.tint} /> : null}
      {cell
        ? <ButtonText fit={1} style={[styles.chipText, styles.chipCellText, flat && styles.chipCellFlatText, active && styles.chipTextActive]} maxFontSizeMultiplier={1.3}>{label}</ButtonText>
        : <ButtonText style={[styles.chipText, active && styles.chipTextActive]} maxFontSizeMultiplier={CHIP_SCALE}>{label}</ButtonText>}
      {count ? <CountBadge count={count} onAccent={active} /> : null}
      {trailing ? <SymbolView name={trailing} size={Math.round(11 * scale)} weight="bold" tintColor={active ? C.onTint : C.secondary} /> : null}
    </Raised>
  );
}

const FlatCells = createContext(false);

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

export function AmountPill({ minor, currency, neutral, warn, secret }: { minor: number; currency: string; neutral?: boolean; warn?: boolean; secret?: boolean }) {
  const neg = minor < 0;
  const negColor = warn ? C.orange : C.red;
  return (
    <View style={[styles.pill, neutral ? styles.pillNeutral : neg ? (warn ? styles.pillWarn : styles.pillNeg) : styles.pillPos]}>
      <Money minor={minor} currency={currency} style={[styles.pillText, { color: neutral ? C.label : neg ? negColor : C.green }]} sign={!neutral && !neg} secret={secret} />
    </View>
  );
}

export function ChipRow({ children }: { children: ReactNode }) {
  return <View style={styles.chipRow}>{children}</View>;
}

export { Segmented } from "@/kit/Segmented";

const ROW_IN = FadeInAnim.duration(220);
const ROW_OUT = FadeOut.duration(150);

export function AppearList({ children }: { children: ReactNode }) {
  return <LayoutAnimationConfig skipEntering skipExiting>{children}</LayoutAnimationConfig>;
}

export function Row({ title, titleNode, subtitle, subtitleColor, left, right, onPress, icon, iconColor, iconFill, destructive, badge, style, toggled, selected, appear }: {
  title: string; titleNode?: ReactNode; subtitle?: string; subtitleColor?: ColorValue; left?: ReactNode; right?: ReactNode; onPress?: () => void; icon?: SFSymbol; iconColor?: string; iconFill?: string | null; destructive?: boolean;
  badge?: string; style?: StyleProp<ViewStyle>;
  toggled?: boolean;
  selected?: boolean;
  appear?: boolean;
}) {
  const tone = iconFill ? { fill: iconFill, glyph: "white" } : iconColor ? themeTone(iconColor) : { fill: C.tintFill, glyph: C.onTint };
  const row = (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={toggled != null ? "switch" : onPress ? "button" : undefined} accessibilityState={toggled != null ? { checked: toggled } : selected != null ? { selected } : undefined} accessibilityLabel={[title, badge, subtitle].filter(Boolean).join(", ")} style={({ pressed }) => [styles.row, pressed && { backgroundColor: C.fill }, style]}>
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
  return appear ? <Reanimated.View entering={ROW_IN} exiting={ROW_OUT}>{row}</Reanimated.View> : row;
}

export function Card({ children, style, raised }: { children: ReactNode; style?: StyleProp<ViewStyle>; raised?: boolean }) {
  return <Surface raised={raised} style={[styles.card, raised && styles.cardRaised, style]}>{children}</Surface>;
}

export function SectionHeader({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <View style={styles.sectionHeader} accessibilityRole="header">
      <Text style={styles.sectionText}>{children}</Text>
      {right}
    </View>
  );
}

export function Money({ minor, currency, style, colored, sign, approx, maxScale = 2, secret }: { minor: number; currency: string; style?: StyleProp<TextStyle>; colored?: boolean; sign?: boolean; approx?: boolean; maxScale?: number; secret?: boolean }) {
  const hidden = usePrivate() && !!secret;
  const neg = minor < 0;
  const abs = Math.abs(minor);
  const d = 2;
  const { decimal, grouping } = numberFormat();
  const int = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, grouping);
  const frac = String(abs % 100).padStart(d, "0");
  const color = colored ? (neg ? C.label : C.green) : C.label;
  return (
    <Text style={[styles.money, { color }, style]} maxFontSizeMultiplier={maxScale}>
      {hidden ? HIDDEN : <>{approx ? "≈" : ""}{neg ? "−" : sign ? "+" : ""}{int}{decimal}{frac}</>} <Text style={{ opacity: 0.55, fontSize: 13 }}>{currency}</Text>
    </Text>
  );
}

export function ProgressBar({ ratio, color, height = 10 }: { ratio: number; color: string | ColorValue; height?: number }) {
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
      <Animated.View style={{ height, borderRadius: height / 2, backgroundColor: C.edge, width: "100%", opacity: width ? 1 : 0,
        transform: [{ translateX: anim.interpolate({ inputRange: [0, 1], outputRange: [-width, 0] }) }] }}>
        <View style={{ height: height - Math.max(2, Math.round(height * 0.3)), borderRadius: height / 2, backgroundColor: color }} />
      </Animated.View>
    </View>
  );
}

export function FadeIn({ children, delay = 0, style }: { children: ReactNode; delay?: number; style?: StyleProp<ViewStyle> }) {
  const [anim] = useState(() => new Animated.Value(reduceMotion() ? 1 : 0));
  useEffect(() => { if (!reduceMotion()) Animated.timing(anim, { toValue: 1, duration: 320, delay, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(); }, [anim, delay]);
  return <Animated.View style={[style, { opacity: anim, transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }]}>{children}</Animated.View>;
}

export function PressCard({ children, style, onPress, onLongPress, accessibilityLabel, accessibilityHint, disabled }: {
  children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; onLongPress?: () => void; accessibilityLabel?: string; accessibilityHint?: string; disabled?: boolean;
}) {
  return (
    <Raised flat onPress={onPress} disabled={disabled} delayLongPress={400} radius={R.card}
      onLongPress={onLongPress ? () => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); onLongPress(); } : undefined}
      accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityHint={accessibilityHint}
      accessibilityActions={onLongPress ? [{ name: "longpress", label: accessibilityHint ?? accessibilityLabel ?? "" }] : undefined}
      onAccessibilityAction={onLongPress ? (e) => { if (e.nativeEvent.actionName === "longpress") onLongPress(); } : undefined}
      style={[style, styles.pressCard]}>
      {children}
    </Raised>
  );
}

export function TagPill({ name, color, onPress }: { name: string; color?: string | null; onPress?: () => void }) {
  const tone = userTone(tagColor(name, color));
  return (
    <Tap onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? "button" : undefined} accessibilityLabel={t("ui.tagA11y", { name })} style={[styles.tag, { backgroundColor: tone.wash, borderColor: tone.rim }]}>
      <ButtonText style={[styles.tagText, { color: tone.ink }]}>#{name}</ButtonText>
    </Tap>
  );
}

export function HeaderBar({ title, left, right, style }: { title: string; left?: ReactNode; right?: ReactNode; style?: StyleProp<ViewStyle> }) {
  const [w, setW] = useState({ row: 0, l: 0, r: 0 });
  const measure = (k: "row" | "l" | "r") => (e: LayoutChangeEvent) => {
    const v = Math.ceil(e.nativeEvent.layout.width);
    setW((p) => (p[k] === v ? p : { ...p, [k]: v }));
  };
  const side = Math.max(w.l, w.r);
  const balance = w.row > 0 && w.row - 2 * S.lg - 2 * side - 2 * S.sm >= 96;
  return (
    <View style={[styles.headerBar, style]} onLayout={measure("row")}>
      <View style={[styles.headerSide, { justifyContent: "flex-start" }, balance && { width: side }]}><View style={styles.headerAction} onLayout={measure("l")}>{left}</View></View>
      <Text style={styles.modalTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.3}>{title}</Text>
      <View style={[styles.headerSide, { justifyContent: "flex-end" }, balance && { width: side }]}><View style={styles.headerAction} onLayout={measure("r")}>{right}</View></View>
    </View>
  );
}

export function PickerList<T>({ header, style, contentContainerStyle, ...rest }: Omit<FlatListProps<T>, "ListHeaderComponent"> & { header: ReactNode }) {
  return <FlatList stickyHeaderIndices={[0]} extraData={rest.renderItem} {...rest} style={[styles.pickerList, style]} contentContainerStyle={[styles.pickerContent, contentContainerStyle]} ListHeaderComponent={<View style={styles.pickerHead}>{header}</View>} />;
}
export function PickerSections<T, S>({ header, style, contentContainerStyle, ...rest }: Omit<SectionListProps<T, S>, "ListHeaderComponent"> & { header: ReactNode }) {
  return <SectionList stickySectionHeadersEnabled={false} extraData={rest.renderItem} {...rest} style={[styles.pickerList, style]} contentContainerStyle={[styles.pickerContent, contentContainerStyle]} ListHeaderComponent={<View style={styles.pickerHead}>{header}</View>} />;
}

export function PickerHeader({ title, clear, done, children }: {
  title: string;
  clear?: { label: string; onPress: () => void; active?: boolean; a11y?: string };
  done: { onPress: () => void; count?: number; disabled?: boolean };
  children?: ReactNode;
}) {
  return (
    <>
      <HeaderBar style={styles.pickerBar} title={title}
        left={clear ? <Tap onPress={clear.onPress} hitSlop={10} accessibilityRole="button" accessibilityLabel={clear.a11y ?? clear.label}><ButtonText style={[styles.pickerLink, clear.active && { fontFamily: Fonts.rounded, fontWeight: "700" }]} maxFontSizeMultiplier={1.3}>{clear.label}</ButtonText></Tap> : undefined}
        right={<HeaderAction label={t("common.done")} count={done.count} a11y={done.count ? t("pick.doneCount", { count: done.count }) : t("common.done")} onPress={done.onPress} disabled={done.disabled} />} />
      {children}
    </>
  );
}

export function cardCell(index: number, count: number): StyleProp<ViewStyle> {
  return [styles.cardCell, index === 0 && styles.cardCellFirst, index === count - 1 && styles.cardCellLast, index > 0 && styles.cardCellSep];
}

export function PickCheck({ state }: { state: boolean | "half" }) {
  return <SymbolView name={state === "half" ? "minus.circle.fill" : state ? "checkmark.circle.fill" : "circle"} size={22} tintColor={state === true ? C.tint : C.tertiary} />;
}

export function ModalHeader({ title, left, right }: { title: string; left?: { label: string; onPress: () => void }; right?: { label: string; onPress: () => void; disabled?: boolean; bold?: boolean } }) {
  return (
    <HeaderBar title={title} style={styles.modalHeader}
      left={left ? <HeaderAction plain label={left.label} onPress={left.onPress} /> : null}
      right={!right ? null : <HeaderAction plain={right.bold === false} label={right.label} onPress={right.onPress} disabled={right.disabled} />} />
  );
}

function HeaderAction({ label, a11y, onPress, disabled, plain, count }: { label: string; a11y?: string; onPress: () => void; disabled?: boolean; plain?: boolean; count?: number }) {
  return (
    <Raised onPress={onPress} disabled={disabled} tone={plain ? "plain" : "accent"} radius={R.pill} hitSlop={8} haptic="light" style={styles.mainAction}
      accessibilityRole="button" accessibilityLabel={a11y ?? label}>
      <View style={styles.actionRow}>
        <ButtonText fit={1} style={[styles.mainActionText, plain && { color: raisedText("plain") }]} maxFontSizeMultiplier={1.3}>{label}</ButtonText>
        {count ? <CountBadge count={count} onAccent={!plain} /> : null}
      </View>
    </Raised>
  );
}

export function ToggleRow({ title, subtitle, value, onChange, icon, iconColor, style }: { title: string; subtitle?: string; value: boolean; onChange: (v: boolean) => void; icon?: SFSymbol; iconColor?: string; style?: StyleProp<ViewStyle> }) {
  return (
    <Row title={title} subtitle={subtitle} icon={icon} iconColor={iconColor} onPress={() => onChange(!value)} style={style} toggled={value}
      right={<Switch value={value} onValueChange={onChange} accessibilityLabel={title} />} />
  );
}

export function CardAction({ icon, label, a11y, color, onPress, grow }: { icon: SFSymbol; label: string; a11y?: string; color: ColorValue; onPress: () => void; grow?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={a11y ?? label}
      style={({ pressed }) => [styles.cardAction, grow && styles.grow, pressed && { backgroundColor: C.fill }]}>
      <SymbolView name={icon} size={16} tintColor={color} />
      {grow ? <ButtonText style={[styles.cardActionText, { color }]}>{label}</ButtonText> : null}
    </Pressable>
  );
}

export function DeleteRow({ label, onPress, icon = "trash" }: { label: string; onPress: () => void; icon?: SFSymbol }) {
  return (
    <Tap onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={styles.deleteRow}>
      <SymbolView name={icon} size={15} tintColor={C.red} />
      <ButtonText style={styles.deleteText}>{label}</ButtonText>
    </Tap>
  );
}

export function CategoryIcon({ name, icon, color, size = 30 }: { name: string; icon?: string | null; color?: string | null; size?: number }) {
  const m = iconFor(name, { icon: icon ?? null, color: color ?? null });
  const tone = userTone(m.color);
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.28, backgroundColor: tone.tile, alignItems: "center", justifyContent: "center" }}>
      <SymbolView name={m.icon as SFSymbol} size={size * 0.55} tintColor={tone.ink} />
    </View>
  );
}

export function CategoryIconStack({ items, size = 30, max = 3, cutout = C.card }: {
  items: { name: string; icon?: string | null; color?: string | null }[]; size?: number; max?: number; cutout?: ColorValue;
}) {
  const shown = items.slice(0, max);
  if (shown.length <= 1) return <CategoryIcon name={shown[0]?.name ?? "?"} icon={shown[0]?.icon} color={shown[0]?.color} size={size} />;
  const tile = size * 0.9;
  const step = tile * 0.55;
  return (
    <View style={{ width: step * (shown.length - 1) + tile, height: size, justifyContent: "center" }}>
      {shown.map((it, i) => {
        const m = iconFor(it.name, { icon: it.icon ?? null, color: it.color ?? null });
        return (
          <View key={`${it.name}-${i}`} style={{
            position: "absolute", left: i * step, width: tile, height: tile, borderRadius: tile * 0.28,
            backgroundColor: cutout, borderWidth: i ? 1.5 : 0, borderColor: cutout, overflow: "hidden",
          }}>
            <View style={{ flex: 1, backgroundColor: userTone(m.color).tile, alignItems: "center", justifyContent: "center" }}>
              <SymbolView name={m.icon as SFSymbol} size={tile * 0.55} tintColor={userTone(m.color).ink} />
            </View>
          </View>
        );
      })}
    </View>
  );
}

export function CategoryIconGrid({ items, size = 34 }: { items: { name: string; icon?: string | null; color?: string | null }[]; size?: number }) {
  if (items.length <= 1) return <CategoryIcon name={items[0]?.name ?? "?"} icon={items[0]?.icon} color={items[0]?.color} size={size} />;
  const gap = 2;
  const cell = (size - gap) / 2;
  const shown = items.length > 4 ? items.slice(0, 3) : items;
  const more = items.length - shown.length;
  return (
    <View style={{ width: size, height: size, flexDirection: "row", flexWrap: "wrap", gap, alignContent: "center", justifyContent: "center" }}>
      {shown.map((it, i) => {
        const m = iconFor(it.name, { icon: it.icon ?? null, color: it.color ?? null });
        const tone = userTone(m.color);
        return (
          <View key={`${it.name}-${i}`} style={{ width: cell, height: cell, borderRadius: cell * 0.3, backgroundColor: tone.tile, alignItems: "center", justifyContent: "center" }}>
            <SymbolView name={m.icon as SFSymbol} size={cell * 0.62} tintColor={tone.ink} />
          </View>
        );
      })}
      {more ? (
        <View style={{ width: cell, height: cell, borderRadius: cell * 0.3, backgroundColor: C.fill, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontFamily: Fonts.rounded, fontSize: cell * 0.5, fontWeight: "700", color: C.secondary }} allowFontScaling={false}>+{more}</Text>
        </View>
      ) : null}
    </View>
  );
}

export function BigButton({ label, onPress, destructive, disabled }: { label: string; onPress: () => void; destructive?: boolean; disabled?: boolean }) {
  return (
    <Raised onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} size="hero" tone={destructive ? "danger" : "accent"} radius={R.lg} haptic="light" style={styles.big}>
      <ButtonText style={styles.bigText}>{label}</ButtonText>
    </Raised>
  );
}

export function StatPair({ stats }: { stats: { label: string; minor: number; currency: string; color?: ColorValue; approx?: boolean; onPress?: () => void; a11y?: string; active?: boolean }[] }) {
  const value = (s: (typeof stats)[number]) => (
    <Reanimated.View key={`${s.minor}${s.currency}`} entering={FadeInAnim.duration(220)}>
      <Money secret maxScale={1.2} minor={s.minor} currency={s.currency} approx={s.approx} style={[styles.statValue, s.color ? { color: s.color } : null]} />
    </Reanimated.View>
  );
  return (
    <View style={styles.stats}>
      {stats.map((s) => (
        s.onPress ? (
          <Raised flat key={s.label} onPress={s.onPress} radius={R.card} style={[styles.stat, s.active && styles.statActive]}
            accessibilityRole="button" accessibilityLabel={s.a11y ?? t("ui.approxA11y", { label: s.label })} accessibilityState={s.active !== undefined ? { selected: s.active } : undefined}>
            <Text style={styles.statLabel} maxFontSizeMultiplier={1.4}>{s.label}</Text>
            {value(s)}
          </Raised>
        ) : (
          <Surface key={s.label} style={styles.stat}>
            <Text style={styles.statLabel} maxFontSizeMultiplier={1.4}>{s.label}</Text>
            {value(s)}
          </Surface>
        )
      ))}
    </View>
  );
}

export function ScreenNote({ children, more }: { children: ReactNode; more?: ReactNode }) {
  return <InfoNote more={more} style={styles.screenNote}>{children}</InfoNote>;
}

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
  sheetTop: { flexGrow: 0, flexShrink: 1 },
  sheetLead: { height: 0 },
  cardCell: { marginHorizontal: S.lg, backgroundColor: C.card, overflow: "hidden" },
  cardCellFirst: { borderTopLeftRadius: R.card, borderTopRightRadius: R.card },
  cardCellLast: { borderBottomLeftRadius: R.card, borderBottomRightRadius: R.card },
  cardCellSep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  pickerList: { flex: 1, backgroundColor: C.bgGrouped },
  pickerContent: { paddingBottom: 60 },
  pickerHead: { backgroundColor: C.bgGrouped, paddingBottom: S.sm },
  pickerBar: { paddingTop: S.md },
  pickerLink: { fontFamily: Fonts.rounded, color: C.tint, fontSize: 15 },
  mainAction: { minHeight: 34, paddingHorizontal: 14, paddingVertical: 4, justifyContent: "center", marginRight: Extrude.control.x, marginBottom: Extrude.control.y },
  actionRow: { flexDirection: "row", alignItems: "center", gap: S.xs },
  count: { minWidth: 20, height: 20, borderRadius: R.pill, paddingHorizontal: 6, alignItems: "center", justifyContent: "center" },
  countText: { ...Type.caption2, fontVariant: ["tabular-nums"] },
  mainActionText: { color: C.onTint, fontSize: 15, fontFamily: Fonts.rounded, fontWeight: "800" },
  pressCard: { overflow: "hidden" },
  busy: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.35)" },
  busyCard: { alignItems: "center", gap: S.md, paddingHorizontal: S.xl, paddingVertical: S.xl, borderRadius: R.card, backgroundColor: C.card, minWidth: 200 },
  busyText: { fontFamily: Fonts.rounded, color: C.label, fontSize: 15, textAlign: "center" },
  screenNote: { paddingHorizontal: S.xl, paddingTop: S.md, paddingBottom: S.xs },
  footnote: { paddingHorizontal: S.xl, marginTop: S.sm },
  noteRow: { flexDirection: "row", alignItems: "flex-start", gap: S.sm },
  noteText: { flex: 1, color: C.tertiary, fontSize: 13, lineHeight: 18 },
  noteInfo: { paddingTop: 1 },
  noteMore: { marginTop: S.xs },
  title: { ...Type.title, color: C.label, ...textDepth() },
  subtle: { fontSize: 15, color: C.secondary },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: S.sm, paddingHorizontal: S.lg },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: R.sm },
  pillNeg: { backgroundColor: C.redSoft },
  pillWarn: { backgroundColor: C.orangeSoft },
  pillPos: { backgroundColor: C.greenSoft },
  pillNeutral: { backgroundColor: C.fill },
  pillText: { fontFamily: Fonts.rounded, fontSize: 15, fontWeight: "600" },
  chip: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 12, minHeight: 38, paddingVertical: 6, borderRadius: R.pill, flexGrow: 1, flexBasis: "auto", minWidth: 0, maxWidth: "100%" },
  chipRaised: { borderWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  chipCompact: { flexGrow: 0, flexBasis: "auto", minWidth: 0 },
  chipText: { fontFamily: Fonts.rounded, color: C.label, fontSize: 15, fontWeight: "500" },
  chipTextActive: { color: C.onTint },
  chipCell: { flexDirection: "column", flexGrow: 1, flexShrink: 1, alignSelf: "stretch", minHeight: 50, paddingHorizontal: 4, paddingVertical: 6, gap: 3, borderRadius: R.md },
  chipCellFlat: { flexDirection: "row", alignItems: "center", justifyContent: "center", minHeight: 36, paddingVertical: 4, gap: 5 },
  chipCellFlatText: { alignSelf: "center", flexShrink: 1 },
  chipCellText: { alignSelf: "stretch", textAlign: "center", fontSize: 13 },
  chipGrid: { gap: S.sm, paddingHorizontal: S.md },
  chipGridRow: { flexDirection: "row", gap: S.sm },
  chipGridCell: { flex: 1, minWidth: 0, flexDirection: "row" },
  row: { flexDirection: "row", alignItems: "center", gap: S.md, paddingHorizontal: S.lg, paddingVertical: 8, minHeight: 50, backgroundColor: C.card },
  rowTitle: { ...Type.body, fontFamily: Fonts.rounded, color: C.label },
  rowTitleLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  badge: { flexShrink: 0, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, backgroundColor: C.tintFill },
  badgeText: { fontFamily: Fonts.rounded, fontSize: 11, fontWeight: "700", color: C.onTint, textTransform: "uppercase", letterSpacing: 0.4 },
  rowSub: { ...Type.footnote, color: C.secondary, marginTop: 1 },
  iconBox: { width: 30, height: 30, borderRadius: R.sm, alignItems: "center", justifyContent: "center" },
  card: { overflow: "hidden", marginHorizontal: S.lg },
  cardRaised: { borderWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  stats: { flexDirection: "row", gap: S.md, paddingHorizontal: S.lg, paddingTop: S.sm, paddingBottom: S.md },
  stat: { flex: 1, paddingHorizontal: S.md, paddingVertical: 10, gap: 3 },
  statActive: { borderWidth: 1.5, borderColor: C.tint },
  statLabel: { fontFamily: Fonts.rounded, color: C.secondary, fontSize: 12, fontWeight: "600", textTransform: "uppercase", letterSpacing: 0.5 },
  statValue: { fontSize: 20, fontWeight: "800", fontFamily: Fonts.rounded },
  sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", paddingHorizontal: S.xl, paddingTop: S.xl, paddingBottom: S.sm },
  cardAction: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: S.sm, minHeight: 44, paddingHorizontal: S.md },
  cardActionText: { ...Type.callout, flexShrink: 1 },
  grow: { flex: 1 },
  sectionText: { ...Type.section, color: C.secondary },
  money: { fontSize: 17, fontVariant: ["tabular-nums"], fontWeight: "600", fontFamily: Fonts.rounded },
  deleteRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 44 },
  tag: { paddingHorizontal: 8, minHeight: 24, paddingVertical: 2, borderRadius: R.pill, borderWidth: 1, alignItems: "center", justifyContent: "center", maxWidth: 200 },
  tagText: { fontFamily: Fonts.rounded, fontSize: 13, fontWeight: "600" },
  headerBar: { flexDirection: "row", alignItems: "center", paddingHorizontal: S.lg },
  modalHeader: { minHeight: 56 },
  headerSide: { flexDirection: "row", flexShrink: 0, flexGrow: 0 },
  headerAction: { flexShrink: 0 },
  modalTitle: { ...Type.title3, flex: 1, flexShrink: 1, minWidth: 0, marginHorizontal: S.sm, textAlign: "center", color: C.label, ...textDepth() },
  deleteText: { fontFamily: Fonts.rounded, color: C.red, fontSize: 15, fontWeight: "500" },
  big: { marginHorizontal: S.lg, minHeight: 52, paddingVertical: 10, paddingHorizontal: S.lg, alignItems: "center", justifyContent: "center" },
  bigText: { color: C.onTint, fontSize: 17, fontWeight: "800", fontFamily: Fonts.rounded },
}));
