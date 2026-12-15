import { useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { budgetPeople, getRow, listPeople, listTrips, personBalances, statement, type StatementBill } from "@kopiyka/core";
import { BigButton, Card, Chip, ChipRow, Empty, Footnote, ModalHeader, PickCheck, SectionHeader, Tap, cardCell } from "@/components/ui";
import { PersonAvatar } from "@/components/PersonAvatar";
import { useQuery } from "@/store";
import { db } from "@/db";
import { shareWords } from "@/lib/shareWords";
import { todayLocal } from "@/lib/dates";
import { C, Fonts, S, Type, themed } from "@/constants/theme";
import { t } from "@/i18n";

type Range = { key: string; label: string; from: string; to: string; people: string[] };

export default function DebtStatement() {
  const insets = useSafeAreaInsets();
  const base = useQuery((d) => {
    const people = listPeople(d, { archived: true });
    const open = [...new Set(personBalances(d).map((b) => b.person_id))];
    const events: Range[] = listTrips(d).filter((x) => budgetPeople(x.people).length).map((x) => ({
      key: x.id, label: (x.tag_id ? getRow(d, "tags", x.tag_id)?.name : null) ?? x.name ?? "?",
      from: x.starts, to: x.ended ?? x.ends ?? todayLocal(), people: budgetPeople(x.people),
    }));
    return { people, open, events };
  });
  const [chosen, setChosen] = useState<string[]>(() => base.open);
  const [event, setEvent] = useState<Range | null>(null);
  const [skip, setSkip] = useState<string[]>([]);
  const names = useMemo(() => new Map(base.people.map((p) => [p.id, p])), [base.people]);
  const words = useMemo(() => shareWords(names), [names]);
  const s = useMemo(() => statement(db, { people: chosen, exclude: skip, from: event?.from ?? null, to: event?.to ?? null }), [chosen, skip, event, base]);
  const offered = base.people.filter((p) => base.open.includes(p.id) || chosen.includes(p.id) || (event?.people.includes(p.id) ?? false));
  const toggle = (id: string) => setChosen((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  const flip = (key: string) => setSkip((list) => (list.includes(key) ? list.filter((x) => x !== key) : [...list, key]));
  const pickEvent = (e: Range | null) => { setEvent(e); setSkip([]); if (e) setChosen(e.people); };
  const share = () => router.push({ pathname: "/share/bill", params: { people: chosen.join(","), exclude: skip.join(","), from: event?.from ?? "", to: event?.to ?? "" } });
  const line = (b: StatementBill) => b.parts.filter((p) => p.who !== b.payer).map((p) => `${words.name(p.who)} ${words.money(p.open_minor || p.amount_minor, b.currency)}`).join(" · ");

  return (
    <View style={styles.screen}>
      <ModalHeader title={t("people.share.statementTitle")} left={{ label: t("common.cancel"), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={styles.content}>
        <SectionHeader>{t("people.statement.people")}</SectionHeader>
        <View style={styles.chips}>
          <ChipRow>
            {offered.map((p) => (
              <Chip key={p.id} label={p.name} active={chosen.includes(p.id)} onPress={() => toggle(p.id)} />
            ))}
          </ChipRow>
        </View>
        {base.events.length ? (
          <>
            <SectionHeader>{t("people.statement.event")}</SectionHeader>
            <View style={styles.chips}>
              <ChipRow>
                <Chip label={t("people.statement.allBills")} active={!event} onPress={() => pickEvent(null)} />
                {base.events.map((e) => <Chip key={e.key} label={e.label} active={event?.key === e.key} onPress={() => pickEvent(e)} />)}
              </ChipRow>
            </View>
          </>
        ) : null}
        {s.bills.length ? (
          <>
            <SectionHeader>{t("people.statement.bills", { count: s.bills.length })}</SectionHeader>
            <View style={styles.list}>
              {s.bills.map((b, i) => {
                const on = !skip.includes(b.key);
                const label = [b.title || t("people.share.bill"), words.day(b.day)].join(" · ");
                return (
                  <Tap key={b.key} onPress={() => flip(b.key)} style={[cardCell(i, s.bills.length), styles.bill]}
                    accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`${label}, ${words.paidBy(words.name(b.payer))}, ${line(b)}`}>
                    <PickCheck state={on} />
                    <View style={styles.grow}>
                      <Text style={styles.billTitle}>{label}</Text>
                      <Text style={styles.sub}>{words.paidBy(words.name(b.payer))}</Text>
                      <Text style={styles.sub}>{line(b)}</Text>
                    </View>
                  </Tap>
                );
              })}
            </View>
          </>
        ) : <Empty title={t("people.statement.empty")} />}
        {s.net.length ? (
          <>
            <SectionHeader>{t("people.statement.net")}</SectionHeader>
            <Card>
              {s.net.map((n, i) => (
                <View key={`${n.debtor}:${n.creditor}:${n.currency}`} style={[styles.net, i ? styles.divider : null]}>
                  <PersonAvatar person={{ id: n.debtor, name: words.name(n.debtor), color: names.get(n.debtor)?.color ?? null }} size={26} />
                  <Text style={styles.netText}>{words.pays(words.name(n.debtor), words.name(n.creditor), words.money(n.owed_minor, n.currency))}</Text>
                </View>
              ))}
            </Card>
            <Footnote>{t("people.statement.netHint")}</Footnote>
          </>
        ) : null}
      </ScrollView>
      <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, S.lg) }]}>
        <BigButton label={t("people.share.action")} onPress={share} disabled={!s.included.length} />
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bgGrouped },
  content: { paddingBottom: S.xxl, paddingTop: S.sm },
  chips: { paddingHorizontal: S.lg },
  list: { marginHorizontal: S.lg },
  bill: { flexDirection: "row", alignItems: "center", gap: S.md, padding: S.lg, minHeight: 44 },
  grow: { flex: 1, gap: 2 },
  billTitle: { ...Type.headline, color: C.label },
  sub: { ...Type.footnote, color: C.secondary },
  net: { flexDirection: "row", alignItems: "center", gap: S.md, padding: S.lg, minHeight: 44 },
  netText: { ...Type.body, color: C.label, flex: 1, fontFamily: Fonts.rounded },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  bar: { paddingHorizontal: S.lg, paddingTop: S.md, backgroundColor: C.bgGrouped },
}));
