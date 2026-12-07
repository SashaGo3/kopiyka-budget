import { StyleSheet, Text, View } from "react-native";
import { SymbolView } from "expo-symbols";
import { C, Fonts, R, S, themed } from "@/constants/theme";
import { IconButton } from "@/kit/IconButton";
import { Raised } from "@/kit/Raised";
import type { Period } from "@/lib/period";
import { t } from "@/i18n";

export function PeriodPill({ period, onPrev, onNext, onReset, onPick, disabled }: { period: Period; onPrev?: () => void; onNext?: () => void; onReset?: () => void; onPick?: () => void; disabled?: boolean }) {
  const arrow = (dir: "left" | "right", onPress: () => void) => (
    <IconButton icon={dir === "left" ? "chevron.left" : "chevron.right"} size={38} disabled={disabled} onPress={onPress}
      label={dir === "left" ? t("period.pill.previous") : t("period.pill.next")} />
  );
  const arrows = !!(onPrev && onNext);
  return (
    <View style={[styles.row, disabled && { opacity: 0.4 }]} accessibilityLabel={period.subtitle ? t("period.pill.labelRange", { title: period.title, range: period.subtitle }) : t("period.pill.label", { title: period.title })}>
      {onPrev ? arrow("left", onPrev) : null}
      <Raised size="control" onPress={onPick} onLongPress={onReset} disabled={disabled} radius={R.pill} haptic="light" style={[styles.pill, styles.outline]}
        accessibilityRole="button" accessibilityLabel={t("period.pill.choose", { title: period.title })} accessibilityHint={t("period.pill.chooseHint")}>
        <View style={{ alignItems: "center" }}>
          <Text style={styles.title} maxFontSizeMultiplier={1.3}>{period.title}</Text>
          {period.subtitle ? <Text style={styles.sub} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.3}>{period.subtitle}</Text> : null}
        </View>
        {arrows ? null : <SymbolView name="chevron.down" size={10} tintColor={C.tertiary} />}
      </Raised>
      {onNext ? arrow("right", onNext) : null}
    </View>
  );
}

export const periodBar = { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: S.sm, paddingHorizontal: S.lg, paddingTop: S.md } as const;

const styles = themed(() => StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1, paddingRight: 3, paddingBottom: 4 },
  pill: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: R.pill, paddingHorizontal: 14, minHeight: 38, paddingVertical: 3, maxWidth: 200, flexShrink: 1 },
  outline: { borderWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  title: { fontSize: 15, fontFamily: Fonts.rounded, fontWeight: "800", color: C.label },
  sub: { fontSize: 11, color: C.secondary, marginTop: -1 },
}));
