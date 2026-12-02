import { ScrollView, StyleSheet, Text, View } from "react-native";
import { ActionSheetIOS } from "@/kit/Dialog";
import { router, useLocalSearchParams } from "expo-router";
import { formatMinor, getRow, listRows, purchaseLinks, remove, save, type PurchaseLink } from "@kopiyka/core";
import { mutate, useQuery } from "@/store";
import { Card, Empty, ModalHeader, Money, Row, SectionHeader } from "@/components/ui";
import { PersonAvatar } from "@/components/PersonAvatar";
import { offerUndo } from "@/lib/undo";
import { C, S, themed, Fonts } from "@/constants/theme";
import { humanDayTime } from "@/lib/dates";
import { t } from "@/i18n";

/**
 * One purchase and the money between you and friends about it (core/people.ts `purchaseLinks`):
 * each friend's share with how much of it is paid back, each repayment, and the friend who paid your
 * part. Repayments are not in the transaction list (DATA.md rule 23), so this is where they are seen,
 * opened or deleted — the transaction list's friend rows and the purchase's own sheet both lead here.
 */
export default function PurchaseShares() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const data = useQuery((db) => {
    const purchase = getRow(db, "transactions", id);
    const people = new Map(listRows(db, "people", "deleted=0").map((p) => [p.id, p]));
    return { purchase: purchase && !purchase.deleted ? purchase : null, links: purchaseLinks(db, id), people };
  }, [id]);
  const p = data.purchase;
  const currency = data.links[0]?.currency ?? "";
  const shares = data.links.filter((l) => l.kind === "share" || l.kind === "lent");
  const moves = data.links.filter((l) => l.kind === "repaid" || l.kind === "paidThem");

  // Deleting a row is undone from the toast rather than asked about first (DESIGN.md rule 5).
  const del = (l: PurchaseLink) => {
    mutate((db) => remove(db, "transactions", l.row.id));
    offerUndo({ label: t("misc.deleted", { count: 1 }), undo: () => mutate((db) => save(db, "transactions", { ...l.row, deleted: 0 })) });
  };
  const open = (l: PurchaseLink) => {
    const name = data.people.get(l.row.person_id ?? "")?.name ?? "?";
    const options = [t("people.shares.openFriend", { name }), t("people.shares.delete"), t("common.cancel")];
    ActionSheetIOS.showActionSheetWithOptions({ options, destructiveButtonIndex: 1, cancelButtonIndex: 2 }, (i) => {
      if (i === 0) router.push({ pathname: "/person/[id]", params: { id: l.row.person_id! } });
      if (i === 1) del(l);
    });
  };
  const line = (l: PurchaseLink, i: number) => {
    const person = data.people.get(l.row.person_id ?? "");
    const name = person?.name ?? "?";
    const amount = Math.abs(l.row.amount_minor);
    const status = l.kind === "share" ? (l.covered_minor >= amount ? t("people.shares.paid") : l.covered_minor > 0 ? t("people.shares.partly", { amount: `${formatMinor(l.covered_minor, l.currency)} ${l.currency}` }) : t("people.shares.open"))
      : l.kind === "lent" ? (l.covered_minor >= amount ? t("people.shares.youPaid") : t("people.shares.youOweIt"))
        : humanDayTime(l.row.date.slice(0, 10));
    return (
      <Row key={l.row.id} title={t(`people.shares.kind.${l.kind}`, { name })} subtitle={status}
        subtitleColor={l.kind === "share" && l.covered_minor >= amount ? C.green : undefined}
        left={person ? <PersonAvatar person={person} /> : undefined} onPress={() => open(l)} style={i ? styles.divider : undefined}
        right={<Money minor={amount} currency={l.currency} style={[styles.money, (l.kind === "repaid") && { color: C.green }]} />} />
    );
  };
  return (
    <View style={{ flex: 1, backgroundColor: C.bgGrouped }}>
      <ModalHeader title={t("people.shares.title")} right={{ label: t("common.done"), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={styles.content}>
        {p ? (
          <Card>
            <Row title={p.payee || p.notes?.split("\n")[0] || t("people.page.share")} subtitle={humanDayTime(p.date.slice(0, 10))}
              right={<Money minor={Math.abs(p.amount_minor)} currency={currency || ""} style={styles.money} />}
              onPress={() => router.push({ pathname: "/transaction/[id]", params: { id: p.id } })} />
          </Card>
        ) : null}
        {shares.length ? <SectionHeader>{t("people.shares.sharesTitle")}</SectionHeader> : null}
        {shares.length ? <Card>{shares.map(line)}</Card> : null}
        {moves.length ? <SectionHeader>{t("people.shares.movesTitle")}</SectionHeader> : null}
        {moves.length ? <Card>{moves.map(line)}</Card> : null}
        {!data.links.length ? <Empty title={t("people.shares.empty")} /> : null}
        <Text style={styles.hint}>{t("people.shares.hint")}</Text>
      </ScrollView>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  content: { paddingBottom: S.xxl, paddingTop: S.md },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  money: { fontFamily: Fonts.rounded, fontSize: 17, fontWeight: "600" },
  hint: { fontSize: 13, color: C.secondary, paddingHorizontal: S.xl, marginTop: S.md },
}));
