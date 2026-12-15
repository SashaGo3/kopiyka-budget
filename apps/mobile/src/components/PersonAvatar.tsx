import { StyleSheet, Text, View, type ColorValue } from "react-native";
import { Fonts } from "@/constants/theme";

const PALETTE = ["#FF9500", "#34C759", "#007AFF", "#AF52DE", "#FF2D55", "#5AC8FA", "#FFCC00", "#30B0C7", "#A2845E", "#5856D6"];

export function personColor(p: { id: string; color?: string | null }): string {
  if (p.color) return p.color;
  let h = 0;
  for (let i = 0; i < p.id.length; i++) h = (h * 31 + p.id.charCodeAt(i)) | 0;
  return PALETTE[Math.abs(h) % PALETTE.length]!;
}

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  const letters = words.length > 1 ? [words[0]!, words[1]!].map((w) => [...w][0]) : [...words[0]!].slice(0, 2);
  return letters.join("").toLocaleUpperCase();
}

export function PersonAvatar({ person, size = 30 }: { person: { id: string; name: string; color?: string | null }; size?: number }) {
  return (
    <View style={[styles.tile, { width: size, height: size, borderRadius: size / 2, backgroundColor: personColor(person) }]} accessible={false}>
      <Text style={[styles.text, { fontSize: size * 0.4 }]} allowFontScaling={false}>{initials(person.name)}</Text>
    </View>
  );
}

export function AvatarStack({ people, size = 18, max = 3, cutout, moreColor, moreText }: {
  people: { id: string; name: string; color?: string | null }[]; size?: number; max?: number; cutout: ColorValue; moreColor: ColorValue; moreText: ColorValue;
}) {
  const shown = people.length > max ? people.slice(0, max - 1) : people;
  const more = people.length - shown.length;
  const ring = { borderWidth: 1.5, borderColor: cutout, borderRadius: (size + 3) / 2 };
  return (
    <View style={styles.stack} accessible={false}>
      {shown.map((p, i) => <View key={p.id} style={[ring, i ? { marginLeft: -size * 0.35 } : null]}><PersonAvatar person={p} size={size} /></View>)}
      {more ? (
        <View style={[ring, { marginLeft: -size * 0.35 }]}>
          <View style={[styles.tile, { width: size, height: size, borderRadius: size / 2, backgroundColor: moreColor }]}>
            <Text style={[styles.text, { fontSize: size * 0.42, color: moreText }]} allowFontScaling={false}>+{more}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { flexDirection: "row", alignItems: "center" },
  tile: { alignItems: "center", justifyContent: "center" },
  text: { fontFamily: Fonts.rounded, color: "white", fontWeight: "700" },
});
