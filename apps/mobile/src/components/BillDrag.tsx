import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type ReactNode, type RefObject } from "react";
import { StyleSheet, Text, View, useWindowDimensions, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SymbolView } from "expo-symbols";
import * as Haptics from "expo-haptics";
import Animated, { Easing, FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import { ALL, formatMinor, inOrder, type BillItem, type Holder, type ItemOrder } from "@kopiyka/core";
import { C, Elevation, Fonts, R, S, Type, themed } from "@/constants/theme";
import { t } from "@/i18n";
import { rangePick } from "@/lib/rangePick";
import { ButtonText, ShrinkGroup, Tap } from "@/components/ui";

interface Zone { holder: Holder; label: string; view: View | null }
type Rect = { x: number; y: number; w: number; h: number };
interface Ctx {
  register: (holder: Holder, label: string) => (v: View | null) => void;
  lift: (item: BillItem, x: number, y: number, relX: number, relY: number, row: View | null) => void;
  hover: (x: number, y: number) => void;
  drop: (x: number, y: number) => void;
  cancel: () => void;
  over: Holder | null;
  lifted: string | null;
  x: SharedValue<number>;
  y: SharedValue<number>;
  picked: Set<string>;
  pickAll: (keys: string[]) => void;
  pick: (key: string) => void;
  order: ItemOrder;
  slideStart: (order: string[], anchor: string) => void;
  slideMove: (at: string) => void;
  slideEnd: () => void;
  sliding: boolean;
  scroll: RefObject<ComponentType | null>;
  currency: string;
}
const DragCtx = createContext<Ctx | null>(null);

const PER_ROW = 5;
const LIFT_SCALE = 1.04;

function targetWidth(screen: number, count: number, fontScale: number): number {
  const room = Math.min(screen, 600) - S.lg * 2;
  const n = Math.min(count, Math.max(2, Math.floor(PER_ROW / Math.max(fontScale, 1))));
  return Math.min(96 * Math.max(fontScale, 1), Math.floor((room - S.sm * (n - 1)) / n));
}

export function BillDrag({ currency, onMove, avatar, other, order = "receipt", children }: {
  currency: string; onMove: (key: string, to: Holder) => void; avatar: (holder: Holder) => ReactNode;
  other?: { label: string; icon: ReactNode; onPick: (keys: string[]) => void }; order?: ItemOrder; children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const zones = useRef(new Map<Holder, Zone>());
  const [dock, setDock] = useState<Zone[]>([]);
  const rects = useRef(new Map<Holder, Rect>());
  const docked = useRef(new Map<Holder, Rect>());
  const root = useRef<View>(null);
  const ox = useSharedValue(0), oy = useSharedValue(0), gx = useSharedValue(0), gy = useSharedValue(0), ready = useSharedValue(0);
  const x = useSharedValue(0), y = useSharedValue(0);
  const [rowWidth, setRowWidth] = useState(0);
  const delta = useRef({ x: 0, y: 0 });
  const [lifted, setLifted] = useState<BillItem | null>(null);
  const [over, setOver] = useState<Holder | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const slid = useRef(false);
  const slide = useRef<{ order: string[]; base: Set<string>; anchor: string; last: string; target: boolean } | null>(null);
  const [sliding, setSliding] = useState(false);
  const scroll = useRef<ComponentType | null>(null);
  const pickedNow = useRef(picked);
  useLayoutEffect(() => { pickedNow.current = picked; }, [picked]);

  const register = useCallback((holder: Holder, label: string) => (v: View | null) => {
    if (v) zones.current.set(holder, { holder, label, view: v }); else zones.current.delete(holder);
  }, []);
  const ordered = useCallback(() => {
    const all = [...zones.current.values()];
    return [...all.filter((z) => z.holder === ALL), ...all.filter((z) => z.holder !== ALL)];
  }, []);
  const refreshDock = useCallback(() => setDock(ordered()), [ordered]);
  const hit = (px: number, py: number): Holder | null => {
    const mx = px - delta.current.x, my = py - delta.current.y;
    const inside = (r: Rect) => mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h;
    for (const [holder, r] of docked.current) if (inside(r)) return holder;
    for (const [holder, r] of rects.current) if (inside(r)) return holder;
    return null;
  };
  const lift = useCallback((item: BillItem, px: number, py: number, relX: number, relY: number, row: View | null) => {
    ready.set(0);
    gx.set(relX); gy.set(relY);
    row?.measureInWindow((cx, cy, cw) => {
      delta.current = { x: px - relX - cx, y: py - relY - cy };
      setRowWidth(cw);
      root.current?.measureInWindow((wx, wy) => {
        ox.set(wx + delta.current.x); oy.set(wy + delta.current.y);
        ready.set(withTiming(1, { duration: 140, easing: Easing.out(Easing.cubic) }));
      });
    });
    rects.current.clear();
    docked.current.clear();
    for (const z of zones.current.values()) z.view?.measureInWindow((zx, zy, w, h) => rects.current.set(z.holder, { x: zx, y: zy, w, h }));
    x.set(px); y.set(py);
    setDock(ordered());
    setLifted(item);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  }, [x, y, ox, oy, gx, gy, ready, ordered]);
  const hover = useCallback((px: number, py: number) => {
    const h = hit(px, py);
    setOver((cur) => { if (h !== cur && h) void Haptics.selectionAsync(); return h; });
  }, []);
  const drop = useCallback((px: number, py: number) => {
    const h = hit(px, py);
    setLifted((item) => {
      if (item && h && h !== item.holder) { onMove(item.key, h); void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); }
      return null;
    });
    setOver(null);
  }, [onMove]);
  const cancel = useCallback(() => { setLifted(null); setOver(null); }, []);
  const follow = useAnimatedStyle(() => ({
    opacity: ready.value > 0 ? 1 : 0,
    transform: [{ translateX: x.value - ox.value - gx.value }, { translateY: y.value - oy.value - gy.value }, { scale: 1 + (LIFT_SCALE - 1) * ready.value }],
  }));
  const pickAll = useCallback((keys: string[]) => {
    refreshDock();
    void Haptics.selectionAsync();
    setPicked((cur) => (keys.length && keys.every((k) => cur.has(k)) ? new Set() : new Set(keys)));
  }, [refreshDock]);
  const pick = useCallback((key: string) => {
    if (slid.current) return;
    refreshDock();
    void Haptics.selectionAsync();
    setPicked((cur) => { const n = new Set(cur); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  }, [refreshDock]);
  const slideStart = useCallback((list: string[], anchor: string) => {
    const base = pickedNow.current;
    const target = !base.has(anchor);
    slide.current = { order: list, base, anchor, last: anchor, target };
    slid.current = true;
    refreshDock();
    setSliding(true);
    void Haptics.selectionAsync();
    setPicked(rangePick(list, base, anchor, anchor, target));
  }, [refreshDock]);
  const slideMove = useCallback((at: string) => {
    const st = slide.current;
    if (!st || at === st.last) return;
    st.last = at;
    void Haptics.selectionAsync();
    setPicked(rangePick(st.order, st.base, st.anchor, at, st.target));
  }, []);
  const slideEnd = useCallback(() => {
    slide.current = null;
    setSliding(false);
    setTimeout(() => { slid.current = false; }, 300);
  }, []);
  const moveAll = (to: Holder) => {
    for (const key of picked) onMove(key, to);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setPicked(new Set());
  };
  const value = useMemo(() => ({ register, lift, hover, drop, cancel, over, lifted: lifted?.key ?? null, x, y, currency, picked, pickAll, pick, slideStart, slideMove, slideEnd, sliding, scroll, order }),
    [register, lift, hover, drop, cancel, over, lifted, x, y, currency, picked, pickAll, pick, slideStart, slideMove, slideEnd, sliding, scroll, order]);
  const cells = dock.length + (other ? 1 : 0);
  return (
    <DragCtx.Provider value={value}>
      <View ref={root} style={{ flex: 1 }} collapsable={false}>
        {children}
        {lifted ? (
          <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(120)} pointerEvents="none"
            style={[styles.dock, { paddingBottom: Math.max(insets.bottom, S.lg) }]}>
            <Text style={styles.dockTitle}>{t("people.bill.dropOn")}</Text>
            <ShrinkGroup><View style={styles.targets}>
              {dock.map((z) => {
                const here = z.holder === lifted.holder;
                const on = over === z.holder && !here;
                return (
                  <DockTarget key={z.holder} onMeasure={here ? undefined : (r) => docked.current.set(z.holder, r)}
                    style={[styles.target, { width: targetWidth(width, dock.length, fontScale) }, on && styles.targetOn, here && styles.targetHere]}>
                    {avatar(z.holder)}
                    <ButtonText style={styles.targetName}>{z.label}</ButtonText>
                  </DockTarget>
                );
              })}
            </View></ShrinkGroup>
          </Animated.View>
        ) : null}
        {lifted ? (
          <Animated.View pointerEvents="none" style={[styles.float, { width: rowWidth || undefined }, follow]}>
            <View style={[styles.pickRow, styles.raised]}>
              <SymbolView name="line.3.horizontal" size={14} tintColor={C.tertiary} />
              <Text style={styles.name}>{lifted.name}</Text>
              <Text style={styles.amount}>{formatMinor(lifted.amount_minor, currency)}</Text>
            </View>
          </Animated.View>
        ) : null}
        {picked.size && !lifted ? (
          <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(120)}
            style={[styles.dock, { paddingBottom: Math.max(insets.bottom, S.lg) }]}>
            <View style={styles.dockHead}>
              <Text style={[styles.dockTitle, { flex: 1 }]}>{t("people.bill.moveSelected", { count: picked.size })}</Text>
              <Tap onPress={() => setPicked(new Set())} hitSlop={12} accessibilityRole="button" accessibilityLabel={t("people.bill.clearSelection")}>
                <SymbolView name="xmark.circle.fill" size={22} tintColor={C.tertiary} />
              </Tap>
            </View>
            <ShrinkGroup><View style={styles.targets}>
              {dock.map((z) => (
                <Tap key={z.holder} onPress={() => moveAll(z.holder)} style={[styles.target, { width: targetWidth(width, cells, fontScale) }]}
                  accessibilityRole="button" accessibilityLabel={t("people.bill.moveTo", { name: z.label, count: picked.size })}>
                  {avatar(z.holder)}
                  <ButtonText style={styles.targetName}>{z.label}</ButtonText>
                </Tap>
              ))}
              {other ? (
                <Tap onPress={() => { other.onPick([...picked]); setPicked(new Set()); }} style={[styles.target, { width: targetWidth(width, cells, fontScale) }]}
                  accessibilityRole="button" accessibilityLabel={t("people.bill.moveTo", { name: other.label, count: picked.size })}>
                  {other.icon}
                  <ButtonText style={styles.targetName}>{other.label}</ButtonText>
                </Tap>
              ) : null}
            </View></ShrinkGroup>
          </Animated.View>
        ) : null}
      </View>
    </DragCtx.Provider>
  );
}

function DockTarget({ onMeasure, style, children }: { onMeasure?: (r: Rect) => void; style: StyleProp<ViewStyle>; children: ReactNode }) {
  const ref = useRef<View>(null);
  return (
    <View ref={ref} collapsable={false} style={style}
      onLayout={() => ref.current?.measureInWindow((mx, my, w, h) => onMeasure?.({ x: mx, y: my, w, h }))}>
      {children}
    </View>
  );
}

export function useDropZone(holder: Holder, label: string): { attach: (v: View | null) => void; active: boolean } {
  const ctx = useContext(DragCtx);
  const attach = useMemo(() => ctx?.register(holder, label) ?? (() => {}), [ctx?.register, holder, label]); // eslint-disable-line react-hooks/exhaustive-deps
  return { attach, active: !!ctx && ctx.over === holder && !!ctx.lifted };
}

export function useBillSliding(): boolean {
  return !!useContext(DragCtx)?.sliding;
}

export function useBillScroll(): RefObject<ComponentType | null> | undefined {
  return useContext(DragCtx)?.scroll;
}

export function SelectSpace() {
  return <View style={styles.space} />;
}

export function BillHint({ style, text }: { style: StyleProp<TextStyle>; text?: string }) {
  const ctx = useContext(DragCtx);
  return ctx?.picked.size ? null : <Text style={style}>{text ?? t("people.bill.tickHint")}</Text>;
}

export function SelectAll({ keys }: { keys: string[] }) {
  const ctx = useContext(DragCtx);
  if (!ctx || keys.length < 2) return null;
  const all = keys.every((k) => ctx.picked.has(k));
  return (
    <Tap onPress={() => ctx.pickAll(keys)} hitSlop={10} accessibilityRole="button" accessibilityLabel={all ? t("people.bill.selectNone") : t("people.bill.selectAll")}>
      <ButtonText style={styles.toggle}>{all ? t("people.bill.selectNone") : t("people.bill.selectAll")}</ButtonText>
    </Tap>
  );
}

function BillRow({ item, first }: { item: BillItem; first: boolean }) {
  const ctx = useContext(DragCtx)!;
  const on = ctx.picked.has(item.key);
  const { lift, hover, drop, cancel, pick, x, y } = ctx;
  const [self, setSelf] = useState<View | null>(null);
  const liftHere = useCallback((it: BillItem, ax: number, ay: number, rx: number, ry: number) => lift(it, ax, ay, rx, ry, self), [lift, self]);
  const hold = Gesture.Pan().activateAfterLongPress(300)
    .onStart((e) => { x.set(e.absoluteX); y.set(e.absoluteY); scheduleOnRN(liftHere, item, e.absoluteX, e.absoluteY, e.x, e.y); })
    .onUpdate((e) => { x.set(e.absoluteX); y.set(e.absoluteY); scheduleOnRN(hover, e.absoluteX, e.absoluteY); })
    .onEnd((e) => { scheduleOnRN(drop, e.absoluteX, e.absoluteY); })
    .onFinalize((_e, ok) => { if (!ok) scheduleOnRN(cancel); });
  const tap = Gesture.Tap().onEnd(() => { scheduleOnRN(pick, item.key); });
  return (
    <GestureDetector gesture={Gesture.Exclusive(hold, tap)}>
      <View ref={setSelf} collapsable={false} style={[!first && styles.divider, styles.pickRow, { opacity: ctx.lifted === item.key ? 0.3 : 1 }]}
        accessible accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityActions={[{ name: "activate" }]} onAccessibilityAction={() => pick(item.key)}
        accessibilityLabel={t("people.bill.itemA11y", { name: item.name, amount: `${formatMinor(item.amount_minor, ctx.currency)} ${ctx.currency}` })}
        accessibilityHint={t("people.bill.holdHint")}>
        <SymbolView name={on ? "checkmark.circle.fill" : "circle"} size={22} tintColor={on ? C.tint : C.tertiary} />
        <Text style={styles.name}>{item.name}</Text>
        <Text style={styles.amount}>{formatMinor(item.amount_minor, ctx.currency)}</Text>
      </View>
    </GestureDetector>
  );
}

export function BillChips({ items: given }: { items: BillItem[] }) {
  const ctx = useContext(DragCtx);
  const items = inOrder(given, ctx?.order ?? "receipt", (it) => it.amount_minor);
  const [spans] = useState(() => new Map<string, { y: number; h: number }>());
  const place = (key: string, y: number, h: number) => { spans.set(key, { y, h }); };
  const keyAt = (order: string[], y: number) => order.find((k) => { const sp = spans.get(k); return !!sp && y >= sp.y && y < sp.y + sp.h; }) ?? null;
  if (!items.length) return null;
  const order = items.map((it) => it.key);
  if (!ctx) return null;
  const { slideStart, slideMove, slideEnd } = ctx;
  const slide = Gesture.Pan().runOnJS(true).activeOffsetX([-10, 10]).failOffsetY([-12, 12]).blocksExternalGesture(ctx.scroll)
    .onStart((e) => { const k = keyAt(order, e.y); if (k) slideStart(order, k); })
    .onUpdate((e) => { const k = keyAt(order, e.y); if (k) slideMove(k); })
    .onFinalize(() => slideEnd());
  return (
    <GestureDetector gesture={slide}>
      <View collapsable={false}>
        {items.map((it, i) => (
          <View key={it.key} onLayout={(e) => place(it.key, e.nativeEvent.layout.y, e.nativeEvent.layout.height)}>
            <BillRow item={it} first={i === 0} />
          </View>
        ))}
      </View>
    </GestureDetector>
  );
}

const styles = themed(() => StyleSheet.create({
  space: { height: 200 },
  pickRow: { flexDirection: "row", alignItems: "center", gap: S.md, minHeight: 44, paddingVertical: S.sm },
  toggle: { ...Type.body, fontFamily: Fonts.rounded, color: C.tint },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  name: { ...Type.body, color: C.label, flex: 1 },
  amount: { ...Type.body, color: C.secondary, fontVariant: ["tabular-nums"] },
  dock: { position: "absolute", left: 0, right: 0, bottom: 0, zIndex: 90, paddingTop: S.md, paddingHorizontal: S.lg, gap: S.sm,
    backgroundColor: C.card, borderTopLeftRadius: R.xl, borderTopRightRadius: R.xl, borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  dockTitle: { ...Type.footnote, color: C.secondary, textAlign: "center" },
  dockHead: { flexDirection: "row", alignItems: "center", gap: S.sm, minHeight: 28 },
  targets: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: S.sm },
  target: { minHeight: 84, alignItems: "center", justifyContent: "center", gap: S.xs, padding: S.xs, borderRadius: R.card, backgroundColor: C.fill, borderWidth: 2, borderColor: "transparent" },
  targetOn: { backgroundColor: C.card, borderColor: C.tint, transform: [{ scale: 1.08 }] },
  targetHere: { opacity: 0.4 },
  float: { position: "absolute", left: 0, top: 0, zIndex: 100 },
  raised: { paddingHorizontal: S.md, marginHorizontal: -S.md, borderRadius: R.md, backgroundColor: C.card, borderWidth: StyleSheet.hairlineWidth, borderColor: C.separator, ...Elevation },
  targetName: { ...Type.caption, fontFamily: Fonts.rounded, color: C.label, textAlign: "center" },
}));
