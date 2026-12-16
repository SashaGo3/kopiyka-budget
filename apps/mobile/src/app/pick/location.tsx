import { useEffect, useRef, useState } from "react";
import { Field } from "@/kit/Field";
import { ActivityIndicator, FlatList, Keyboard, Pressable, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { resolvePick } from "@/store/pick";
import { ButtonText, ModalHeader, Tap } from "@/components/ui";
import { C, R, S, themed, Fonts } from "@/constants/theme";
import { ensureLocationPermission, placeName, quickLocation, type Coords } from "@/lib/location";
import { PLACE_SEARCH_AVAILABLE, searchPlaces, type PlaceHit } from "@/lib/device";
import { getHomeLocation } from "@/lib/settings";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { t } from "@/i18n";

const SEARCH_DEBOUNCE_MS = 350;

export default function PickLocation() {
  const { AppleMaps } = require("expo-maps") as typeof import("expo-maps"); // eslint-disable-line @typescript-eslint/no-require-imports
  const { key, lat, lon, view, place: named } = useLocalSearchParams<{ key: string; lat?: string; lon?: string; view?: string; place?: string }>();
  const readOnly = view === "1";
  const initial = lat && lon ? { lat: Number(lat), lon: Number(lon) } : null;
  const [coords, setCoords] = useState<Coords | null>(initial);
  const [place, setPlace] = useState<string | null>(named ?? null);
  const home = getHomeLocation();
  const [camera, setCameraState] = useState<Coords>(initial ?? (home ? { lat: home.lat, lon: home.lon } : { lat: 20, lon: 0 }));
  const [zoom, setZoom] = useState(initial || home ? 15 : 1);
  const setCamera = (c: Coords) => { setCameraState(c); setZoom(15); };
  const insets = useSafeAreaInsets();

  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<PlaceHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);

  useEffect(() => {
    if (initial || readOnly) return;
    void (async () => { if (await ensureLocationPermission()) { const c = await quickLocation(); if (c) { setCoords(c); setCamera(c); } } })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let alive = true;
    if (!coords) { setPlace(null); return; } // eslint-disable-line react-hooks/set-state-in-effect -- the name lookup below is async; these are its no-lookup answers
    if (chosen) { setPlace(chosen); return; }
    if (readOnly && named) return;
    void placeName(coords).then((n) => { if (alive) setPlace(n); });
    return () => { alive = false; };
  }, [coords?.lat, coords?.lon, chosen]); // eslint-disable-line react-hooks/exhaustive-deps

  const seq = useRef(0);
  const long = PLACE_SEARCH_AVAILABLE && query.trim().length >= 2;
  const type = (next: string) => {
    setQuery(next);
    if (next.trim().length < 2) { seq.current++; setHits([]); setSearching(false); return; }
    setSearching(true);
  };
  useEffect(() => {
    if (!long) return;
    const q = query.trim();
    const mine = ++seq.current;
    const timer = setTimeout(() => {
      void searchPlaces(q, coords ?? camera).then((found) => {
        if (seq.current !== mine) return;
        setHits(found);
        setSearching(false);
      });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, long, coords?.lat, coords?.lon]); // eslint-disable-line react-hooks/exhaustive-deps

  const done = () => { Keyboard.dismiss(); resolvePick(key, coords ? { ...coords, place } : null); router.back(); };
  const here = async () => {
    if (!(await ensureLocationPermission())) return;
    const c = await quickLocation(6000);
    if (!c) return;
    setChosen(null); setCoords(c); setCamera(c);
  };
  const choose = (h: PlaceHit) => {
    Keyboard.dismiss();
    setChosen(h.name || h.address || null);
    setCoords({ lat: h.lat, lon: h.lon });
    setCamera({ lat: h.lat, lon: h.lon });
    seq.current++; setQuery(""); setHits([]); setSearching(false);
  };
  const tapMap = (c: Coords) => { setChosen(null); setCoords(c); };

  return (
    <View style={{ flex: 1, backgroundColor: C.bgGrouped }}>
      {readOnly
        ? <ModalHeader title={t("pick.location.viewTitle")} right={{ label: t("common.done"), onPress: () => router.back() }} />
        : <ModalHeader title={t("pick.location.title")} left={{ label: t("common.cancel"), onPress: () => { Keyboard.dismiss(); router.back(); } }} right={{ label: t("common.done"), onPress: done }} />}
      {PLACE_SEARCH_AVAILABLE && !readOnly ? (
        <Field icon="magnifyingglass" wrapStyle={styles.search} value={query} onChangeText={type} placeholder={t("pick.location.search")} style={styles.input}
          autoCorrect={false} returnKeyType="search" clearButtonMode="while-editing" accessibilityLabel={t("pick.location.search")}
          trailing={searching ? <ActivityIndicator size="small" color={C.tertiary} /> : null} />
      ) : null}
      <View style={{ flex: 1 }}>
        <AppleMaps.View
          style={{ flex: 1 }}
          cameraPosition={{ coordinates: { latitude: camera.lat, longitude: camera.lon }, zoom }}
          markers={coords ? [{ coordinates: { latitude: coords.lat, longitude: coords.lon }, title: place ?? t("pick.location.here"), tintColor: "#FF375F" }] : []}
          uiSettings={{ myLocationButtonEnabled: false, compassEnabled: false }}
          properties={{ isMyLocationEnabled: !readOnly }}
          onMapClick={(e) => { if (readOnly) return; if (e.coordinates.latitude != null && e.coordinates.longitude != null) tapMap({ lat: e.coordinates.latitude, lon: e.coordinates.longitude }); }}
        />
        {hits.length ? (
          <View style={styles.results}>
            <FlatList data={hits} keyExtractor={(h, i) => `${h.lat},${h.lon},${i}`} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
              renderItem={({ item }) => (
                <Pressable onPress={() => choose(item)} style={({ pressed }) => [styles.hit, pressed && { backgroundColor: C.fill }]}
                  accessibilityRole="button" accessibilityLabel={item.address ? `${item.name}, ${item.address}` : item.name}>
                  <SymbolView name="mappin.circle.fill" size={20} tintColor={C.tint} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.hitName}>{item.name || item.address}</Text>
                    {item.address && item.name ? <Text style={styles.hitSub}>{item.address}</Text> : null}
                  </View>
                </Pressable>
              )} />
          </View>
        ) : null}
        {long && !searching && !hits.length ? (
          <View style={styles.results}><Text style={styles.none}>{t("pick.location.none")}</Text></View>
        ) : null}
      </View>
      <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, S.md) }]}>
        <Text style={styles.place}>{coords ? `📍 ${place ?? `${coords.lat.toFixed(4)}, ${coords.lon.toFixed(4)}`}` : t("pick.location.tapMap")}</Text>
        {readOnly ? null : <View style={styles.row}>
          <Tap onPress={() => void here()} style={styles.btn} accessibilityRole="button" accessibilityLabel={t("pick.location.currentA11y")}><SymbolView name="location.fill" size={16} tintColor={C.tint} /><ButtonText style={styles.btnText}>{t("pick.location.current")}</ButtonText></Tap>
          {coords ? <Tap onPress={() => { setChosen(null); setCoords(null); }} style={styles.btn} accessibilityRole="button" accessibilityLabel={t("pick.location.removeA11y")}><SymbolView name="xmark" size={14} tintColor={C.red} /><ButtonText style={[styles.btnText, { color: C.red }]}>{t("pick.location.remove")}</ButtonText></Tap> : null}
          <Tap onPress={done} style={[styles.btn, styles.primary]} accessibilityRole="button" accessibilityLabel={t("pick.location.use")}><ButtonText style={[styles.btnText, { color: C.onTint }]}>{t("pick.location.use")}</ButtonText></Tap>
        </View>}
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  search: { marginHorizontal: S.lg, marginBottom: S.sm },
  input: {},
  results: { position: "absolute", left: S.md, right: S.md, top: 0, maxHeight: 260, borderRadius: R.card, backgroundColor: C.card, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  hit: { flexDirection: "row", alignItems: "center", gap: S.sm, paddingHorizontal: S.md, paddingVertical: 10, minHeight: 48 },
  hitName: { fontFamily: Fonts.rounded, fontSize: 17, color: C.label },
  hitSub: { fontSize: 13, color: C.secondary },
  none: { color: C.tertiary, fontSize: 15, padding: S.md, textAlign: "center" },
  bottom: { paddingHorizontal: S.md, paddingTop: S.md, gap: S.sm, backgroundColor: C.bgGrouped },
  place: { color: C.secondary, fontSize: 15, paddingHorizontal: S.xs },
  row: { flexDirection: "row", gap: S.sm },
  btn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 48, paddingVertical: 6, paddingHorizontal: 14, flexShrink: 1, borderRadius: R.card, backgroundColor: C.card },
  primary: { flex: 1, backgroundColor: C.tintFill },
  btnText: { fontFamily: Fonts.rounded, color: C.tint, fontSize: 17, fontWeight: "600" },
}));
