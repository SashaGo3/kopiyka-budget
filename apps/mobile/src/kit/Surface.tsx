import type { ReactNode } from "react";
import { StyleSheet, View, type ColorValue, type StyleProp, type ViewStyle } from "react-native";
import { C, R } from "@/constants/theme";
import { EXTRUDE, splitPlacement, type ExtrudeSize } from "./press";

export function Surface({ children, style, size = "card", radius = R.card, face, under, raised }: {
  children?: ReactNode; style?: StyleProp<ViewStyle>; size?: ExtrudeSize; radius?: number;
  face?: ColorValue; under?: ColorValue;
  raised?: boolean;
}) {
  if (!raised) return <View style={[{ borderRadius: radius, backgroundColor: face ?? C.card }, style]}>{children}</View>;
  const { outer, face: faceStyle } = splitPlacement(StyleSheet.flatten(style));
  const off = EXTRUDE[size];
  return (
    <View style={outer}>
      <View pointerEvents="none" style={[styles.under, { left: off.x, top: off.y, right: -off.x, bottom: -off.y, borderRadius: radius, backgroundColor: under ?? C.edge }]} />
      <View style={[{ borderRadius: radius, backgroundColor: face ?? C.card }, faceStyle]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({ under: { position: "absolute" } });
