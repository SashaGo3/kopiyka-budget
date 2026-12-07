import { Image, Text, View, type ColorValue } from "react-native";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { createNanoIconSet } from "react-native-nano-icons";
import glyphMap from "../../assets/icons/nanoicons/kp-logos.glyphmap.json";
import { iconFor, parsePaymentIcon, type Logo } from "@kopiyka/core";
import { CategoryIcon } from "@/components/ui";
import { C, userTone } from "@/constants/theme";

const Mark = createNanoIconSet(glyphMap);

function inkOn(hex: string): string {
  const n = parseInt(hex, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 165 ? "#000000" : "#FFFFFF";
}

export function LogoTile({ logo, size }: { logo: Logo; size: number }) {
  const glyph = size * 0.6;
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.28, backgroundColor: `#${logo.hex}`, alignItems: "center", justifyContent: "center" }}>
      <Mark name={logo.slug as keyof typeof glyphMap.i} size={glyph} color={inkOn(logo.hex)} allowFontScaling={false} accessible={false} />
    </View>
  );
}

export function PaymentIcon({ icon, category, size = 24, cutout = C.card, bare }: {
  icon: string | null | undefined;
  category?: { name: string; icon?: string | null; color?: string | null } | null;
  size?: number;
  cutout?: ColorValue;
  bare?: boolean;
}) {
  const own = parsePaymentIcon(icon);
  const badge = Math.round(size * 0.52);
  const cat = category ? iconFor(category.name, { icon: category.icon ?? null, color: category.color ?? null }) : null;
  const main = !own || own.kind === "category"
    ? <CategoryIcon name={category?.name ?? "?"} icon={category?.icon} color={category?.color} size={size} />
    : own.kind === "logo" ? <LogoTile logo={own.logo} size={size} />
    : own.kind === "img" ? <Image source={{ uri: own.uri }} style={{ width: size, height: size, borderRadius: size * 0.28 }} />
    : own.kind === "emoji"
      ? <View style={{ width: size, height: size, borderRadius: size * 0.28, backgroundColor: C.fill, alignItems: "center", justifyContent: "center" }}><Text style={{ fontSize: size * 0.62 }} allowFontScaling={false}>{own.emoji}</Text></View>
      : <View style={{ width: size, height: size, borderRadius: size * 0.28, backgroundColor: userTone(cat?.color ?? "#8E8E93").tile, alignItems: "center", justifyContent: "center" }}><SymbolView name={own.name as SFSymbol} size={size * 0.55} tintColor={cat ? userTone(cat.color).ink : C.secondary} /></View>;
  const showCategory = !!own && own.kind !== "category" && !!cat;
  if (bare) return <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">{main}</View>;
  return (
    <View style={{ width: size + badge * 0.3, height: size + badge * 0.3 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {main}
      <View style={{ position: "absolute", right: 0, bottom: 0, width: badge, height: badge, borderRadius: badge * 0.32, borderWidth: 1.5, borderColor: cutout,
        backgroundColor: showCategory ? undefined : C.fill, alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
        {showCategory
          ? <View style={{ width: "100%", height: "100%", backgroundColor: C.card, alignItems: "center", justifyContent: "center" }}>
              <View style={{ position: "absolute", inset: 0, backgroundColor: userTone(cat!.color).tile }} />
              <SymbolView name={cat!.icon as SFSymbol} size={badge * 0.6} tintColor={userTone(cat!.color).ink} />
            </View>
          : <SymbolView name="repeat" size={badge * 0.55} tintColor={C.secondary} />}
      </View>
    </View>
  );
}
