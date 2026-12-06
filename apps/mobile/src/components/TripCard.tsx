import { useState } from "react";
import { secretMinor, usePrivate } from "@/lib/privacy";
import { StyleSheet, Text, View } from "react-native";
import { Collapsible } from "@/components/Collapsible";
import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { getRow, tripKind, tripStarted, tripStats, tripTime, type Budget } from "@kopiyka/core";
import { db } from "@/db";
import { useQuery } from "@/store";
import { AmountPill, CategoryIcon, Money, ProgressBar, Tap } from "@/components/ui";
import { Surface } from "@/kit/Surface";
import { ExpandButton } from "@/kit/ExpandButton";
import { C, S, themed, themeHue, themeTone, Fonts } from "@/constants/theme";
import { humanDayTime, todayLocal } from "@/lib/dates";
import { useRates } from "@/lib/rates";
import { catName } from "@/lib/names";
import { eventIcon, tripName } from "@/lib/travel";
import { t } from "@/i18n";
import { freshNonce } from "@/lib/nav";
import { getEventCardOpen, setEventCardOpen } from "@/lib/settings";

export function TripCard({ budget, compact, foldable, onPress, onShow }: { budget: Budget; compact?: boolean; foldable?: boolean; onPress?: () => void; onShow?: (category?: string | null) => void }) {
  usePrivate();
  const currencies = useQuery((d) => d.all<{ c: string }>(`SELECT DISTINCT currency AS c FROM accounts WHERE deleted=0`).map((r) => r.c));
  const { rateFor } = useRates(currencies, budget.currency);
  const today = useQuery(() => todayLocal());
  const [localOpen, setLocalOpen] = useState(false);
  const savedOpen = useQuery(() => getEventCardOpen());
  const open = foldable ? savedOpen : localOpen;
  const setOpen = (next: (v: boolean) => boolean) => (foldable ? setEventCardOpen(next(savedOpen)) : setLocalOpen(next));
  const s = tripStats(db, budget, { rateFor, today });
  const tripTitle = tripName(s);
  const kind = tripKind(budget);
  const look = eventIcon(budget, s.name);
  const ratio = s.limit_minor > 0 ? Math.min(1, s.spent_minor / s.limit_minor) : 0;
  const show = (category?: string | null) => onShow ? onShow(category) : router.push({ pathname: "/search", params: { tag: budget.tag_id ?? "", name: tripTitle, ...(category !== undefined ? { category: category ?? "none" } : {}), from: "0000", nonce: freshNonce() } });
  const cats = new Map(s.by_category.map((c) => [c.category_id, c.category_id ? getRow(db, "categories", c.category_id) : null]));
  const when = s.active && !tripStarted(budget, today) ? t("travel.card.startsOn", { date: humanDayTime(budget.starts, tripTime(budget.start_time)) })
    : s.active
    ? (s.days_left ? t("travel.card.dayOf", { day: s.day, days: s.days }) : t("travel.card.dayPlanned", { day: s.day, date: humanDayTime(budget.ends ?? budget.starts) }))
    : t("travel.card.span", { from: humanDayTime(budget.starts, null, undefined, true), to: humanDayTime(budget.ended ?? budget.ends ?? budget.starts, null, undefined, true), count: s.days });
  const fmt = (m: number) => secretMinor(m, s.currency);
  const over = s.remaining_minor < 0;
  const hero = !s.active || compact ? null
    : !s.limited ? { value: `${fmt(s.spent_minor)} ${s.currency}`, label: t("travel.card.spentSoFar"), short: t("travel.card.spentShort"), color: C.label }
    : over ? { value: `${fmt(-s.remaining_minor)} ${s.currency}`, label: t("travel.card.over"), short: t("travel.card.overShort"), color: C.orange }
    : s.allowance_minor !== null ? { value: `${fmt(s.allowance_minor)} ${s.currency}`, label: s.days_left === 1 ? t("travel.card.leftToday") : t("travel.card.perDayLeft", { count: s.days_left ?? 0 }), short: s.days_left === 1 ? t("travel.card.todayShort") : t("travel.card.aDay"), color: C.label }
    : null;
  const spentShown = !!hero && !s.limited;
  const line = [s.limited ? t("travel.card.spent", { spent: fmt(s.spent_minor), limit: fmt(s.limit_minor), currency: s.currency }) : spentShown ? "" : t("travel.card.spentNoLimit", { spent: fmt(s.spent_minor), currency: s.currency }), s.outside_minor ? t("travel.card.outside", { amount: fmt(s.outside_minor) }) : ""].filter(Boolean).join(" · ");
  const plannedPerDay = Math.round(s.limit_minor / s.days);
  const folded = !!foldable && !open;
  const toggle = () => setOpen((v) => !v);
  const expand = foldable ? <ExpandButton open={open} onPress={toggle} label={open ? t("travel.card.fold") : t("travel.card.unfold")} /> : null;
  if (folded) {
    return (
      <Surface style={[styles.card, styles.foldedCard]}>
        <View style={styles.head}>
          <Tap onPress={onPress ?? (() => show())} style={styles.foldedTap} accessibilityRole="button"
            accessibilityLabel={hero ? `${tripTitle}, ${when}, ${hero.value} ${hero.short}` : `${tripTitle}, ${when}`}>
            <View style={[styles.icon, { backgroundColor: themeHue(look.color) }]}><SymbolView name={look.icon} size={18} tintColor={themeTone(look.color).glyph} /></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{tripTitle}</Text>
              <Text style={styles.sub}>{when}</Text>
            </View>
            {hero ? (
              <View style={styles.mini}>
                <Text style={[styles.miniValue, { color: hero.color }]}>{hero.value}</Text>
                <Text style={styles.sub}>{hero.short}</Text>
              </View>
            ) : s.limited ? <AmountPill secret minor={s.remaining_minor} currency={s.currency} warn /> : <AmountPill secret minor={s.spent_minor} currency={s.currency} neutral />}
          </Tap>
          {expand}
        </View>
      </Surface>
    );
  }
  return (
    <Surface style={[styles.card, compact && styles.compact, !compact && !foldable && s.by_category.length > 0 && styles.folds]}>
      <Tap onPress={onPress ?? (() => show())} style={styles.head} accessibilityRole="button" accessibilityLabel={s.limited ? t("travel.card.label", { kind, name: tripTitle, amount: `${fmt(s.remaining_minor)} ${s.currency}` }) : t("travel.card.labelSpent", { kind, name: tripTitle, amount: `${fmt(s.spent_minor)} ${s.currency}` })}>
        <View style={[styles.icon, { backgroundColor: themeHue(look.color) }]}><SymbolView name={look.icon} size={18} tintColor={themeTone(look.color).glyph} /></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.name}>{tripTitle}</Text>
          <Text style={styles.sub}>{when}</Text>
        </View>
        {hero ? null : s.limited ? <AmountPill secret minor={s.remaining_minor} currency={s.currency} warn /> : <AmountPill secret minor={s.spent_minor} currency={s.currency} neutral />}
        {expand}
      </Tap>
      {hero ? (
        <View style={styles.hero} accessible accessibilityLabel={`${hero.value} ${hero.label}`}>
          <Text style={[styles.heroValue, { color: hero.color }]} numberOfLines={1} adjustsFontSizeToFit>{hero.value}</Text>
          <Text style={styles.heroLabel}>{hero.label}</Text>
        </View>
      ) : null}
      {s.limited ? <ProgressBar ratio={ratio} color={over || ratio > 0.85 ? C.orange : themeHue(look.color)} /> : null}
      {line ? <Text style={styles.sub}>{line}</Text> : null}
      {!compact && !s.active && !s.limited && s.days > 1 ? <Text style={styles.sub}>{t("travel.card.paceOnly", { amount: `${fmt(s.per_day_minor)} ${s.currency}` })}</Text> : null}
      {!compact && !s.active && s.limited ? (
        <View style={styles.verdict}>
          <SymbolView name={s.over ? "exclamationmark.circle.fill" : "party.popper.fill"} size={18} tintColor={s.over ? C.orange : C.green} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.verdictText, { color: s.over ? C.orange : C.green }]}>
              {s.over ? t("travel.card.overPlan", { amount: `${fmt(-s.remaining_minor)} ${s.currency}` }) : s.remaining_minor ? t("travel.card.leftOfPlan", { amount: `${fmt(s.remaining_minor)} ${s.currency}` }) : t("travel.card.exact")}
            </Text>
            {s.days > 1 ? <Text style={styles.sub}>{t("travel.card.pace", { amount: `${fmt(s.per_day_minor)} ${s.currency}`, planned: fmt(plannedPerDay) })}</Text> : null}
          </View>
        </View>
      ) : null}
      {s.unconverted.length ? <Text style={styles.warn}>{t("travel.card.unconverted", { amounts: s.unconverted.map((u) => `${secretMinor(u.minor, u.currency)} ${u.currency}`).join(", ") })}</Text> : null}
      {!compact && !foldable && s.by_category.length ? (
        <Tap onPress={() => setOpen((v) => !v)} style={styles.fold} accessible={false}>
          <Text style={[styles.sub, { flex: 1 }]}>{t("travel.card.byCategory")}</Text>
          <ExpandButton open={open} onPress={() => setOpen((v) => !v)} label={open ? t("travel.card.hideSpent") : t("travel.card.showSpent")} />
        </Tap>
      ) : null}
      {!compact && s.by_category.length ? <Collapsible open={open || !!foldable} lazy>{s.by_category.map((ch) => {
        const c = cats.get(ch.category_id);
        const name = c ? catName(c) : t("budgets.title.uncategorized");
        return (
          <Tap key={ch.category_id ?? "none"} onPress={() => show(ch.category_id)} style={styles.child} accessibilityRole="button" accessibilityLabel={t("travel.card.categoryLabel", { name, trip: tripTitle })}>
            <CategoryIcon name={name} icon={c?.icon} color={c?.color} size={24} />
            <Text style={styles.childName}>{name}</Text>
            {s.spent_minor > 0 ? <Text style={styles.share}>{Math.round((ch.spent_minor / s.spent_minor) * 100)}%</Text> : null}
            <Money secret minor={-ch.spent_minor} currency={s.currency} style={styles.childAmt} />
            <SymbolView name="chevron.right" size={12} tintColor={C.tertiary} />
          </Tap>
        );
      })}</Collapsible> : null}
    </Surface>
  );
}

