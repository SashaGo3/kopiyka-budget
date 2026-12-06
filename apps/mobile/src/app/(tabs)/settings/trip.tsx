import { useCallback, useMemo } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { ActionSheetIOS, Alert } from "@/kit/Dialog";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { budgetPeople, formatMinor, fromMinor, getRow, jsonIds, listPeople, photoInUse, rateOrFallback, remove, renameTrip, save, toMinor, tripKind, tripStats, type Budget } from "@kopiyka/core";
import { db } from "@/db";
import { mutate, useQuery } from "@/store";
import { newPickKey, usePickResult } from "@/store/pick";
import { Card, DeleteRow, Row, SectionHeader, Tap } from "@/components/ui";
import { TripCard } from "@/components/TripCard";
import { C, R, S, themed } from "@/constants/theme";
import { humanDayTime } from "@/lib/dates";
import { endTravel, eventIcon, nameSpan, tripLine, tripName } from "@/lib/travel";
import { choosePicture } from "@/lib/camera";
import { deletePhoto, keepPhoto, photoUri } from "@/lib/photos";
import { freshNonce } from "@/lib/nav";
import { nextDay } from "@/lib/filters";
import { errorText } from "@/lib/errors";
import { t } from "@/i18n";

export default function TripSettings() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const trip = useQuery((d) => getRow(d, "budgets", id) ?? null, [id]);
  const s = useQuery((d) => (trip ? tripStats(d, trip) : null), [trip?.id, trip?.updated_at]);
  const keys = useMemo(() => ({ amount: newPickKey("tripamt"), currency: newPickKey("tripcur"), people: newPickKey("trippeople"), name: newPickKey("tripname"), icon: newPickKey("tripicon") }), []);
  const peopleNames = useQuery((d) => { const all = new Map(listPeople(d).map((x) => [x.id, x.name])); return budgetPeople(trip?.people).map((x) => all.get(x)).filter(Boolean).join(", "); }, [trip?.people]);
  const change = useCallback((patch: Partial<Budget>) => {
    const b = getRow(db, "budgets", id);
    if (b) mutate((d) => save(d, "budgets", { ...b, ...patch }));
  }, [id]);
  usePickResult<number>(keys.amount, useCallback((minor: number) => change({ amount_minor: minor }), [change]));
  usePickResult<string>(keys.name, useCallback((name: string) => {
    if (!name) return;
    try { mutate((d) => renameTrip(d, id, name)); } catch (e) { Alert.alert(errorText(e)); }
  }, [id]));
  usePickResult<string | null>(keys.icon, useCallback((icon: string | null) => change({ icon: icon || null }), [change]));
  const setPhoto = useCallback((next: string | null) => {
    const b = getRow(db, "budgets", id);
    if (!b) return;
    const old = b.photo ?? null;
    mutate((d) => save(d, "budgets", { ...b, photo: next }));
    if (old && old !== next && !photoInUse(db, old)) deletePhoto(old);
  }, [id]);
  const addPhoto = useCallback(async () => {
    const uri = await choosePicture();
    if (!uri) return;
    let name: string;
    try { name = keepPhoto(uri); } catch (e) { Alert.alert(t("travel.trip.photoFailed"), errorText(e)); return; }
    setPhoto(name);
  }, [setPhoto]);
  usePickResult<string[]>(keys.people, useCallback((ids: string[]) => change({ people: ids.length ? JSON.stringify(ids) : null }), [change]));
  usePickResult<string>(keys.currency, useCallback((next: string) => {
    const b = getRow(db, "budgets", id);
    if (!b || next === b.currency) return;
    void rateOrFallback(db, b.currency, next).then((r) => {
      if (!r) { Alert.alert(t("travel.start.noRateTitle", { currency: next }), t("travel.trip.noRateBody")); return; }
      change({ currency: next, amount_minor: toMinor(Math.round(fromMinor(b.amount_minor, b.currency) * r.rate * 100) / 100, next) });
    }).catch(() => Alert.alert(t("travel.start.noRateTitle", { currency: next })));
  }, [id, change]));

  if (!trip || trip.deleted || !s) return <Stack.Screen options={{ title: t("travel.settings.title") }} />;
  const active = !trip.ended;
  const kind = tripKind(trip);
  const tripTitle = tripName(s);
  const outsideCount = jsonIds(trip.outside_ids).length;
  const fmt = (m: number) => `${formatMinor(m, trip.currency)} ${trip.currency}`;
  const pickAmount = () => router.push({ pathname: "/pick/amount", params: { key: keys.amount, title: t("travel.trip.amountTitle", { name: tripTitle }), currency: trip.currency, value: String(trip.amount_minor) } });
  const amount = () => s.limited
    ? Alert.alert(t("travel.trip.amountTitle", { name: tripTitle }), undefined, [
      { text: t("travel.trip.changeLimit"), onPress: pickAmount },
      { text: t("travel.trip.removeLimit"), style: "destructive", onPress: () => change({ amount_minor: 0 }) },
      { text: t("common.cancel"), style: "cancel" },
    ])
    : pickAmount();
  const last = trip.ended ?? trip.ends ?? trip.starts;
  const span = nameSpan(trip.starts, last);
  const rename = () => router.push({ pathname: "/pick/text", params: { key: keys.name, title: t("travel.trip.name"), value: s.name ?? "",
    suffix: span, suffixLabel: t("travel.start.addDateLabel", { day: span }) } });
  const showTransactions = () => router.push({ pathname: "/search", params: { tag: trip.tag_id ?? "", name: tripTitle, from: "0000", nonce: freshNonce() } });
  const addPurchases = () => router.push({ pathname: "/travel/backfill", params: { tag: trip.tag_id ?? "", name: tripTitle,
    ...(active ? {} : { from: trip.starts, to: nextDay(last) }) } });
  const end = () => Alert.alert(t("travel.trip.endTitle", { kind, name: tripTitle }), t("travel.trip.endBody", { line: tripLine(s), name: tripTitle }), [
    { text: t("travel.trip.keep", { kind }), style: "cancel" },
    { text: t("travel.trip.endIt"), style: "destructive", onPress: () => endTravel(trip.id) },
  ]);
  const del = () => Alert.alert(t("travel.trip.removeTitle", { name: tripTitle }), t("travel.trip.removeBody", { kind }), [
    { text: t("common.cancel"), style: "cancel" },
    { text: t("travel.trip.remove"), style: "destructive", onPress: () => {
      const photo = trip.photo ?? null;
      mutate((d) => remove(d, "budgets", trip.id));
      if (photo && !photoInUse(db, photo)) deletePhoto(photo);
      router.back();
    } },
  ]);
  const look = eventIcon(trip, s.name);
  const pickIcon = () => router.push({ pathname: "/pick/icon", params: { key: keys.icon, selected: trip.icon ?? "", color: look.color } });
  const photoMenu = () => trip.photo
    ? ActionSheetIOS.showActionSheetWithOptions({ options: [t("travel.trip.photoChange"), t("travel.trip.photoRemove"), t("common.cancel")], cancelButtonIndex: 2, destructiveButtonIndex: 1 },
      (i) => { if (i === 0) void addPhoto(); else if (i === 1) setPhoto(null); })
    : void addPhoto();

  return (
    <>
      <Stack.Screen options={{ title: "", headerLargeTitle: false }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingTop: S.md, paddingBottom: 120 }}>
        {trip.photo ? (
          <Tap onPress={photoMenu} style={styles.coverWrap} accessibilityRole="button" accessibilityLabel={t("travel.trip.photoA11y", { name: tripTitle })}>
            <Image source={{ uri: photoUri(trip.photo) }} style={styles.cover} contentFit="cover" />
          </Tap>
        ) : null}
        <TripCard budget={trip} onPress={rename} />
        <SectionHeader>{t("travel.trip.budget")}</SectionHeader>
        <Card raised>
          <Row icon="pencil" iconColor="#8E8E93" title={t("travel.trip.name")} subtitle={tripTitle}
            onPress={rename} />
          <Row icon={look.icon} iconColor={look.color} title={t("travel.trip.icon")} subtitle={trip.icon ? t("travel.trip.iconChosen") : t("travel.trip.iconAuto")} style={styles.divider} onPress={pickIcon} />
          <Row icon="photo" iconColor="#30B0C7" title={t("travel.trip.photo")} subtitle={trip.photo ? t("travel.trip.photoSet") : t("travel.trip.photoHint")} style={styles.divider} onPress={photoMenu} />
          <Row icon="banknote" iconColor="#34C759" title={t("travel.trip.amount")} subtitle={s.limited ? fmt(trip.amount_minor) : t("travel.trip.noLimit")} style={styles.divider} onPress={amount} />
          <Row icon="dollarsign.circle" iconColor="#0A84FF" title={t("travel.trip.currency")} subtitle={t("travel.trip.currencyHint", { currency: trip.currency })} style={styles.divider}
            onPress={() => router.push({ pathname: "/pick/currency", params: { key: keys.currency, selected: trip.currency, title: t("travel.start.currency") } })} />
          <Row icon="calendar" iconColor="#FF9F0A" title={t("travel.trip.dates")} subtitle={`${humanDayTime(trip.starts, null, undefined, true)} → ${humanDayTime(last, null, undefined, true)}`} style={styles.divider}
            onPress={() => router.push({ pathname: "/travel/dates", params: { budget: trip.id } })} />
          <Row icon="person.2.fill" iconColor="#AF52DE" title={t("people.event.people")} subtitle={peopleNames || t("people.event.nobody")} style={styles.divider}
            onPress={() => router.push({ pathname: "/pick/people", params: { key: keys.people, selected: budgetPeople(trip.people).join(",") } })} />
        </Card>
        <SectionHeader>{t("travel.trip.transactions")}</SectionHeader>
        <Card raised>
          <Row icon="list.bullet" iconColor="#30B0C7" title={t("travel.trip.showTransactions")} subtitle={tripLine(s)} onPress={showTransactions} />
          <Row icon="plus.circle" iconColor="#0A84FF" style={styles.divider} title={t("travel.trip.addPurchases")} subtitle={active ? t("travel.trip.addPurchasesHint", { kind }) : t("travel.trip.addPurchasesPast")} onPress={addPurchases} />
          <Row icon="rectangle.portrait.and.arrow.right" iconColor="#5E5CE6" title={t("travel.outside.title")} style={styles.divider}
            subtitle={outsideCount ? t("travel.trip.outsideCount", { count: outsideCount, amount: fmt(s.outside_minor) }) : t("travel.outside.everything")}
            onPress={() => router.push({ pathname: "/travel/outside", params: { id: trip.id } })} />
        </Card>
        <Text style={styles.hint}>{t("travel.trip.outsideHint", { kind })}</Text>
        {active ? (
          <Card raised style={{ marginTop: S.xl }}>
            <Row icon="stop.circle" iconColor="#FF3B30" title={t("travel.trip.end", { kind })} subtitle={t("travel.trip.endHint")} destructive onPress={end} />
          </Card>
        ) : (
          <View style={{ marginTop: S.xl }}><DeleteRow label={t("travel.trip.removeThis", { kind })} onPress={del} /></View>
        )}
      </ScrollView>
    </>
  );
}

const styles = themed(() => StyleSheet.create({
  coverWrap: { marginHorizontal: S.lg, marginBottom: S.lg, borderRadius: R.card, overflow: "hidden" },
  cover: { width: "100%", aspectRatio: 4 / 3, backgroundColor: C.fill },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  hint: { color: C.tertiary, fontSize: 13, paddingHorizontal: S.xl, paddingTop: S.sm },
}));
