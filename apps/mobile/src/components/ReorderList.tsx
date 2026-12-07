import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import Animated, { measure, scrollTo, useAnimatedRef, useAnimatedStyle, useDerivedValue, useFrameCallback, useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import ReanimatedSwipeable, { type SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import * as Haptics from "expo-haptics";
import { Empty, ModalHeader, ButtonText, Tap } from "@/components/ui";
import { C, Extrude, R, S, Type, themed, Fonts } from "@/constants/theme";
import { t } from "@/i18n";

const H = 52;
const GAP = S.sm;
const EDGE = 90;
const SPEED = 14;
const MOVE = { duration: 180 };

export type ReorderItem = { id: string; title: string; subtitle?: string; icon?: ReactNode; deletable?: boolean;
  section?: boolean };

type Drag = {
  id: string;
  top: number; scroll: number;
  min: number; max: number;
  ty: number; absY: number;
  blocks: Record<string, string[]>;
  by: string;
};

function layout(order: string[], heights: Record<string, number>, hidden: Record<string, boolean>): { tops: Record<string, number>; total: number } {
  "worklet";
  const tops: Record<string, number> = {};
  let y = 0;
  for (const id of order) {
    tops[id] = y;
    if (!hidden[id]) y += (heights[id] ?? H) + GAP;
  }
  return { tops, total: y };
}

function speedAt(top: number, height: number, absY: number): number {
  "worklet";
  if (!height) return 0;
  if (absY < top + EDGE) return -SPEED * Math.min(1, (top + EDGE - absY) / EDGE);
  if (absY > top + height - EDGE) return SPEED * Math.min(1, (absY - (top + height - EDGE)) / EDGE);
  return 0;
}

export function ReorderList({ title, items, hint, empty, onDone, onMove, moveLabel, keepInSection }: {
  title: string;
  keepInSection?: boolean;
  items: ReorderItem[];
  hint: string;
  empty: { title: string; hint: string };
  onDone: (ids: string[], removed: string[]) => void;
  onMove?: (id: string, order: string[], setOrder: (next: string[]) => void) => void;
  moveLabel?: string;
}) {
  const sections = useMemo(() => Object.fromEntries(items.filter((x) => x.section).map((x) => [x.id, true])) as Record<string, boolean>, [items]);
  const sectioned = items.some((x) => x.section);

  const order = useSharedValue<string[]>(items.map((x) => x.id));
  const orderRef = useRef<string[]>(order.value);
  const [removed, setRemoved] = useState<string[]>([]);
  const heights = useSharedValue<Record<string, number>>({});
  const hidden = useSharedValue<Record<string, boolean>>({});
  const placed = useDerivedValue(() => layout(order.value, heights.value, hidden.value));
  const drag = useSharedValue<Drag>({ id: "", top: 0, scroll: 0, min: 0, max: 0, ty: 0, absY: 0, blocks: {}, by: "" });
  const dragTop = useSharedValue(0);
  const scrollY = useSharedValue(0);
  const content = useSharedValue(0);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const moving = useSharedValue(false);
  const [holding, setHolding] = useState(false);

  const setOrder = useCallback((next: string[]) => { moving.set(true); orderRef.current = next; order.set(next); }, [order, moving]);
  const commit = () => { onDone(orderRef.current, removed); router.back(); };
  const del = useCallback((id: string) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setOrder(orderRef.current.filter((x) => x !== id));
    setRemoved((r) => [...r, id]);
  }, [setOrder]);
  const rowRefs = useRef(new Map<string, SwipeableMethods>());

  const dropped = useCallback((next: string[]) => { orderRef.current = next; setHolding(false); }, []);
  const tick = useCallback(() => { void Haptics.selectionAsync(); }, []);
  const lift = useCallback(() => { setHolding(true); void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); }, []);

  const follow = useCallback(() => {
    "worklet";
    const d = drag.value;
    if (!d.id) return;
    const top = d.top + d.ty + (scrollY.value - d.scroll);
    dragTop.set(top);
    const shown = order.value.filter((x) => !hidden.value[x]);
    const others = shown.filter((x) => x !== d.id);
    const center = top + (heights.value[d.id] ?? H) / 2;
    let k = 0, y = 0;
    for (const o of others) {
      const h = heights.value[o] ?? H;
      if (y + h / 2 < center) k++;
      y += h + GAP;
    }
    k = Math.min(d.max, Math.max(d.min, k));
    if (shown.indexOf(d.id) === k) return;
    const next = [...others.slice(0, k), d.id, ...others.slice(k)];
    order.set(Object.keys(d.blocks).length ? next.flatMap((x) => [x, ...(d.blocks[x] ?? [])]) : next);
    scheduleOnRN(tick);
  }, [drag, dragTop, scrollY, order, hidden, heights, tick]);

  const grab = useCallback((id: string, by: string) => {
    "worklet";
    if (drag.value.id) return;
    let o = order.value;
    let blocks: Record<string, string[]> = {};
    if (sections[id]) {
      const hide: Record<string, boolean> = {};
      let head = "";
      for (const x of o) {
        if (sections[x]) { head = x; blocks[x] = []; } else if (head) { blocks[head]!.push(x); hide[x] = true; }
      }
      hidden.set(hide);
    } else blocks = {};
    o = o.filter((x) => !hidden.value[x]);
    const at = o.indexOf(id);
    let min = 0, max = o.length - 1;
    if (!sections[id] && sectioned) {
      min = o.findIndex((x) => sections[x]) + 1;
      if (keepInSection) {
        for (let i = at - 1; i >= 0; i--) if (sections[o[i]!]) { min = i + 1; break; }
        const next = o.findIndex((x, i) => i > at && sections[x]);
        max = next < 0 ? o.length - 1 : next - 1;
      }
    }
    const top = placed.value.tops[id] ?? 0;
    moving.set(true);
    drag.set({ id, top, scroll: scrollY.value, min, max, ty: 0, absY: 0, blocks, by });
    dragTop.set(top);
    scheduleOnRN(lift);
  }, [order, hidden, placed, drag, dragTop, scrollY, moving, sections, sectioned, keepInSection, lift]);

  const release = useCallback((by: string) => {
    "worklet";
    if (!drag.value.id || drag.value.by !== by) return;
    drag.set({ ...drag.value, id: "", blocks: {}, by: "" });
    hidden.set({});
    scheduleOnRN(dropped, order.value);
  }, [drag, hidden, order, dropped]);

  useFrameCallback(() => {
    const d = drag.value;
    if (!d.id) return;
    const m = measure(scrollRef);
    if (!m) return;
    const v = speedAt(m.pageY, m.height, d.absY);
    if (!v) return;
    const next = Math.min(Math.max(0, content.value - m.height), Math.max(0, scrollY.value + v));
    if (next === scrollY.value) return;
    scrollY.set(next);
    scrollTo(scrollRef, 0, next, false);
    follow();
  });

  // eslint-disable-next-line react-hooks/refs
  const gestures = useMemo(() => new Map(items.map(({ id }) => {
    const move = (by: string) => Gesture.Pan()
      .onStart(() => { grab(id, by); })
      .onUpdate((e) => { if (drag.value.by !== by) return; drag.set({ ...drag.value, ty: e.translationY, absY: e.absoluteY }); follow(); })
      .onFinalize(() => { release(by); });
    return [id, {
      grip: move(`g:${id}`).activeOffsetY([-4, 4]).failOffsetX([-12, 12]),
      hold: move(`h:${id}`).activateAfterLongPress(280),
    }];
  })), [items, grab, follow, release, drag]);

  const listStyle = useAnimatedStyle(() => ({ height: Math.max(0, placed.value.total - GAP) }));
  const count = items.length - removed.length;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: C.bgGrouped }}>
      <ModalHeader title={title} left={{ label: t("common.cancel"), onPress: () => router.back() }} right={{ label: t("common.done"), onPress: commit }} />
      <Animated.ScrollView ref={scrollRef} scrollEnabled={!holding} contentContainerStyle={{ padding: S.lg }} scrollEventThrottle={16}
        onScroll={(e) => { if (!holding) scrollY.set(e.nativeEvent.contentOffset.y); }}
        onContentSizeChange={(_w, h) => { content.set(h); }}>
        {count === 0 ? <Empty title={empty.title} hint={empty.hint} /> : <Text style={styles.hint}>{hint}</Text>}
        <Animated.View style={listStyle}>
          {items.map((row) => removed.includes(row.id) ? null : (
            <SortRow key={row.id} row={row} sectioned={sectioned} grip={gestures.get(row.id)!.grip} hold={gestures.get(row.id)!.hold} placed={placed} hidden={hidden} drag={drag} dragTop={dragTop} moving={moving}
              onHeight={(h) => { heights.modify((v) => { "worklet"; v[row.id] = h; return v; }); }}
              holding={holding} onDelete={row.deletable ? () => del(row.id) : undefined}
              moveLabel={moveLabel && !row.section ? moveLabel : undefined}
              onMove={onMove && !row.section ? () => onMove(row.id, orderRef.current, setOrder) : undefined}
              swipeRef={(m) => { if (m) rowRefs.current.set(row.id, m); else rowRefs.current.delete(row.id); }}
              onSwipeOpen={() => { void Haptics.selectionAsync(); rowRefs.current.forEach((m, k) => { if (k !== row.id) m.close(); }); }} />
          ))}
        </Animated.View>
      </Animated.ScrollView>
    </GestureHandlerRootView>
  );
}

