import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type ReactNode, type RefObject } from "react";
import { StyleSheet, Text, View, useWindowDimensions, type StyleProp, type TextStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SymbolView } from "expo-symbols";
import * as Haptics from "expo-haptics";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { ALL, formatMinor, inOrder, type BillItem, type Holder, type ItemOrder } from "@kopiyka/core";
import { C, Fonts, R, S, Type, themed } from "@/constants/theme";
import { t } from "@/i18n";
import { rangePick } from "@/lib/rangePick";
import { ButtonText, ShrinkGroup, Tap } from "@/components/ui";

interface Zone { holder: Holder; label: string }
interface Ctx {
  register: (holder: Holder, label: string) => (v: View | null) => void;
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
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const slid = useRef(false);
  const slide = useRef<{ order: string[]; base: Set<string>; anchor: string; last: string; target: boolean } | null>(null);
  const [sliding, setSliding] = useState(false);
  const scroll = useRef<ComponentType | null>(null);
  const pickedNow = useRef(picked);
  useLayoutEffect(() => { pickedNow.current = picked; }, [picked]);

  const register = useCallback((holder: Holder, label: string) => (v: View | null) => {
    if (v) zones.current.set(holder, { holder, label }); else zones.current.delete(holder);
  }, []);
  const refreshDock = useCallback(() => {
    const all = [...zones.current.values()];
    setDock([...all.filter((z) => z.holder === ALL), ...all.filter((z) => z.holder !== ALL)]);
  }, []);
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
  const value = useMemo(() => ({ register, currency, picked, pickAll, pick, slideStart, slideMove, slideEnd, sliding, scroll, order }),
    [register, currency, picked, pickAll, pick, slideStart, slideMove, slideEnd, sliding, scroll, order]);
  const cells = dock.length + (other ? 1 : 0);
  return (
    <DragCtx.Provider value={value}>
      <View style={{ flex: 1 }}>
        {children}
        {picked.size ? (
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

export function useDropZone(holder: Holder, label: string): { attach: (v: View | null) => void } {
  const ctx = useContext(DragCtx);
  const attach = useMemo(() => ctx?.register(holder, label) ?? (() => {}), [ctx?.register, holder, label]); // eslint-disable-line react-hooks/exhaustive-deps
  return { attach };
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
  return (
      <Tap onPress={() => ctx.pick(item.key)} style={[!first && styles.divider, styles.pickRow]} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
        accessibilityLabel={t("people.bill.itemA11y", { name: item.name, amount: `${formatMinor(item.amount_minor, ctx.currency)} ${ctx.currency}` })}>
        <SymbolView name={on ? "checkmark.circle.fill" : "circle"} size={22} tintColor={on ? C.tint : C.tertiary} />
        <Text style={styles.name}>{item.name}</Text>
        <Text style={styles.amount}>{formatMinor(item.amount_minor, ctx.currency)}</Text>
      </Tap>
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
  target: { minHeight: 84, alignItems: "center", justifyContent: "center", gap: S.xs, padding: S.xs, borderRadius: R.card, backgroundColor: C.fill },
  targetName: { ...Type.caption, fontFamily: Fonts.rounded, color: C.label, textAlign: "center" },
}));
