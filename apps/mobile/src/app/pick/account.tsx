import { FlatList, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { accountBalanceMinor, listRows } from "@kopiyka/core";
import { useQuery } from "@/store";
import { resolvePick } from "@/store/pick";
import { Money, Row, accountIcon, cardCell } from "@/components/ui";
import { C, S, themed, Type, textDepth } from "@/constants/theme";
import { t } from "@/i18n";
import { acctName, groupName } from "@/lib/names";

export default function PickAccount() {
  // `exclude`: an account that may not be chosen here — the other side of a transfer.
  const { key, selected, exclude } = useLocalSearchParams<{ key: string; selected?: string; exclude?: string }>();
  const accounts = useQuery((db) => listRows(db, "accounts", "deleted=0 AND archived=0", [], "sort, name").filter((a) => a.id !== exclude).map((a) => ({ ...a, balance: accountBalanceMinor(db, a.id) })), [exclude]);
  return (
    <FlatList style={{ flex: 1, backgroundColor: C.bgGrouped }} data={accounts} keyExtractor={(a) => a.id} contentContainerStyle={{ paddingTop: S.sm, paddingBottom: 60 }}
      ListHeaderComponent={<Text style={styles.title}>{t("pick.account.title")}</Text>}
      renderItem={({ item: a, index }) => (
        <View style={cardCell(index, accounts.length)}><Row title={acctName(a)} subtitle={groupName(a.group_name) || undefined} icon={accountIcon(a.type)} iconFill={a.color} style={{ backgroundColor: "transparent" }}
          onPress={() => { resolvePick(key, a.id); router.back(); }}
          right={<View style={{ flexDirection: "row", alignItems: "center", gap: S.sm }}><Money minor={a.balance} currency={a.currency} style={{ color: C.secondary, fontSize: 15 }} />{selected === a.id ? <SymbolView name="checkmark" size={16} tintColor={C.tint} /> : null}</View>} /></View>
      )} />
  );
}
const styles = themed(() => StyleSheet.create({ title: { ...Type.title3, color: C.label, textAlign: "center", paddingVertical: S.md, ...textDepth() } }));