function SortRow({ row, sectioned, grip, hold, placed, hidden, drag, dragTop, moving, onHeight, holding, onDelete, onMove, moveLabel, swipeRef, onSwipeOpen }: {
  row: ReorderItem; sectioned: boolean; grip: ReturnType<typeof Gesture.Pan>; hold: ReturnType<typeof Gesture.Pan>;
  placed: SharedValue<{ tops: Record<string, number>; total: number }>; hidden: SharedValue<Record<string, boolean>>;
  drag: SharedValue<Drag>; dragTop: SharedValue<number>; moving: SharedValue<boolean>;
  onHeight: (h: number) => void; holding: boolean;
  onDelete?: () => void; onMove?: () => void; moveLabel?: string;
  swipeRef: (m: SwipeableMethods | null) => void; onSwipeOpen: () => void;
}) {
  const { id } = row;
  const style = useAnimatedStyle(() => {
    const inHand = drag.value.id === id;
    const top = placed.value.tops[id] ?? 0;
    const y = inHand ? dragTop.value : moving.value ? withTiming(top, MOVE) : top;
    return {
      transform: [{ translateY: y }],
      opacity: withTiming(hidden.value[id] ? 0 : 1, MOVE),
      zIndex: inHand ? 10 : 0,
    };
  });
  const lift = useDerivedValue(() => withTiming(drag.value.id === id ? 1 : 0, MOVE));
  const lifted = useAnimatedStyle(() => ({ transform: [{ translateX: -Extrude.card.x * lift.value }, { translateY: -Extrude.card.y * lift.value }] }));
  const under = useAnimatedStyle(() => ({ opacity: lift.value }));
  const content = (
    <GestureDetector gesture={hold}>
    <View style={[styles.rowInner, row.section && styles.sectionInner]}>
      {row.icon}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.name, row.section && styles.sectionName]}>{row.title}</Text>
        {row.subtitle ? <Text style={styles.sub}>{row.subtitle}</Text> : null}
      </View>
      <GestureDetector gesture={grip}>
        <View style={styles.grip} accessibilityRole="adjustable" accessibilityLabel={t("ui.reorderA11y", { title: row.title })}>
          <View style={styles.gripWell}><SymbolView name="line.3.horizontal" size={16} tintColor={C.secondary} /></View>
        </View>
      </GestureDetector>
    </View>
    </GestureDetector>
  );
  return (
    <Animated.View onLayout={(e: LayoutChangeEvent) => onHeight(Math.round(e.nativeEvent.layout.height))}
      style={[styles.row, sectioned && !row.section && styles.inSection, style]}
      accessibilityActions={[...(onMove && moveLabel ? [{ name: "move", label: moveLabel }] : []), ...(onDelete ? [{ name: "delete", label: t("common.delete") }] : [])]}
      onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === "delete") onDelete?.(); if (e.nativeEvent.actionName === "move") onMove?.(); }}>
      <Animated.View pointerEvents="none" style={[styles.under, under]} />
      <Animated.View style={[styles.face, row.section && styles.sectionFace, lifted]}>
      {onDelete ? (
        <ReanimatedSwipeable friction={1.6} rightThreshold={40} overshootRight={false} enabled={!holding} containerStyle={styles.swipe}
          ref={swipeRef} onSwipeableWillOpen={onSwipeOpen}
          renderRightActions={() => (
            <Tap onPress={onDelete} style={styles.delete} accessibilityRole="button" accessibilityLabel={t("ui.reorderDeleteA11y", { title: row.title })}>
              <SymbolView name="trash" size={18} tintColor="#FFFFFF" />
              <ButtonText style={styles.deleteText}>{t("common.delete")}</ButtonText>
            </Tap>
          )}>
          {content}
        </ReanimatedSwipeable>
      ) : content}
      </Animated.View>
    </Animated.View>
  );
}

