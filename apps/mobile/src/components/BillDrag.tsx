import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { ActionSheetIOS } from "@/kit/Dialog";
import * as Haptics from "expo-haptics";
import Animated, { useAnimatedStyle, useSharedValue, type SharedValue } from "react-native-reanimated";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import { formatMinor, type BillItem, type Holder } from "@kopiyka/core";
import { C, Elevation, R, S, Type, themed } from "@/constants/theme";
import { t } from "@/i18n";

/**
 * Sorting a receipt's lines between the people at the table, by dragging them.
 *
 * Every place a line can go — everyone's, yours, each friend's — is a drop zone (`useDropZone`), and
 * every line is a chip (`BillChip`). Holding a chip lifts it; it follows the finger over the screen
 * and lands on the zone it is let go over. A tap does the same through a menu, which is also what
 * VoiceOver offers (DESIGN.md rule 6: a drag always has a button that does the same thing).
 *
 * Zones are measured in the window when a drag starts, since the list may have scrolled since.
 */

interface Zone { holder: Holder; label: string; view: View | null }
interface Ctx {
  register: (holder: Holder, label: string) => (v: View | null) => void;
  lift: (item: BillItem, x: number, y: number, relX: number, relY: number, chip: View | null) => void;
  hover: (x: number, y: number) => void;
  drop: (x: number, y: number) => void;
  cancel: () => void;
  choose: (item: BillItem) => void;
  over: Holder | null;
  lifted: string | null;
  currency: string;
  x: SharedValue<number>;
  y: SharedValue<number>;
}
const DragCtx = createContext<Ctx | null>(null);

export function BillDrag({ currency, onMove, children }: { currency: string; onMove: (key: string, to: Holder) => void; children: ReactNode }) {
  const zones = useRef(new Map<Holder, Zone>());
  const rects = useRef(new Map<Holder, { x: number; y: number; w: number; h: number }>());
  const root = useRef<View>(null);
  // Where this screen sits in the window: a sheet starts below the status bar. The finger's absolute
  // position is in window terms, which is what the zones are measured in; only the floating copy,
  // drawn inside this view, is shifted back by it.
  const ox = useSharedValue(0), oy = useSharedValue(0);
  // The finger's position and the views' measured frames do not share an origin inside an iOS sheet
  // (the sheet is its own container), so the difference is measured on every lift: the chip under
  // the finger is where both agree. Zones are hit, and the copy drawn, in the measured frames.
  const delta = useRef({ x: 0, y: 0 });
  const [lifted, setLifted] = useState<BillItem | null>(null);
  const [over, setOver] = useState<Holder | null>(null);
  const x = useSharedValue(0), y = useSharedValue(0);

  const register = useCallback((holder: Holder, label: string) => (v: View | null) => {
    if (v) zones.current.set(holder, { holder, label, view: v }); else zones.current.delete(holder);
  }, []);
  const hit = (px: number, py: number): Holder | null => {
    const mx = px - delta.current.x, my = py - delta.current.y;
    for (const [holder, r] of rects.current) if (mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h) return holder;
    return null;
  };
  const lift = useCallback((item: BillItem, px: number, py: number, relX: number, relY: number, chip: View | null) => {
    chip?.measureInWindow((cx, cy) => {
      delta.current = { x: px - relX - cx, y: py - relY - cy };
      // The floating copy follows the finger in this view's own frame.
      root.current?.measureInWindow((wx, wy) => { ox.set(wx + delta.current.x); oy.set(wy + delta.current.y); });
    });
    rects.current.clear();
    for (const z of zones.current.values()) z.view?.measureInWindow((zx, zy, w, h) => rects.current.set(z.holder, { x: zx, y: zy, w, h }));
    x.set(px); y.set(py);
    setLifted(item);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  }, [x, y, ox, oy]);
  const hover = useCallback((px: number, py: number) => {
    const h = hit(px, py);
    setOver((cur) => { if (h !== cur && h) void Haptics.selectionAsync(); return h; });
  }, []);
  const drop = useCallback((px: number, py: number) => {
    const h = hit(px, py);
    setLifted((item) => { if (item && h && h !== item.holder) onMove(item.key, h); return null; });
    setOver(null);
  }, [onMove]);
  const cancel = useCallback(() => { setLifted(null); setOver(null); }, []);
  const choose = useCallback((item: BillItem) => {
    const options = [...zones.current.values()].filter((z) => z.holder !== item.holder);
    ActionSheetIOS.showActionSheetWithOptions(
      { title: item.name, options: [...options.map((z) => z.label), t("common.cancel")], cancelButtonIndex: options.length },
      (i) => { if (i < options.length) onMove(item.key, options[i]!.holder); });
  }, [onMove]);
  const follow = useAnimatedStyle(() => ({ transform: [{ translateX: x.value - ox.value - 60 }, { translateY: y.value - oy.value - 40 }] }));
  const value = useMemo(() => ({ register, lift, hover, drop, cancel, choose, over, lifted: lifted?.key ?? null, currency, x, y }), [register, lift, hover, drop, cancel, choose, over, lifted, currency, x, y]);
  return (
    <DragCtx.Provider value={value}>
      <View ref={root} style={{ flex: 1 }} collapsable={false}>
        {children}
        {lifted ? (
          <Animated.View pointerEvents="none" style={[styles.float, follow]}>
            <ChipFace item={lifted} currency={currency} raised />
          </Animated.View>
        ) : null}
      </View>
    </DragCtx.Provider>
  );
}

