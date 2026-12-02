import { useState } from "react";
import { StyleSheet, Text, type TextProps, type TextStyle } from "react-native";
import { SHRINK_STEPS, breaksMidWord } from "@/lib/wordBreak";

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
  const base: TextStyle | null = step ? StyleSheet.flatten([fit ? styles.fit : styles.wrap, style]) : null;
  const shrunk = base ? { fontSize: (base.fontSize ?? 17) * SHRINK_STEPS[step]!, ...(base.lineHeight ? { lineHeight: base.lineHeight * SHRINK_STEPS[step]! } : null) } : null;
  const layout: TextProps["onTextLayout"] = (e) => {
    if (step < SHRINK_STEPS.length - 1 && breaksMidWord(e.nativeEvent.lines.map((l) => l.text))) setShrink({ words, step: step + 1 });
    onTextLayout?.(e);
  };
  return fit
    ? <Text {...rest} onTextLayout={layout} style={[styles.fit, style, shrunk]} numberOfLines={fit} adjustsFontSizeToFit minimumFontScale={0.5} ellipsizeMode="clip" />
    : <Text {...rest} onTextLayout={layout} style={[styles.wrap, style, shrunk]} />;
}

const styles = StyleSheet.create({
  // A label that wraps stays inside its button rather than pushing past it.
  wrap: { flexShrink: 1, textAlign: "center" },
  fit: { flexShrink: 1 },
});
