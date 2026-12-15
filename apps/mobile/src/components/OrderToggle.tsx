import { StyleSheet } from "react-native";
import { SymbolView } from "expo-symbols";
import type { ItemOrder } from "@kopiyka/core";
import { ButtonText, Tap } from "@/components/ui";
import { C, Fonts, S, Type, themed } from "@/constants/theme";
import { t } from "@/i18n";

export function OrderToggle({ value, onChange }: { value: ItemOrder; onChange: (v: ItemOrder) => void }) {
  const label = value === "amount" ? t("people.bill.byAmount") : t("people.bill.receiptOrder");
  return (
    <Tap onPress={() => onChange(value === "amount" ? "receipt" : "amount")} hitSlop={10} style={styles.toggle}
      accessibilityRole="button" accessibilityLabel={label} accessibilityHint={t("people.bill.orderHint")}>
      <SymbolView name="arrow.up.arrow.down" size={13} tintColor={C.tint} />
      <ButtonText style={styles.text}>{label}</ButtonText>
    </Tap>
  );
}

const styles = themed(() => StyleSheet.create({
  toggle: { flexDirection: "row", alignItems: "center", gap: S.xs, minHeight: 44 },
  text: { ...Type.callout, fontFamily: Fonts.rounded, color: C.tint },
}));
