import { StyleSheet, Text, View } from "react-native";
import { SELF, type BillPart, type PairBalance, type ShareWords, type StatementBill } from "@kopiyka/core";
import { PersonAvatar } from "@/components/PersonAvatar";
import { partStatus } from "@/lib/shareWords";
import { C, Fonts, R, S, Type, themed } from "@/constants/theme";
import { t } from "@/i18n";

export type Who = (who: string) => { id: string; name: string; color: string | null };

export function BillCard({ bill, words, who, id }: { bill: StatementBill; words: ShareWords; who: Who; id?: string }) {
  return (
    <View style={styles.paper} testID={id} collapsable={false}>
      <BillHead bill={bill} words={words} />
      {bill.parts.map((p) => <PartBlock key={p.who} bill={bill} part={p} words={words} who={who} />)}
      <NetBlock net={bill.parts.filter((p) => p.who !== bill.payer && p.open_minor > 0)
        .map((p) => ({ debtor: p.who, creditor: bill.payer, currency: bill.currency, owed_minor: p.open_minor }))} words={words} />
    </View>
  );
}

export function StatementCard({ title, bills, net, words, id }: { title: string; bills: StatementBill[]; net: PairBalance[]; words: ShareWords; id?: string }) {
  return (
    <View style={styles.paper} testID={id} collapsable={false}>
      <Text style={styles.title}>{title}</Text>
      {bills.map((b) => (
        <View key={b.key} style={styles.bill}>
          <Text style={styles.billTitle}>{[b.title, words.day(b.day)].filter(Boolean).join(" · ")}</Text>
          <Text style={styles.sub}>{words.paidBy(words.name(b.payer))}</Text>
          {b.parts.filter((p) => p.who !== b.payer).map((p) => (
            <View key={p.who} style={styles.line}>
              <Text style={styles.lineName}>{words.name(p.who)}</Text>
              <Text style={styles.amount}>{words.money(p.open_minor || p.amount_minor, b.currency)}</Text>
            </View>
          ))}
        </View>
      ))}
      <NetBlock net={net} words={words} />
    </View>
  );
}

function BillHead({ bill, words }: { bill: StatementBill; words: ShareWords }) {
  return (
    <View style={styles.head}>
      <Text style={styles.title}>{bill.title || t("people.share.bill")}</Text>
      <Text style={styles.sub}>{words.day(bill.day)}</Text>
      <Text style={styles.total}>{words.money(bill.total_minor, bill.currency)}</Text>
      <Text style={styles.sub}>{words.paidBy(words.name(bill.payer))}</Text>
    </View>
  );
}

function PartBlock({ bill, part, words, who }: { bill: StatementBill; part: BillPart; words: ShareWords; who: Who }) {
  const status = partStatus(part, bill.payer, bill.currency);
  const person = part.who === SELF ? { id: SELF, name: words.name(SELF), color: null } : who(part.who);
  return (
    <View style={styles.part}>
      <View style={styles.partHead}>
        <PersonAvatar person={person} size={26} />
        <View style={styles.grow}>
          <Text style={styles.partName}>{words.name(part.who)}</Text>
          {status ? <Text style={[styles.sub, part.open_minor === 0 && styles.paid]}>{part.open_minor === 0 ? `✓ ${status}` : status}</Text> : null}
        </View>
        <Text style={styles.partAmount}>{words.money(part.amount_minor, bill.currency)}</Text>
      </View>
      {part.items.map((it, i) => (
        <View key={`${i}:${it.name}`} style={styles.line}>
          <Text style={styles.lineName}>{it.name}</Text>
          <Text style={styles.amount}>{words.money(it.amount_minor, bill.currency)}</Text>
        </View>
      ))}
      {part.items.length && part.rest_minor ? (
        <View style={styles.line}>
          <Text style={[styles.lineName, styles.muted]}>{words.shared}</Text>
          <Text style={styles.amount}>{words.money(part.rest_minor, bill.currency)}</Text>
        </View>
      ) : null}
    </View>
  );
}

function NetBlock({ net, words }: { net: PairBalance[]; words: ShareWords }) {
  if (!net.length) return null;
  return (
    <View style={styles.net}>
      {net.map((n) => (
        <Text key={`${n.debtor}:${n.creditor}:${n.currency}`} style={styles.netLine}>
          {words.pays(words.name(n.debtor), words.name(n.creditor), words.money(n.owed_minor, n.currency))}
        </Text>
      ))}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  paper: { backgroundColor: C.card, borderRadius: R.card, padding: S.lg, gap: S.md },
  head: { alignItems: "center", gap: 2, paddingBottom: S.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.separator },
  title: { ...Type.title3, color: C.label, textAlign: "center" },
  total: { ...Type.title, color: C.label, fontVariant: ["tabular-nums"], marginTop: S.xs },
  sub: { ...Type.footnote, color: C.secondary },
  paid: { color: C.green },
  part: { gap: S.xs, paddingBottom: S.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.separator },
  partHead: { flexDirection: "row", alignItems: "center", gap: S.sm },
  grow: { flex: 1 },
  partName: { ...Type.headline, color: C.label },
  partAmount: { ...Type.headline, color: C.label, fontVariant: ["tabular-nums"] },
  line: { flexDirection: "row", alignItems: "baseline", gap: S.md, paddingLeft: S.xl + S.sm },
  lineName: { ...Type.footnote, color: C.label, flex: 1 },
  muted: { color: C.secondary },
  amount: { ...Type.footnote, fontFamily: Fonts.mono, color: C.label, fontVariant: ["tabular-nums"] },
  bill: { gap: 2, paddingBottom: S.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.separator },
  billTitle: { ...Type.headline, color: C.label },
  net: { gap: S.xs },
  netLine: { ...Type.callout, color: C.label },
}));
