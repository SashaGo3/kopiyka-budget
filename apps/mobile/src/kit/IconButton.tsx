import { memo } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { C, R, themed } from "@/constants/theme";
import { Raised, raisedText } from "./Raised";

export const IconButton = memo(function IconButton({ icon, label, onPress, accent, size = 44, disabled, style, flat }: {
  icon: SFSymbol; label: string; onPress: () => void; accent?: boolean; size?: number; disabled?: boolean; style?: StyleProp<ViewStyle>; flat?: boolean;
}) {
  const tone = accent ? "accent" : "plain";
  return (
    <Raised flat={flat} size="control" onPress={onPress} disabled={disabled} tone={tone} radius={R.pill} haptic="light"
      accessibilityRole="button" accessibilityLabel={label}
      style={[styles.face, { width: size, height: size }, !flat && !accent && styles.outline, style]}>
      <View style={styles.center}><SymbolView name={icon} size={Math.round(size * 0.42)} tintColor={raisedText(tone)} /></View>
    </Raised>
  );
});

const styles = themed(() => StyleSheet.create({
  face: { alignItems: "center", justifyContent: "center" },
  outline: { borderWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
}));

export function ownHeaderItems(element: React.ReactElement | null) {
  return () => (element ? [{ type: "custom" as const, element, hidesSharedBackground: true }] : []);
}
