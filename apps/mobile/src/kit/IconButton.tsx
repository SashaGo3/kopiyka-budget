import { memo } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { R } from "@/constants/theme";
import { Raised, raisedText } from "./Raised";

/**
 * A round raised button holding one symbol: a header's ⋯, search, the month arrows. 44 pt, so it is
 * its own touch target (DESIGN.md rule 6); `label` names the action, never the glyph.
 */
export const IconButton = memo(function IconButton({ icon, label, onPress, accent, size = 44, disabled, style }: {
  icon: SFSymbol; label: string; onPress: () => void; accent?: boolean; size?: number; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const tone = accent ? "accent" : "plain";
  return (
    <Raised flat onPress={onPress} disabled={disabled} tone={tone} radius={R.pill} haptic="light"
      accessibilityRole="button" accessibilityLabel={label}
      style={[styles.face, { width: size, height: size }, style]}>
      <View style={styles.center}><SymbolView name={icon} size={Math.round(size * 0.42)} tintColor={raisedText(tone)} /></View>
    </Raised>
  );
});

const styles = StyleSheet.create({
  face: { alignItems: "center", justifyContent: "center" },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
});
