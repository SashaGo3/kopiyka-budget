import { useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { addPeriod, currencyDecimals, depositMonthsLeft, depositPath, formatMinor, numberFormat, type DepositTerms } from "@kopiyka/core";
import { Card, Chip, ChipRow, SectionHeader } from "@/components/ui";
import { Legend, LineChart } from "@/components/FutureChart";
import { Slider } from "@/kit/Slider";
import { humanDayTime, todayLocal } from "@/lib/dates";
import { C, Fonts, S, Type, themed } from "@/constants/theme";
import { t } from "@/i18n";

export function DepositGrowth({ balance, currency, terms }: { balance: number; currency: string; terms: DepositTerms }) {
  const today = todayLocal();
  const termMonths = depositMonthsLeft(terms, today);
  const [months, setMonths] = useState(termMonths ?? 12);
  const [rate, setRate] = useState(terms.rate_pct);
  const [monthly, setMonthly] = useState(0);
  const [compound, setCompound] = useState(false);
  const unit = 10 ** currencyDecimals(currency);
  const topMax = Math.max(5000, Math.ceil((balance / unit) * 0.2 / 1000) * 1000);
  const maxMonths = Math.max(120, termMonths ?? 0);
  const rateMax = Math.max(15, Math.ceil(terms.rate_pct * 2));
  const path = useMemo(() => depositPath({ balance_minor: balance, rate_pct: rate, months, monthly_minor: monthly * unit, compound }), [balance, rate, months, monthly, unit, compound]);
  const money = (m: number) => `${formatMinor(m, currency)} ${currency}`;
  const when = (i: number) => humanDayTime(addPeriod(today, "monthly", i), null, undefined, true);
  const pct = (v: number) => `${String(Number(v.toFixed(1))).replace(".", numberFormat().decimal)} %`;
  const span = (m: number) => (m % 12 === 0 ? t("account.growth.years", { count: m / 12 }) : t("account.growth.months", { count: m }));
  const end = path.values[path.values.length - 1]!;
  const changed = rate !== terms.rate_pct || monthly > 0 || compound || months !== (termMonths ?? 12);

  return (
    <View>
      <SectionHeader>{t("account.growth.title")}</SectionHeader>
      <Card>
        <View style={styles.top}>
          <Text style={styles.label}>{t("account.growth.after", { span: span(months), day: when(months) })}</Text>
          <Text style={styles.big}>{money(end)}</Text>
          <Text style={styles.gain}>{t("account.growth.interest", { amount: money(path.interest_minor) })}</Text>
          <LineChart currency={currency} height={120}
            series={[
              { key: "value", color: C.green, values: path.values, fill: true },
              { key: "paid", color: C.secondary, values: path.paid, dashed: true, width: 1.5 },
            ]}
            startLabel={t("account.growth.now")} endLabel={when(months)}
            describe={(i) => t("account.growth.point", { day: when(i), amount: money(path.values[i] ?? 0), interest: money((path.values[i] ?? 0) - (path.paid[i] ?? 0)) })}
            legend={<Legend items={[{ color: C.green, label: t("account.growth.withInterest") }, { color: C.secondary, label: t("account.growth.paidIn"), dashed: true }]} />} />
        </View>
        <SliderRow label={t("account.growth.time")} value={months} min={1} max={maxMonths} step={1} format={span} onChange={setMonths} />
        <SliderRow label={t("account.growth.rate")} value={rate} min={0} max={rateMax} step={0.1} format={pct} onChange={setRate} />
        <SliderRow label={t("account.growth.topUp")} value={monthly} min={0} max={topMax} step={topMax / 100}
          format={(v) => (v ? t("account.growth.perMonth", { amount: money(v * unit) }) : t("account.growth.noTopUp"))} onChange={setMonthly} />
        <View style={styles.chips}>
          <ChipRow>
            <Chip label={t("account.growth.compound")} active={compound} onPress={() => setCompound(!compound)} />
            {termMonths && months !== termMonths ? <Chip label={t("account.growth.toTerm")} icon="calendar" onPress={() => setMonths(termMonths)} /> : null}
            {changed ? <Chip label={t("account.growth.reset")} icon="arrow.uturn.backward" onPress={() => { setMonths(termMonths ?? 12); setRate(terms.rate_pct); setMonthly(0); setCompound(false); }} /> : null}
          </ChipRow>
        </View>
      </Card>
    </View>
  );
}

function SliderRow({ label, value, min, max, step, format, onChange }: {
  label: string; value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void;
}) {
  return (
    <View style={[styles.slider, styles.divider]}>
      <View style={styles.sliderTop}>
        <Text style={styles.sliderLabel}>{label}</Text>
        <Text style={styles.sliderValue}>{format(value)}</Text>
      </View>
      <Slider value={value} min={min} max={max} step={step} onChange={onChange} accessibilityLabel={label} accessibilityValueText={format(value)} />
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  top: { padding: S.lg, gap: S.xs },
  label: { ...Type.footnote, color: C.secondary },
  big: { fontFamily: Fonts.rounded, fontSize: 26, fontWeight: "700", color: C.label, fontVariant: ["tabular-nums"] },
  gain: { ...Type.footnote, color: C.green, marginBottom: S.sm },
  slider: { paddingHorizontal: S.lg, paddingTop: S.md, paddingBottom: S.sm },
  sliderTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: S.md },
  sliderLabel: { ...Type.body, color: C.label, flex: 1 },
  sliderValue: { ...Type.callout, fontFamily: Fonts.rounded, color: C.tint, fontVariant: ["tabular-nums"] },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  chips: { padding: S.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
}));
