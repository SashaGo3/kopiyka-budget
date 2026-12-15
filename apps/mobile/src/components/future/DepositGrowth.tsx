import { useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { addPeriod, afterTax, currencyDecimals, depositMonthsLeft, depositPath, depositStats, formatMinor, numberFormat, type DepositTerms } from "@kopiyka/core";
import { Card, Chip, ChipRow, Footnote, SectionHeader } from "@/components/ui";
import { Legend, LineChart } from "@/components/FutureChart";
import { Slider } from "@/kit/Slider";
import { humanDayTime, todayLocal } from "@/lib/dates";
import { C, Fonts, R, S, Type, textDepth, themed } from "@/constants/theme";
import { t } from "@/i18n";

export function DepositGrowth({ balance, currency, terms }: { balance: number; currency: string; terms: DepositTerms }) {
  const today = todayLocal();
  const termMonths = depositMonthsLeft(terms, today);
  const start = { months: termMonths ?? 12, rate: terms.rate_pct, monthly: 0, compound: false, tax: 0 };
  const [months, setMonths] = useState(start.months);
  const [rate, setRate] = useState(start.rate);
  const [monthly, setMonthly] = useState(start.monthly);
  const [compound, setCompound] = useState(start.compound);
  const [tax, setTax] = useState(start.tax);
  const unit = 10 ** currencyDecimals(currency);
  const topMax = Math.max(5000, Math.ceil((balance / unit) * 0.2 / 1000) * 1000);
  const maxMonths = Math.max(120, termMonths ?? 0);
  const rateMax = Math.max(15, Math.ceil(terms.rate_pct * 2));
  const path = useMemo(() => depositPath({ balance_minor: balance, rate_pct: rate, months, monthly_minor: monthly * unit, compound }), [balance, rate, months, monthly, unit, compound]);
  const stats = useMemo(() => depositStats(balance, rate, compound), [balance, rate, compound]);
  const money = (m: number) => `${formatMinor(m, currency)} ${currency}`;
  const when = (i: number) => humanDayTime(addPeriod(today, "monthly", i), null, undefined, true);
  const dec = (v: number, places = 1) => String(Number(v.toFixed(places))).replace(".", numberFormat().decimal);
  const pct = (v: number) => `${dec(v, v < 10 ? 2 : 1)} %`;
  const span = (m: number) => (m % 12 === 0 ? t("account.growth.years", { count: m / 12 }) : t("account.growth.months", { count: m }));
  const kept = afterTax(path.interest_minor, tax);
  const end = path.values[path.values.length - 1]! - (path.interest_minor - kept);
  const changed = months !== start.months || rate !== start.rate || monthly !== start.monthly || compound !== start.compound || tax !== start.tax;
  const reset = () => { setMonths(start.months); setRate(start.rate); setMonthly(start.monthly); setCompound(start.compound); setTax(start.tax); };

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
      <View style={styles.hero} accessible accessibilityLabel={`${t("account.growth.after", { span: span(months), day: when(months) })}, ${money(end)}`}>
        <Text style={styles.label}>{t("account.growth.after", { span: span(months), day: when(months) })}</Text>
        <Text style={styles.big} adjustsFontSizeToFit minimumFontScale={0.5} numberOfLines={1} maxFontSizeMultiplier={1.4}>{money(end)}</Text>
        <Text style={styles.gain}>+{money(kept)}{tax ? ` · ${t("account.growth.afterTax", { pct: pct(tax) })}` : ""}</Text>
      </View>

      <View style={styles.tiles}>
        <Tile label={t("account.growth.perDay")} value={money(stats.per_day_minor)} />
        <Tile label={t("account.growth.perMonthNow")} value={money(stats.per_month_minor)} />
        <Tile label={t("account.growth.yield")} value={pct(stats.yearly_pct)} />
        <Tile label={t("account.growth.doubles")} value={stats.double_years === null ? "—" : t("account.growth.inYears", { n: dec(stats.double_years) })} />
      </View>

      <Card>
        <View style={styles.chart}>
          <LineChart currency={currency} height={180}
            series={[
              { key: "value", color: C.green, values: path.values, fill: true },
              { key: "paid", color: C.secondary, values: path.paid, dashed: true, width: 1.5 },
            ]}
            startLabel={t("account.growth.now")} endLabel={when(months)}
            describe={(i) => t("account.growth.point", { day: when(i), amount: money(path.values[i] ?? 0), interest: money((path.values[i] ?? 0) - (path.paid[i] ?? 0)) })}
            legend={<Legend items={[{ color: C.green, label: t("account.growth.withInterest") }, { color: C.secondary, label: t("account.growth.paidIn"), dashed: true }]} />} />
        </View>
      </Card>
      <Footnote>{t("account.growth.scrub")}</Footnote>

      <SectionHeader>{t("account.growth.tryTitle")}</SectionHeader>
      <Card>
        <SliderRow first label={t("account.growth.time")} value={months} min={1} max={maxMonths} step={1} format={span} onChange={setMonths} />
        <SliderRow label={t("account.growth.rate")} value={rate} min={0} max={rateMax} step={0.1} format={pct} onChange={setRate} />
        <SliderRow label={t("account.growth.topUp")} value={monthly} min={0} max={topMax} step={topMax / 100}
          format={(v) => (v ? t("account.growth.perMonth", { amount: money(v * unit) }) : t("account.growth.noTopUp"))} onChange={setMonthly} />
        <SliderRow label={t("account.growth.tax")} value={tax} min={0} max={40} step={1} format={(v) => (v ? pct(v) : t("account.growth.noTopUp"))} onChange={setTax} />
        <View style={styles.chips}>
          <ChipRow>
            <Chip label={t("account.growth.compound")} active={compound} onPress={() => setCompound(!compound)} />
            {termMonths && months !== termMonths ? <Chip label={t("account.growth.toTerm")} icon="calendar" onPress={() => setMonths(termMonths)} /> : null}
            {changed ? <Chip label={t("account.growth.reset")} icon="arrow.uturn.backward" onPress={reset} /> : null}
          </ChipRow>
        </View>
      </Card>
      <Footnote>{t("account.growth.whatIf")}</Footnote>
    </ScrollView>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.tile} accessible accessibilityLabel={`${label}, ${value}`}>
      <Text style={styles.tileLabel}>{label}</Text>
      <Text style={styles.tileValue} adjustsFontSizeToFit minimumFontScale={0.6} numberOfLines={1} maxFontSizeMultiplier={1.4}>{value}</Text>
    </View>
  );
}

