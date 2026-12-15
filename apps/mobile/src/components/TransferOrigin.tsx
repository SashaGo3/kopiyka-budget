import { StyleSheet, Text, View } from "react-native";
import { SymbolView } from "expo-symbols";
import { getRow, listRows, separateTransfer, transferOrigin, undoSeparate } from "@kopiyka/core";
import { ButtonText, Tap } from "@/components/ui";
import { mutate, useQuery } from "@/store";
import { offerUndo } from "@/lib/undo";
import { acctName } from "@/lib/names";
import { C, S, Type, themed } from "@/constants/theme";
import { t } from "@/i18n";

export function TransferOrigin({ transferId, onSeparated, center }: { transferId: string; onSeparated: () => void; center?: boolean }) {
  const origin = useQuery((d) => {
    const o = transferOrigin(listRows(d, "transactions", "deleted=0 AND transfer_id=?", [transferId]));
    if (!o) return null;
    if (o.kind === "paired") return { text: t("transfer.origin.paired", { numbers: o.numbers.map((n) => `••${n}`).join(" ↔ ") }) };
    const bank = acctName(getRow(d, "accounts", o.bankAccountId)) ?? "";
    const other = acctName(getRow(d, "accounts", o.workedOutAccountId)) ?? "";
    return { text: t(o.exchange ? "transfer.origin.exchange" : "transfer.origin.inferred", { bank, other }) };
  }, [transferId]);
  if (!origin) return null;
  const separate = () => {
    const undo = mutate((d) => separateTransfer(d, transferId));
    if (!undo) return;
    onSeparated();
    offerUndo({ label: t("transfer.keptApart"), undo: () => mutate((d) => undoSeparate(d, undo)) });
  };
  return (
    <View style={[styles.wrap, center && styles.center]}>
      <Text style={[styles.text, center && styles.textCenter]}>{origin.text}</Text>
      <Tap onPress={separate} hitSlop={8} style={styles.action} accessibilityRole="button" accessibilityLabel={t("transfer.keepApart")} accessibilityHint={t("transfer.keepApartHint")}>
        <SymbolView name="arrow.left.and.right.square" size={14} tintColor={C.tint} />
        <ButtonText style={styles.actionText}>{t("transfer.keepApart")}</ButtonText>
      </Tap>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { gap: S.xs },
  center: { alignItems: "center" },
  text: { ...Type.footnote, color: C.secondary },
  textCenter: { textAlign: "center" },
  action: { flexDirection: "row", alignItems: "center", gap: S.xs, minHeight: 44 },
  actionText: { ...Type.callout, color: C.tint },
}));
