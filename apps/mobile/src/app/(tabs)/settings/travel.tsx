import { ScrollView, View } from "react-native";
import { Stack, router } from "expo-router";
import { listTrips } from "@kopiyka/core";
import { useQuery } from "@/store";
import { Card, Row, ScreenNote, SectionHeader } from "@/components/ui";
import { TripCard } from "@/components/TripCard";
import { tripLook } from "@/lib/travel";
import { S } from "@/constants/theme";
import { t } from "@/i18n";

export default function TravelSettings() {
  const trips = useQuery((d) => listTrips(d));
  const active = trips.find((x) => !x.ended) ?? null;
  const past = trips.filter((x) => x.ended);
  const openTrip = (id: string) => router.push({ pathname: "/settings/trip", params: { id } });
  return (
    <>
      <Stack.Screen options={{ title: t("travel.settings.title"), headerLargeTitle: true }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 120 }}>
        <ScreenNote more={t("travel.settings.noteMore")}>{t("travel.settings.noteShort")}</ScreenNote>
        {active ? (
          <>
            <SectionHeader>{t("travel.settings.now")}</SectionHeader>
            <TripCard budget={active} onPress={() => openTrip(active.id)} />
          </>
        ) : null}
        <Card raised style={{ marginTop: S.lg }}>
          <Row icon={tripLook("event").icon} iconColor={tripLook("event").color} title={t("travel.settings.startEvent")} subtitle={active ? t("travel.settings.addHintRunning") : t("travel.settings.startEventHint")}
            onPress={() => router.push("/travel/start")} />
        </Card>
        {past.length ? <SectionHeader>{t("travel.settings.history")}</SectionHeader> : null}
        {past.map((x) => <View key={x.id}><TripCard budget={x} compact onPress={() => openTrip(x.id)} /></View>)}
      </ScrollView>
    </>
  );
}
