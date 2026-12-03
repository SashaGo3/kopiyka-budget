import { memo } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { C, R, themed } from "@/constants/theme";
import { Raised, raisedText } from "./Raised";

/**
 * A round button holding one symbol: the month arrows, a calendar's arrows. 44 pt, so it is its own
 * touch target (DESIGN.md rule 6); `label` names the action, never the glyph.
 *
 * Raised on the control extrusion and outlined like the Transactions strip's chips (2026-12-03), so
 * every small control on a page presses the same way. `flat` is for a native header, which clips
 * anything hanging below its items.
 */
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

/**
 * Header items drawn by the kit, on no glass: iOS 26 puts a bar button's own view on a shared glass
 * capsule unless told not to, which wrapped our round button in a bubble of the system's. Pass to
 * `unstable_headerRightItems`; `null` draws nothing.
 */
export function ownHeaderItems(element: React.ReactElement | null) {
  return () => (element ? [{ type: "custom" as const, element, hidesSharedBackground: true }] : []);
}
