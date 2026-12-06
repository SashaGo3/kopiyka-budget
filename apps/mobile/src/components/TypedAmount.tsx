import { StyleSheet, Text } from "react-native";
import { numberFormat } from "@kopiyka/core";
import { Caret } from "@/kit/Caret";
import { C, themed } from "@/constants/theme";
import { typedAmountParts } from "@/lib/typedAmount";

export function TypedAmount({ shown, expr, size, caret = true, wholeOnly }: { shown: string; expr: string; size: number; caret?: boolean; wholeOnly?: boolean }) {
  const p = typedAmountParts(shown, expr, numberFormat().decimal, wholeOnly);
  const mark = caret ? <Caret height={Math.round(size * 0.8)} /> : null;
  if (!p.sep) return <>{p.whole}{mark}</>;
  return (
    <>
      {p.whole}{p.caretInFraction ? null : mark}
      <Text style={p.decimals ? null : styles.placeholder}>{p.sep}<Text style={p.decimals ? styles.cents : null}>{p.fraction}</Text></Text>
      {p.caretInFraction ? mark : null}
    </>
  );
}

const styles = themed(() => StyleSheet.create({
  placeholder: { color: C.tertiary },
  cents: { textDecorationLine: "underline", textDecorationColor: C.tint },
}));
