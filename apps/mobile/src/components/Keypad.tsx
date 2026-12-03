import { memo, useCallback, useState, type ReactNode } from "react";
import { StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { Alert } from "@/kit/Dialog";
import * as Haptics from "expo-haptics";
import { SymbolView } from "expo-symbols";
import Reanimated, { ZoomIn } from "react-native-reanimated";
import { applyDigitWhole, applyKey, applyKeySigned, evalExpr, evalPartial, evalSigned, exprSign, formatExpr, formatSigned, hasOperator, negateExpr, numberFormat } from "@kopiyka/core";
import { C, Fonts, R, S, Type, themed } from "@/constants/theme";
import { Raised } from "@/kit/Raised";
import { getLanguage, t } from "@/i18n";
import { ButtonText } from "@/components/ui";
export { applyDigitWhole, applyKey, applyKeySigned, evalExpr, evalPartial, evalSigned, exprSign, formatExpr, formatSigned, hasOperator, negateExpr };

/**
 * Numeric keypad in the Control-app layout: an operator strip, then
 *   7 8 9 ⌫ / 4 5 6 C / 1 2 3 ± / 0 . [extra]
 * The native keyboard is never used for amounts.
 *
 * There is no "=" key. The amount field above always shows what the sum currently comes to, and the
 * sum itself is written out under it (`CalcLine`), so 90 − 30 reads as 60 with "90 − 30" beneath —
 * one less key to press, and nothing hidden behind pressing it.
 */
export interface KeypadProps {
  value: string;
  /** New expression, plus the key that produced it (omitted for Clear/long-press-clear) —
   *  callers that keep a signed expression (the Log sheet) use the key with `applyKeySigned`. */
  onChange: (expr: string, key?: string) => void;
  /** Optional bottom-right key (e.g. Category). */
  extra?: { label: string; a11y?: string; icon: React.ComponentProps<typeof SymbolView>["name"]; color?: string; active?: boolean; onPress: () => void };
  /** Small square key to the right of `extra` (e.g. Tags), shares its slot. */
  extra2?: { a11y: string; icon: React.ComponentProps<typeof SymbolView>["name"]; badge?: number; active?: boolean; onPress: () => void };
  /** The ± key works (off for transfers, budgets, trips and split parts). Off, it is still drawn,
   *  greyed out: an empty slot let the 1 2 3 row stretch across the whole width and out of line with
   *  the rows above it, and a key that is plainly off says the sign is not this screen's question. */
  allowSign?: boolean;
  onToggleSign?: () => void;
  /** After every key that changed the number: whether the next digit goes into the whole units
   *  (the point pressed a second time) rather than at the end — where the field's `Caret` belongs. */
  onEdit?: (whole: boolean) => void;
  /** Take whatever height the parent leaves, keys shrinking to `fillKey`'s minimum, instead of a
   *  fixed one: for a screen that has to show the whole keypad without scrolling (onboarding). */
  fill?: boolean;
  /** Height of a key row (default `KEY_HEIGHT`); the operator row keeps its proportion. Lower on a
   *  screen too short for the whole sheet, such as the folded iPhone Duo's outer one. */
  keyHeight?: number;
}

export const KEY_HEIGHT = 50;

const GRID: string[][] = [["7", "8", "9", "⌫"], ["4", "5", "6", "C"], ["1", "2", "3", "±"], ["0", ".", "extra"]];
const OPS = ["÷", "×", "−", "+"];

/**
 * A key that answers the tap. Two separate signals, because they say different things:
 *
 * - every key dips under the finger and springs back, so a tap that produced no change to the
 *   number (a second decimal point, a digit past two decimals) is still visibly a tap and not a
 *   dead button;
 * - a key that carries a state — the decimal point, Category, Tags — fades its lit background in
 *   and out instead of snapping, so "this is on now" is something you see happen rather than
 *   something you have to notice changed.
 *
 * Both run on the native driver (transform and opacity only), so they keep time with the finger
 * while the amount above is being recalculated.
 */
function AnimatedKey({ on, onPress, onLongPress, style, a11y, a11yState, fill, children }: {
  on?: boolean; onPress: () => void; onLongPress?: () => void; fill?: boolean;
  style: StyleProp<ViewStyle>;
  a11y: string; a11yState?: { selected?: boolean; disabled?: boolean }; children: ReactNode;
}) {
  return (
    <Raised flat onPress={onPress} onLongPress={onLongPress} tone={on ? "accent" : "plain"} radius={R.md}
      style={[style, fill && { flex: 1 }]} accessibilityRole="button" accessibilityLabel={a11y} accessibilityState={a11yState}>
      {children}
    </Raised>
  );
}

export const Keypad = memo(function Keypad({ value, onChange, extra, extra2, allowSign = true, onToggleSign, onEdit, fill, keyHeight }: KeypadProps) {
  const short = keyHeight && keyHeight < KEY_HEIGHT ? { minHeight: keyHeight } : null;
  // The digits shrink with a short key, so a 32 pt key still has room around its number.
  const shortText = short ? { fontSize: Math.min(27, Math.round(keyHeight! * 0.62)) } : null;
  const shortOp = short ? { minHeight: Math.round(keyHeight! * 0.72) } : null;
  // The decimal point applies to the number being typed — the part after the last operator — so
  // that tail is what says whether it has been pressed.
  const tail = value.split(/[+−×÷]/).pop() ?? "";
  /**
   * Which half of the number the next digit belongs to. Lit means cents; pressing the point again
   * puts the finger back on the whole units ("12.34" and then 5 is 125.34) and the light goes out,
   * so the key still answers every press without ever deleting the cents — which are usually the
   * part that was right. A third press lights it again.
   *
   * State, because it is the one thing the expression cannot say: "12.34" looks identical whether
   * the next digit is a zloty or a grosz. It is kept honest by `tail` rather than by an effect —
   * a number with no point has no two halves to choose between, so the flag simply stops counting.
   */
  const [onWhole, setOnWhole] = useState(false);
  const wholeFocus = onWhole && tail.includes(".");
  const dotOn = tail.includes(".") && !wholeFocus;
  const press = useCallback((k: string) => {
    void Haptics.selectionAsync();
    if (k === "±") { onToggleSign?.(); return; }
    if (k === "C") {
      if (!value) return;
      Alert.alert(t("keypad.clearTitle"), undefined, [{ text: t("common.cancel"), style: "cancel" }, { text: t("keypad.clear"), style: "destructive", onPress: () => { setOnWhole(false); onChange(""); } }]);
      return;
    }
    const decimals = (value.split(/[+−×÷]/).pop() ?? "").includes(".");
    if (k === ".") { if (decimals) { setOnWhole(!onWhole); onEdit?.(!onWhole); return; } setOnWhole(false); }
    else if (/^\d$/.test(k) && onWhole && decimals) {
      // The caller is handed the finished expression and no key: `applyKeySigned` would append this
      // digit at the end again, and there is nothing to sign — an expression with a decimal point
      // in it already carries whatever sign it was given.
      onChange(applyDigitWhole(value, k));
      onEdit?.(true);
      return;
    } else setOnWhole(false);
    onChange(applyKey(value, k), k);
    onEdit?.(false);
  }, [value, onChange, onToggleSign, onWhole, onEdit]);
  // The key types "." whatever the language — the expression is the app's own — and only shows the
  // decimal separator the amounts above it are written with.
  const decimalChar = getLanguage() === "en" ? "." : ",";
  return (
    <View style={[styles.wrap, fill && { flex: 1 }]}>
      <View style={styles.ops}>
        {OPS.map((o) => <Raised flat key={o} onPress={() => press(o)} accessibilityRole="button" accessibilityLabel={o === "÷" ? t("keypad.divide") : o === "×" ? t("keypad.multiply") : o === "−" ? t("keypad.subtract") : t("keypad.add")} radius={R.md} style={[styles.op, shortOp]}><Text style={styles.opText} maxFontSizeMultiplier={1.3}>{o}</Text></Raised>)}
      </View>
      {GRID.map((row, i) => (
        <View key={i} style={[styles.row, fill && styles.fillRow]}>
          {row.map((k) => {
            if (k === "extra") {
              if (!extra) return <View key="extra" style={[styles.key, short, fill && styles.fillKey, { flex: 2.08, backgroundColor: "transparent" }]} />;
              const main = (
                <Raised flat key="extra" onPress={extra.onPress} accessibilityRole="button" accessibilityLabel={extra.a11y ?? extra.label} radius={R.md}
                  tone={extra.active && !extra.color ? "accent" : "plain"}
                  style={[styles.key, short, styles.extra, extra2 && { flex: 1 }, extra.active && (extra.color ? [styles.extraActive, { borderColor: extra.color }] : styles.extraActive)]}>
                  <SymbolView name={extra.icon} size={17} tintColor={extra.active ? extra.color ?? C.onTint : C.tint} />
                  <ButtonText fit={3} style={[styles.extraText, extra.active && { color: extra.color ?? C.onTint }]} maxFontSizeMultiplier={1.3}>{extra.label}</ButtonText>
                </Raised>
              );
              if (!extra2) return main;
              return (
                <View key="extra" style={[styles.key, short, { flex: 2.08, backgroundColor: "transparent", flexDirection: "row", gap: S.sm }]}>
                  {main}
                  <Raised flat onPress={extra2.onPress} accessibilityRole="button" accessibilityLabel={extra2.a11y} radius={R.md} tone={extra2.active ? "accent" : "plain"}
                    style={[styles.key, short, styles.small, extra2.active && styles.smallActive]}>
                    <SymbolView name={extra2.icon} size={20} tintColor={extra2.active ? C.onTint : C.tint} />
                    {extra2.badge ? <Text style={[styles.smallBadge, extra2.active && { color: C.onTint }]}>{extra2.badge}</Text> : null}
                  </Raised>
                </View>
              );
            }
            const wide = k === "0";
            const fn = k === "⌫" || k === "C" || k === "±";
            if (k === "±" && !allowSign) return (
              <View key={k} style={[styles.keySlot, styles.key, short, fill && styles.fillKey, { opacity: 0.35 }]} accessible accessibilityRole="button" accessibilityLabel={t("keypad.changeSign")} accessibilityState={{ disabled: true }}>
                <SymbolView name="plus.forwardslash.minus" size={20} tintColor={C.label} />
              </View>
            );
            const dot = k === ".";
            return (
              <View key={k} style={wide ? styles.wide : styles.keySlot}>
                <AnimatedKey fill={fill} on={dot && dotOn} onPress={() => press(k)} onLongPress={k === "⌫" ? () => { setOnWhole(false); onChange(""); } : undefined}
                  style={[styles.key, short, fill && styles.fillKey]}
                  a11y={k === "⌫" ? t("keypad.delete") : k === "C" ? t("keypad.clear") : k === "±" ? t("keypad.changeSign") : dot ? (dotOn ? t("keypad.decimalTyping") : tail.includes(".") ? t("keypad.decimalWhole") : t("keypad.decimal")) : k}
                  a11yState={dot ? { selected: dotOn } : undefined}>
                  {k === "⌫" ? <SymbolView name="delete.left" size={22} tintColor={C.label} />
                    : k === "±" ? <SymbolView name="plus.forwardslash.minus" size={20} tintColor={C.label} />
                    : <Text style={[styles.keyText, shortText, k === "C" && styles.clear, fn && styles.fnText, dot && dotOn && styles.dotText]} maxFontSizeMultiplier={1.3}>{dot ? decimalChar : k}</Text>}
                </AnimatedKey>
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
});

/**
 * The sum being typed, written out under the amount field: "90 − 30" while the field itself already
 * reads 60. Blank (but still occupying its line, so nothing jumps) when the amount is a plain number.
 * One line, shrinking to fit, because a long sum must stay readable next to a large amount.
 */
export function CalcLine({ expr, style, signed }: { expr: string; style?: StyleProp<TextStyle>; signed?: boolean }) {
  // Display only: the expression keeps its ".", the line shows the language's separator. `signed`:
  // the Log sheet, where the sign covers the whole sum and is drawn outside brackets, −(20 + 10).
  const decimal = numberFormat().decimal;
  const text = signed ? formatSigned(expr) : formatExpr(expr);
  const calc = decimal === "." ? text : text.replace(/\./g, decimal);
  return <Text style={[styles.calc, style]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} accessibilityLabel={calc || undefined}>{calc || " "}</Text>;
}


/** Full-width tap-to-add button: the value and the action, nothing that looks like a slider. */
/**
 * `saved` turns the bar into a tick in place of the amount, for the moment between the save and
 * the sheet closing: the button that was pressed is what answers. It stays drawn (not faded) while
 * it is inert, so the tick reads as done rather than unavailable.
 */
export function ConfirmBar({ amount, label, onPress, disabled, color, saved }: { amount: string; label: string; onPress: () => void; disabled?: boolean; color?: string; saved?: boolean }) {
  if (saved) return (
    <Raised disabled={false} accessibilityRole="button" accessibilityLabel={t("keypad.saved")} accessibilityState={{ disabled: true }}
      size="hero" tone="accent" face={color} under={color ? C.edge : undefined} radius={R.lg} style={styles.confirm}>
      <Reanimated.View entering={ZoomIn.duration(180)}><SymbolView name="checkmark" size={30} weight="bold" tintColor={C.onTint} /></Reanimated.View>
    </Raised>
  );
  return (
    <Raised onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); onPress(); }} disabled={disabled} accessibilityRole="button" accessibilityLabel={`${label}, ${amount}`}
      size="hero" tone="accent" face={color} under={color ? C.edge : undefined} radius={R.lg} style={styles.confirm}>
      <ButtonText fit={1} style={[styles.confirmAmount, !color && { color: C.onTint }]} maxFontSizeMultiplier={1.4}>{amount}</ButtonText>
      <ButtonText style={[styles.confirmLabel, !color && { color: C.onTint, opacity: 0.8 }]} maxFontSizeMultiplier={1.4}>{label}</ButtonText>
    </Raised>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { gap: S.sm, paddingHorizontal: S.md },
  ops: { flexDirection: "row", gap: S.sm },
  op: { flex: 1, minHeight: 36, alignItems: "center", justifyContent: "center" },
  opText: { fontFamily: Fonts.rounded, fontSize: 20, color: C.tint, fontWeight: "600" },
  calc: { fontSize: 15, color: C.secondary, fontVariant: ["tabular-nums"], minHeight: 20, textAlign: "center" },
  row: { flexDirection: "row", gap: S.sm },
  keySlot: { flex: 1 },
  key: { minHeight: 50, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  wide: { flex: 1 },
  fillKey: { flex: 1, minHeight: 36 },
  // A row never shrinks below its keys, or on a short screen they are drawn over each other.
  fillRow: { flex: 1, minHeight: 36 },
  keyText: { fontSize: 27, fontWeight: "700", fontFamily: Fonts.rounded, color: C.label, fontVariant: ["tabular-nums"] },
  fnText: { fontSize: 22 },
  clear: { fontFamily: Fonts.rounded, color: C.orange, fontWeight: "600" },
  dotText: { fontFamily: Fonts.rounded, color: C.onTint, fontWeight: "700" },
  // A category's name has about 90 pt beside the tags key: three lines, a smaller icon and a tighter
  // gap let "Ресторани та кафе" read whole instead of shrinking until it clips.
  extra: { flex: 2.08, flexDirection: "row", borderWidth: 1.5, borderStyle: "dashed", borderColor: C.tint, gap: S.xs, paddingHorizontal: S.sm },
  // On: a solid outline (the category's colour) or the accent face (Raised's tone).
  extraActive: { borderStyle: "solid" },
  extraText: { ...Type.callout, color: C.tint, fontWeight: "600", flexShrink: 1 },
  small: { flex: 0, width: 50, borderWidth: 1.5, borderStyle: "dashed", borderColor: C.tint, flexDirection: "row", gap: 2 },
  smallActive: { borderStyle: "solid" },
  smallBadge: { fontFamily: Fonts.rounded, fontSize: 13, fontWeight: "700", color: C.tint },
  confirm: { marginHorizontal: S.md, minHeight: 56, paddingVertical: 8, alignItems: "center", justifyContent: "center", gap: 1 },
  confirmAmount: { alignSelf: "stretch", textAlign: "center", paddingHorizontal: S.md, color: "white", fontSize: 20, fontWeight: "800", fontFamily: Fonts.rounded, fontVariant: ["tabular-nums"] },
  confirmLabel: { fontFamily: Fonts.rounded, color: "rgba(255,255,255,0.85)", fontSize: 13, fontWeight: "600" },
}));
