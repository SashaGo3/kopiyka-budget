import { forwardRef, type ReactNode } from "react";
import { StyleSheet, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from "react-native";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { C, R, S, Type, themed } from "@/constants/theme";
import { splitPlacement } from "./press";

export const Field = forwardRef<TextInput, TextInputProps & { icon?: SFSymbol; wrapStyle?: StyleProp<ViewStyle>; trailing?: ReactNode }>(function Field({ icon, wrapStyle, trailing, style, ...rest }, ref) {
  const { outer, face } = splitPlacement(StyleSheet.flatten(wrapStyle));
  return (
    <View style={[styles.well, outer, face]}>
      <View pointerEvents="none" style={styles.inner} />
      {icon ? <SymbolView name={icon} size={16} tintColor={C.tertiary} /> : null}
      <TextInput ref={ref} placeholderTextColor={C.tertiary} selectionColor={C.tint} cursorColor={C.tint} {...rest} style={[styles.input, style]} />
      {trailing}
    </View>
  );
});

const styles = themed(() => StyleSheet.create({
  well: { flexDirection: "row", alignItems: "center", gap: S.sm, minHeight: 48, paddingHorizontal: S.md, borderRadius: R.md, backgroundColor: C.fill, overflow: "hidden" },
  inner: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0, borderRadius: R.md, borderTopWidth: 3, borderLeftWidth: 2, borderColor: C.fill2 },
  input: { flex: 1, ...Type.body, color: C.label, paddingVertical: S.sm },
}));
