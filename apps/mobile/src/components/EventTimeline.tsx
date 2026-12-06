import { StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { SymbolView } from "expo-symbols";
import { tripStats, tripYears, type Budget } from "@kopiyka/core";
import { useQuery } from "@/store";
import { SectionHeader, Tap } from "@/components/ui";
import { C, Fonts, R, S, Type, themed, themeHue, themeTone } from "@/constants/theme";
import { humanDayTime } from "@/lib/dates";
import { secretMinor, usePrivate } from "@/lib/privacy";
import { photoUri } from "@/lib/photos";
import { eventIcon, tripName } from "@/lib/travel";
import { t } from "@/i18n";

const NODE = 36;
const THUMB = 56;

interface Item { budget: Budget; starts: string; currency: string; spent_minor: number; name: string; days: number }

export function EventTimeline({ events, onOpen }: { events: Budget[]; onOpen: (id: string) => void }) {
  usePrivate();
  const years = useQuery((d) => tripYears(events.map((b): Item => {
    const s = tripStats(d, b);
    return { budget: b, starts: b.starts, currency: s.currency, spent_minor: s.spent_minor, name: tripName(s), days: s.days };
  })), [events]);
  return (
    <>
      {years.map((y) => (
        <View key={y.year}>
          <SectionHeader>{[y.year, ...y.totals.map((x) => `${secretMinor(x.minor, x.currency)} ${x.currency}`)].join(" · ")}</SectionHeader>
          {y.items.map((it, i) => <Moment key={it.budget.id} item={it} first={i === 0} last={i === y.items.length - 1} onPress={() => onOpen(it.budget.id)} />)}
        </View>
      ))}
    </>
  );
}

function Moment({ item, first, last, onPress }: { item: Item; first: boolean; last: boolean; onPress: () => void }) {
  const b = item.budget;
  const look = eventIcon(b, item.name);
  const span = t("travel.card.span", { from: humanDayTime(b.starts, null, undefined, true), to: humanDayTime(b.ended ?? b.ends ?? b.starts, null, undefined, true), count: item.days });
  const spent = `${secretMinor(item.spent_minor, item.currency)} ${item.currency}`;
  return (
    <Tap onPress={onPress} style={styles.row} accessibilityRole="button" accessibilityLabel={`${item.name}, ${span}, ${spent}`}>
      <View style={styles.rail}>
        <View style={[styles.line, first && styles.lineHidden]} />
        <View style={[styles.node, { backgroundColor: themeHue(look.color) }]}>
          <SymbolView name={look.icon} size={17} tintColor={themeTone(look.color).glyph} />
        </View>
        <View style={[styles.line, last && styles.lineHidden]} />
      </View>
      <View style={styles.card}>
        {b.photo ? <Image source={{ uri: photoUri(b.photo) }} style={styles.thumb} contentFit="cover" accessibilityIgnoresInvertColors /> : null}
        <View style={styles.text}>
          <Text style={styles.name}>{item.name}</Text>
          <Text style={styles.span}>{span}</Text>
          <Text style={styles.spent}>{spent}</Text>
        </View>
        <SymbolView name="chevron.right" size={13} tintColor={C.tertiary} />
      </View>
    </Tap>
  );
}

const styles = themed(() => StyleSheet.create({
  row: { flexDirection: "row", alignItems: "stretch", paddingLeft: S.lg, paddingRight: S.lg },
  rail: { width: NODE, alignItems: "center" },
  line: { width: 2, flex: 1, minHeight: S.sm, backgroundColor: C.separator },
  lineHidden: { opacity: 0 },
  node: { width: NODE, height: NODE, borderRadius: R.pill, alignItems: "center", justifyContent: "center" },
  card: { flex: 1, flexDirection: "row", alignItems: "center", gap: S.md, marginLeft: S.md, marginVertical: S.xs, padding: S.md, borderRadius: R.card, backgroundColor: C.card, minHeight: 44 },
  thumb: { width: THUMB, height: THUMB, borderRadius: R.md, backgroundColor: C.fill },
  text: { flex: 1, gap: 2 },
  name: { ...Type.headline, fontFamily: Fonts.rounded, color: C.label },
  span: { ...Type.footnote, color: C.secondary },
  spent: { ...Type.footnote, color: C.secondary, fontVariant: ["tabular-nums"] },
}));