const styles = themed(() => StyleSheet.create({
  card: { marginHorizontal: S.lg, marginBottom: S.md, padding: S.lg, gap: S.sm },
  compact: { marginBottom: S.xs },
  head: { flexDirection: "row", alignItems: "center", gap: S.sm },
  icon: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  name: { fontFamily: Fonts.rounded, fontSize: 17, fontWeight: "600", color: C.label },
  sub: { fontSize: 13, color: C.secondary },
  warn: { fontSize: 12, color: C.orange },
  hero: { flexDirection: "row", alignItems: "baseline", gap: 8, marginTop: 2 },
  heroValue: { fontFamily: Fonts.rounded, fontSize: 28, fontWeight: "700", fontVariant: ["tabular-nums"], flexShrink: 1 },
  heroLabel: { fontSize: 15, color: C.secondary, flexShrink: 1 },
  folds: { paddingBottom: S.sm },
  foldedCard: { paddingVertical: S.md },
  foldedTap: { flex: 1, flexDirection: "row", alignItems: "center", gap: S.sm },
  mini: { alignItems: "flex-end" },
  miniValue: { fontFamily: Fonts.rounded, fontSize: 17, fontWeight: "700", fontVariant: ["tabular-nums"] },
  fold: { flexDirection: "row", alignItems: "center", gap: S.sm, minHeight: 44, paddingTop: S.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  verdict: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 },
  verdictText: { fontFamily: Fonts.rounded, fontSize: 15, fontWeight: "600" },
  share: { fontSize: 13, color: C.tertiary, fontVariant: ["tabular-nums"] },
  child: { flexDirection: "row", alignItems: "center", gap: S.sm, paddingTop: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator, marginTop: 4 },
  childName: { fontFamily: Fonts.rounded, flex: 1, fontSize: 15, color: C.label },
  childAmt: { fontSize: 15, color: C.secondary },
}));
