import { useMemo, useState } from "react";
import { ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { billShareText, listPeople, purchaseBill, statement, statementText } from "@kopiyka/core";
import { BigButton, ModalHeader } from "@/components/ui";
import { BillCard, StatementCard } from "@/components/BillCard";
import { Segmented } from "@/kit/Segmented";
import { Alert } from "@/kit/Dialog";
import { useQuery } from "@/store";
import { snapshotPdf, snapshotWhole } from "@/lib/bridge";
import { shareWords } from "@/lib/shareWords";
import { getShareFormat, setShareFormat, type ShareFormat } from "@/lib/settings";
import { C, Fonts, R, S, Type, themed } from "@/constants/theme";
import { t } from "@/i18n";

const CARD = "share-bill-card";

export default function ShareBill() {
  const p = useLocalSearchParams<{ id?: string; people?: string; exclude?: string; from?: string; to?: string }>();
  const insets = useSafeAreaInsets();
  const [format, setFormat] = useState<ShareFormat>(getShareFormat);
  const [busy, setBusy] = useState(false);
  const data = useQuery((db) => {
    const people = new Map(listPeople(db, { archived: true }).map((x) => [x.id, x]));
    if (p.id) return { people, bill: purchaseBill(db, p.id), statement: null };
    const s = statement(db, { people: (p.people ?? "").split(",").filter(Boolean), exclude: (p.exclude ?? "").split(",").filter(Boolean), from: p.from || null, to: p.to || null });
    return { people, bill: null, statement: s };
  }, [p.id, p.people, p.exclude, p.from, p.to]);
  const words = useMemo(() => shareWords(data.people), [data.people]);
  const who = (id: string) => { const x = data.people.get(id); return { id, name: x?.name ?? "?", color: x?.color ?? null }; };
  const title = data.bill ? data.bill.title || t("people.share.bill") : t("people.share.statementTitle");
  const text = data.bill ? billShareText(data.bill, words) : data.statement ? statementText(title, data.statement, words) : "";
  const pick = (f: ShareFormat) => { setFormat(f); setShareFormat(f); };

  const send = async () => {
    if (format === "text") { void Share.share({ message: text }); return; }
    setBusy(true);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const url = format === "pdf" ? await snapshotPdf(CARD, title) : await snapshotWhole(CARD);
    setBusy(false);
    if (!url) { Alert.alert(t("people.share.failed")); return; }
    void Share.share({ url });
  };

  return (
    <View style={styles.screen}>
      <ModalHeader title={t("people.share.title")} left={{ label: t("common.cancel"), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={styles.content}>
        {format === "text" ? (
          <View style={styles.textBox}><Text style={styles.text} selectable>{text}</Text></View>
        ) : data.bill ? <BillCard bill={data.bill} words={words} who={who} id={CARD} />
          : data.statement ? <StatementCard title={title} bills={data.statement.included} net={data.statement.net} words={words} id={CARD} /> : null}
      </ScrollView>
      <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, S.lg) }]}>
        <Segmented value={format} onChange={pick} options={[
          { value: "picture", label: t("people.share.picture") },
          { value: "text", label: t("people.share.text") },
          { value: "pdf", label: t("people.share.pdf") },
        ]} />
        <BigButton label={t("people.share.action")} onPress={() => void send()} disabled={busy || !text} />
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bgGrouped },
  content: { padding: S.lg, paddingBottom: S.xxl },
  textBox: { backgroundColor: C.card, borderRadius: R.card, padding: S.lg },
  text: { ...Type.footnote, fontFamily: Fonts.mono, color: C.label },
  bar: { paddingHorizontal: S.lg, paddingTop: S.md, gap: S.md, backgroundColor: C.bgGrouped },
}));
