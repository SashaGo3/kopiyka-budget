import { StyleSheet } from "react-native";
import { SymbolView } from "expo-symbols";
import { C, R, themed, Fonts } from "@/constants/theme";
import { Raised } from "@/kit/Raised";
import { ButtonText } from "@/components/ui";
import { t } from "@/i18n";

/** Header pill showing which accounts Budgets (and Transactions) are looking at; tap to change. */
export function ScopePill({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    // Active (a specific account chosen) is an accent pill, so it reads as a committed filter rather than chrome.
    <Raised size="control" onPress={onPress} hitSlop={6} tone={active ? "accent" : "plain"} radius={R.pill} haptic="light" style={[styles.pill, !active && styles.outline]}
      accessibilityRole="button" accessibilityLabel={t("period.scope.label", { scope: label })} accessibilityHint={t("period.scope.hint")}>
      <SymbolView name="creditcard" size={14} tintColor={active ? C.onTint : C.tint} weight="semibold" />
      <ButtonText fit={1} style={[styles.text, active && { color: C.onTint }]} maxFontSizeMultiplier={1.3}>{label}</ButtonText>
      <SymbolView name="chevron.down" size={10} tintColor={active ? C.onTint : C.tertiary} />
    </Raised>
  );
}

const styles = themed(() => StyleSheet.create({
  pill: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: R.pill, paddingHorizontal: 12, minHeight: 34, paddingVertical: 3, maxWidth: 180 },
  // Raised and outlined like the strip's chips beside it (2026-12-03).
  outline: { borderWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  text: { fontFamily: Fonts.rounded, fontSize: 15, fontWeight: "600", color: C.tint, flexShrink: 1 },
}));
