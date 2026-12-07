import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { StyleSheet, Text, type TextProps, type TextStyle } from "react-native";
import { SHRINK_STEPS, breaksMidWord } from "@/lib/wordBreak";

const ShrinkCtx = createContext<{ step: number; report: (step: number) => void } | null>(null);

export function ShrinkGroup({ children }: { children: ReactNode }) {
  const [step, setStep] = useState(0);
  const report = useCallback((s: number) => setStep((x) => Math.max(x, s)), []);
  const value = useMemo(() => ({ step, report }), [step, report]);
  return <ShrinkCtx.Provider value={value}>{children}</ShrinkCtx.Provider>;
}

export function ButtonText({ fit, style, onTextLayout, ...rest }: Omit<TextProps, "numberOfLines" | "ellipsizeMode" | "adjustsFontSizeToFit" | "minimumFontScale"> & { fit?: 1 | 2 | 3 }) {
  const group = useContext(ShrinkCtx);
  const words = typeof rest.children === "string" ? rest.children : undefined;
  const [shrink, setShrink] = useState({ words, step: 0 });
  const own = shrink.words === words ? shrink.step : 0;
  const step = Math.max(own, group?.step ?? 0);
  const base: TextStyle | null = step ? StyleSheet.flatten([fit ? styles.fit : styles.wrap, style]) : null;
  const shrunk = base ? { fontSize: (base.fontSize ?? 17) * SHRINK_STEPS[step]!, ...(base.lineHeight ? { lineHeight: base.lineHeight * SHRINK_STEPS[step]! } : null) } : null;
  const layout: TextProps["onTextLayout"] = (e) => {
    if (step < SHRINK_STEPS.length - 1 && breaksMidWord(e.nativeEvent.lines.map((l) => l.text))) {
      setShrink({ words, step: step + 1 });
      group?.report(step + 1);
    }
    onTextLayout?.(e);
  };
  return fit && !group
    ? <Text {...rest} onTextLayout={layout} style={[styles.fit, style, shrunk]} numberOfLines={fit} adjustsFontSizeToFit minimumFontScale={0.5} ellipsizeMode="clip" />
    : <Text {...rest} onTextLayout={layout} style={[styles.wrap, style, shrunk]} />;
}

const styles = StyleSheet.create({
  wrap: { flexShrink: 1, textAlign: "center" },
  fit: { flexShrink: 1 },
});