const styles = themed(() => StyleSheet.create({
  hint: { ...Type.footnote, color: C.secondary, paddingHorizontal: S.sm, paddingBottom: S.md },
  row: { position: "absolute", top: 0, left: 0, right: 0 },
  face: { borderRadius: R.card, backgroundColor: C.card, borderWidth: StyleSheet.hairlineWidth, borderColor: C.line, overflow: "hidden" },
  under: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0, borderRadius: R.card, backgroundColor: C.edge },
  rowInner: { minHeight: H, flexDirection: "row", alignItems: "center", gap: S.md, paddingLeft: S.lg, paddingRight: S.sm, paddingVertical: S.sm, backgroundColor: C.card },
  swipe: { borderRadius: R.card, overflow: "hidden", backgroundColor: C.red },
  delete: { width: 88, flex: 1, backgroundColor: C.red, alignItems: "center", justifyContent: "center", gap: 2 },
  deleteText: { ...Type.footnote, fontFamily: Fonts.rounded, color: "#FFFFFF", fontWeight: "600" },
  name: { ...Type.body, color: C.label },
  sectionName: { ...Type.headline },
  sectionFace: { backgroundColor: C.fill, borderColor: "transparent" },
  sectionInner: { backgroundColor: "transparent" },
  inSection: { left: S.xl },
  sub: { ...Type.footnote, color: C.secondary },
  grip: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  gripWell: { width: 32, height: 28, borderRadius: R.sm, backgroundColor: C.fill, alignItems: "center", justifyContent: "center" },
}));
