import { StyleSheet } from "react-native";
import { router } from "expo-router";
import { formatMinor, listPeople, personBalances } from "@kopiyka/core";
import { useQuery } from "@/store";
import { Card, Money, Row, SectionHeader } from "@/components/ui";
import { PersonAvatar } from "@/components/PersonAvatar";
import { C, themed } from "@/constants/theme";
import { t } from "@/i18n";

export function OwedCard() {
  const data = useQuery((db) => {
    const people = new Map(listPeople(db, { archived: true }).map((p) => [p.id, p]));
    const balances = personBalances(db).filter((b) => people.has(b.person_id))
      .sort((a, b) => b.owed_minor - a.owed_minor);
    return { people, balances };
  });
  if (!data.balances.length) return null;
  let n = 0;
  const divider = () => (n++ ? styles.divider : undefined);
  const rows = [
    ...data.balances.map((b) => {
      const p = data.people.get(b.person_id)!;
      const amount = `${formatMinor(Math.abs(b.owed_minor), b.currency)} ${b.currency}`;
      return (
        <Row key={`${b.person_id}|${b.currency}`} title={p.name} left={<PersonAvatar person={p} />}
          subtitle={b.owed_minor > 0 ? t("people.list.owes", { amount }) : t("people.list.owed", { amount })}
          right={<Money secret minor={Math.abs(b.owed_minor)} currency={b.currency} style={b.owed_minor < 0 ? { color: C.red } : undefined} />}
          onPress={() => router.push({ pathname: "/person/[id]", params: { id: b.person_id } })} style={divider()} />
      );
    }),
  ];
  return (
    <>
      <SectionHeader>{t("people.card.title")}</SectionHeader>
      <Card>{rows}</Card>
    </>
  );
}

const styles = themed(() => StyleSheet.create({
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
}));
