import type { ReactNode } from "react";
import { StyleSheet, View, type ColorValue, type StyleProp, type ViewStyle } from "react-native";
import { C, R } from "@/constants/theme";
import { EXTRUDE, splitPlacement, type ExtrudeSize } from "./press";

/**
 * A card: content on a face that casts the same solid extrusion as a control, but never moves —
 * that is how a card reads as something to read and a control as something to press. Placement
 * keys in `style` (margins, flex, size) go on the wrapper so the face stays on its extrusion.
 */
export function Surface({ children, style, size = "card", radius = R.card, face, under, flat }: {
  children?: ReactNode; style?: StyleProp<ViewStyle>; size?: ExtrudeSize; radius?: number;
  face?: ColorValue; under?: ColorValue;
  /** No extrusion: a surface inside another one (a card in a sheet's card). */
  flat?: boolean;
}) {
  const { outer, face: faceStyle } = splitPlacement(StyleSheet.flatten(style));
  const off = EXTRUDE[size];
  return (
    <View style={outer}>
      {flat ? null : <View pointerEvents="none" style={[styles.under, { left: off.x, top: off.y, right: -off.x, bottom: -off.y, borderRadius: radius, backgroundColor: under ?? C.edge }]} />}
      <View style={[{ borderRadius: radius, backgroundColor: face ?? C.card }, faceStyle]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({ under: { position: "absolute" } });
