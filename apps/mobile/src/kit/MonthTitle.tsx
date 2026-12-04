import { Pressable, StyleSheet, Text } from "react-native";
import { SymbolView } from "expo-symbols";
import { C, Fonts, S, themed } from "@/constants/theme";
import { t } from "@/i18n";

export function MonthTitle({ label, open, onPress }: { label: string; open: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} style={({ pressed }) => [styles.title, pressed && { opacity: 0.45 }]}
      accessibilityRole="button" accessibilityLabel={label} accessibilityHint={t("period.calendar.jumpHint")} accessibilityState={{ expanded: open }}>
      <Text style={styles.text}>{label}</Text>
      <SymbolView name={open ? "chevron.up" : "chevron.down"} size={11} weight="bold" tintColor={C.tint} />
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  title: { flexDirection: "row", alignItems: "center", gap: S.xs, minHeight: 44, flexShrink: 1 },
  text: { fontSize: 17, fontFamily: Fonts.rounded, fontWeight: "800", color: C.label, flexShrink: 1 },
}));
