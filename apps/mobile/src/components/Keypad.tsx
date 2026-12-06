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

export interface KeypadProps {
  value: string;
  onChange: (expr: string, key?: string) => void;
  extra?: { label: string; a11y?: string; icon: React.ComponentProps<typeof SymbolView>["name"]; color?: string; active?: boolean; onPress: () => void };
  extra2?: { a11y: string; icon: React.ComponentProps<typeof SymbolView>["name"]; badge?: number; active?: boolean; onPress: () => void };
  allowSign?: boolean;
  onToggleSign?: () => void;
  whole?: boolean;
  onWholeChange?: (whole: boolean) => void;
  fill?: boolean;
  keyHeight?: number;
}

export const KEY_HEIGHT = 50;

const GRID: string[][] = [["7", "8", "9", "⌫"], ["4", "5", "6", "C"], ["1", "2", "3", "±"], ["0", ".", "extra"]];
const OPS = ["÷", "×", "−", "+"];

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

export const Keypad = memo(function Keypad({ value, onChange, extra, extra2, allowSign = true, onToggleSign, whole, onWholeChange, fill, keyHeight }: KeypadProps) {
  const short = keyHeight && keyHeight < KEY_HEIGHT ? { minHeight: keyHeight } : null;
  const shortText = short ? { fontSize: Math.min(27, Math.round(keyHeight! * 0.62)) } : null;
  const shortOp = short ? { minHeight: Math.round(keyHeight! * 0.72) } : null;
  const tail = value.split(/[+−×÷]/).pop() ?? "";
  const [ownWhole, setOwnWhole] = useState(false);
  const onWhole = whole ?? ownWhole;
  const setOnWhole = useCallback((w: boolean) => { if (onWholeChange) onWholeChange(w); else setOwnWhole(w); }, [onWholeChange]);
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
    if (k === ".") { if (decimals) { setOnWhole(!onWhole); return; } setOnWhole(false); }
    else if ((/^\d$/.test(k) || k === "⌫") && onWhole && decimals) {
      onChange(applyDigitWhole(value, k));
      return;
    } else setOnWhole(false);
    onChange(applyKey(value, k), k);
  }, [value, onChange, onToggleSign, onWhole, setOnWhole]);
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
                  <ButtonText fit={2} style={[styles.extraText, extra.active && { color: extra.color ?? C.onTint }]} maxFontSizeMultiplier={1.15}>{extra.label}</ButtonText>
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

export function CalcLine({ expr, style, signed }: { expr: string; style?: StyleProp<TextStyle>; signed?: boolean }) {
  const decimal = numberFormat().decimal;
  const text = signed ? formatSigned(expr) : formatExpr(expr);
  const calc = decimal === "." ? text : text.replace(/\./g, decimal);
  return <Text style={[styles.calc, style]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} accessibilityLabel={calc || undefined}>{calc || " "}</Text>;
}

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
  fillRow: { flex: 1, minHeight: 36 },
  keyText: { fontSize: 27, fontWeight: "700", fontFamily: Fonts.rounded, color: C.label, fontVariant: ["tabular-nums"] },
  fnText: { fontSize: 22 },
  clear: { fontFamily: Fonts.rounded, color: C.orange, fontWeight: "600" },
  dotText: { fontFamily: Fonts.rounded, color: C.onTint, fontWeight: "700" },
  extra: { flex: 2.08, flexDirection: "row", borderWidth: 1.5, borderStyle: "dashed", borderColor: C.tint, gap: S.xs, paddingHorizontal: S.sm },
  extraActive: { borderStyle: "solid" },
  extraText: { ...Type.callout, lineHeight: 18, color: C.tint, fontWeight: "600", flexShrink: 1 },
  small: { flex: 0, width: 50, borderWidth: 1.5, borderStyle: "dashed", borderColor: C.tint, flexDirection: "row", gap: 2 },
  smallActive: { borderStyle: "solid" },
  smallBadge: { fontFamily: Fonts.rounded, fontSize: 13, fontWeight: "700", color: C.tint },
  confirm: { marginHorizontal: S.md, minHeight: 56, paddingVertical: 8, alignItems: "center", justifyContent: "center", gap: 1 },
  confirmAmount: { alignSelf: "stretch", textAlign: "center", paddingHorizontal: S.md, color: "white", fontSize: 20, fontWeight: "800", fontFamily: Fonts.rounded, fontVariant: ["tabular-nums"] },
  confirmLabel: { fontFamily: Fonts.rounded, color: "rgba(255,255,255,0.85)", fontSize: 13, fontWeight: "600" },
}));