/** A place lines can be dropped: `attach` is the ref of the view that marks it out, which lights up while a line is held over it. */
export function useDropZone(holder: Holder, label: string): { attach: (v: View | null) => void; active: boolean } {
  const ctx = useContext(DragCtx);
  const attach = useMemo(() => ctx?.register(holder, label) ?? (() => {}), [ctx?.register, holder, label]); // eslint-disable-line react-hooks/exhaustive-deps
  return { attach, active: !!ctx && ctx.over === holder && !!ctx.lifted };
}

/** One receipt line: hold and drag it to someone, or tap it for the list of where it can go. */
export function BillChip({ item }: { item: BillItem }) {
  const ctx = useContext(DragCtx)!;
  const { lift, hover, drop, cancel, choose, x, y } = ctx;
  // The chip's view, kept in state (a callback ref) so the gesture never closes over a ref object.
  const [self, setSelf] = useState<View | null>(null);
  const liftHere = useCallback((it: BillItem, ax: number, ay: number, rx: number, ry: number) => lift(it, ax, ay, rx, ry, self), [lift, self]);
  // The floating copy is drawn by BillDrag, so it can travel over every zone on the screen; the
  // finger moves it on the UI thread, and which zone it is over is asked on the JS one.
  const pan = Gesture.Pan().activateAfterLongPress(220)
    .onStart((e) => { x.set(e.absoluteX); y.set(e.absoluteY); scheduleOnRN(liftHere, item, e.absoluteX, e.absoluteY, e.x, e.y); })
    .onUpdate((e) => { x.set(e.absoluteX); y.set(e.absoluteY); scheduleOnRN(hover, e.absoluteX, e.absoluteY); })
    .onEnd((e) => { scheduleOnRN(drop, e.absoluteX, e.absoluteY); })
    .onFinalize((_e, ok) => { if (!ok) scheduleOnRN(cancel); });
  const tap = Gesture.Tap().onEnd(() => { scheduleOnRN(choose, item); });
  return (
    <GestureDetector gesture={Gesture.Exclusive(pan, tap)}>
      <View ref={setSelf} collapsable={false} accessible accessibilityRole="button" accessibilityLabel={t("people.bill.itemA11y", { name: item.name, amount: `${formatMinor(item.amount_minor, ctx.currency)} ${ctx.currency}` })}
        accessibilityHint={t("people.bill.itemHint")} accessibilityActions={[{ name: "activate" }]} onAccessibilityAction={() => ctx.choose(item)}
        style={{ opacity: ctx.lifted === item.key ? 0.3 : 1 }}>
        <ChipFace item={item} currency={ctx.currency} />
      </View>
    </GestureDetector>
  );
}

function ChipFace({ item, currency, raised }: { item: BillItem; currency: string; raised?: boolean }) {
  return (
    <View style={[styles.chip, raised && styles.raised]}>
      <Text style={styles.name}>{item.name}</Text>
      <Text style={styles.amount}>{formatMinor(item.amount_minor, currency)}</Text>
    </View>
  );
}

/** The chips of one zone, wrapping. */
export function BillChips({ items }: { items: BillItem[] }) {
  if (!items.length) return null;
  return <View style={styles.wrap}>{items.map((it) => <BillChip key={it.key} item={it} />)}</View>;
}

const styles = themed(() => StyleSheet.create({
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: S.xs + 2 },
  chip: { flexDirection: "row", alignItems: "baseline", gap: S.xs + 2, minHeight: 36, paddingHorizontal: S.md, paddingVertical: S.xs + 2, borderRadius: R.pill, backgroundColor: C.fill, maxWidth: 280 },
  raised: { backgroundColor: C.card, borderWidth: StyleSheet.hairlineWidth, borderColor: C.separator, ...Elevation },
  name: { ...Type.callout, color: C.label, flexShrink: 1 },
  amount: { ...Type.footnote, color: C.secondary, fontVariant: ["tabular-nums"] },
  float: { position: "absolute", left: 0, top: 0, zIndex: 100 },
}));
