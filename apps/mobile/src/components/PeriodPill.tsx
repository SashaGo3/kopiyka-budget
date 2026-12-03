import { StyleSheet, Text, View } from "react-native";
import { SymbolView } from "expo-symbols";
import { C, Fonts, R, themed } from "@/constants/theme";
import { IconButton } from "@/kit/IconButton";
import { Raised } from "@/kit/Raised";
import type { Period } from "@/lib/period";
import { t } from "@/i18n";

/**
 * "Aug 2026" with "15 Aug – 14 Sep" underneath when periods start mid-month. Tap opens the month
 * picker, long-press returns to today. Raised like every control (kit/Raised), the arrows round
 * raised buttons of their own.
 *
 * The arrows are buttons of their own, round and a thumb wide, with a gap between them and the
 * month: inside the pill they were small chevrons a few points from the label, and a tap meant for
 * the next month opened the picker as often as not. Leave `onPrev`/`onNext` out for a pill that only
 * picks (Insights, where stepping month by month is not what the screen is for).
 */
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

const styles = themed(() => StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1, paddingRight: 3, paddingBottom: 4 },
  pill: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: R.pill, paddingHorizontal: 14, minHeight: 38, paddingVertical: 3, maxWidth: 200, flexShrink: 1 },
  outline: { borderWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  title: { fontSize: 15, fontFamily: Fonts.rounded, fontWeight: "800", color: C.label },
  sub: { fontSize: 11, color: C.secondary, marginTop: -1 },
}));