function SliderRow({ label, value, min, max, step, format, onChange, first }: {
  label: string; value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void; first?: boolean;
}) {
  return (
    <View style={[styles.slider, !first && styles.divider]}>
      <View style={styles.sliderTop}>
        <Text style={styles.sliderLabel}>{label}</Text>
        <Text style={styles.sliderValue}>{format(value)}</Text>
      </View>
      <Slider value={value} min={min} max={max} step={step} onChange={onChange} accessibilityLabel={label} accessibilityValueText={format(value)} />
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  content: { paddingBottom: S.xxl },
  hero: { paddingHorizontal: S.xl, paddingTop: S.lg, paddingBottom: S.md, gap: S.xs },
  label: { ...Type.footnote, color: C.secondary },
  big: { fontFamily: Fonts.rounded, fontSize: 40, fontWeight: "700", color: C.label, fontVariant: ["tabular-nums"], ...textDepth("hero") },
  gain: { ...Type.callout, color: C.green, fontVariant: ["tabular-nums"] },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: S.sm, paddingHorizontal: S.lg, marginBottom: S.lg },
  tile: { flexGrow: 1, flexBasis: "45%", minHeight: 64, padding: S.md, borderRadius: R.card, backgroundColor: C.card, gap: 2 },
  tileLabel: { ...Type.caption, color: C.secondary, textTransform: "uppercase", letterSpacing: 0.4 },
  tileValue: { ...Type.title3, fontFamily: Fonts.rounded, color: C.label, fontVariant: ["tabular-nums"] },
  chart: { padding: S.lg },
  slider: { paddingHorizontal: S.lg, paddingTop: S.md, paddingBottom: S.sm },
  sliderTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: S.md },
  sliderLabel: { ...Type.body, color: C.label, flex: 1 },
  sliderValue: { ...Type.callout, fontFamily: Fonts.rounded, color: C.tint, fontVariant: ["tabular-nums"] },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  chips: { padding: S.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
}));
