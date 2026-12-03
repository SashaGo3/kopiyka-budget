import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { activeTrip, daysBetween, defaultTripEnd, formatMinor, getRow, save, tripKind, type Budget } from "@kopiyka/core";
import { db } from "@/db";
import { mutate } from "@/store";
import { ConfirmBar } from "@/components/Keypad";
import { RangeCalendar } from "@/components/RangeCalendar";
import { Chip, ChipRow, SheetFrame, Subtle, Title } from "@/components/ui";
import { C, S, themed } from "@/constants/theme";
import { humanDayTime, todayLocal } from "@/lib/dates";
import { useDirty, useDiscardGuard } from "@/lib/discard";
import { resolvePick } from "@/store/pick";
import { prevDay } from "@/lib/filters";
import { t } from "@/i18n";

export default function TravelDates() {
  const p = useLocalSearchParams<{ key?: string; name?: string; currency?: string; amount?: string; budget?: string; past?: string; kind?: string }>();
  const today = todayLocal();
  const editing = p.budget ? getRow(db, "budgets", p.budget) ?? null : null;
  const kind = tripKind(editing ?? { kind: p.kind });
  const onlyOver = p.past === "1" && !editing;
  const yesterday = prevDay(today);
  const otherRunning = !!editing?.ended && !!activeTrip(db);
  const maxDay = onlyOver ? yesterday : otherRunning ? today : undefined;
  const past = onlyOver || !!editing?.ended;
  const first = onlyOver ? yesterday : today;
  const [start, setStart] = useState(editing?.starts ?? first);
  const [end, setEnd] = useState<string | null>(editing ? editing.ended ?? editing.ends ?? editing.starts : defaultTripEnd(first));
  const [jump, setJump] = useState(0);
  const exit = useDiscardGuard(useDirty([start, end]) && !!editing);
  const days = end ? daysBetween(start, end) + 1 : null;
  const amount = Number(p.amount) || 0;
  const pick = (s: string, e: string | null) => {
    if (kind === "event" && e === null) {
      if (end === start && s > start && (!maxDay || s <= maxDay)) { setEnd(s); return; }
      setStart(s); setEnd(s); return;
    }
    setStart(s); setEnd(e);
  };
  const currency = p.currency ?? "EUR";

  const confirm = () => {
    if (!end) return;
    if (editing) {
      const reopen = !!editing.ended && !otherRunning && end > editing.ended && end >= today;
      mutate((d) => save(d, "budgets", { ...editing, starts: start, ends: end, ...(editing.ended ? { ended: reopen ? null : end } : {}) } as Budget));
      exit(() => router.back());
      return;
    }
    exit(() => resolvePick(p.key ?? "", { start, end }));
  };

  return (
    <SheetFrame
      top={
        <View style={styles.top}>
          <Title>{editing ? t("travel.dates.title", { kind }) : p.name ? (past ? t("travel.dates.whenWasName", { name: p.name }) : t("travel.dates.whenIsName", { name: p.name })) : past ? t("travel.dates.whenWas") : t("travel.dates.whenIs")}</Title>
          <Subtle>{end ? t("travel.dates.span", { from: humanDayTime(start), to: humanDayTime(end), count: days ?? 0 }) : t("travel.dates.tapLast")}</Subtle>
        </View>
      }
      bottom={
        <>
          {onlyOver ? null : (
            <ChipRow>
              <Chip icon="calendar" label={t("common.today")} active={start === today}
                onPress={() => { setStart(today); setEnd((e) => (e && e >= today ? e : null)); setJump((j) => j + 1); }} />
            </ChipRow>
          )}
          <RangeCalendar key={jump} start={start} end={end} maxStart={maxDay} maxEnd={maxDay} onChange={pick} />
          <Text style={styles.hint}>{[kind === "event" ? t("travel.dates.hintEvent") : t("travel.dates.hintPast"), editing ? null : onlyOver ? t("travel.dates.onlyOver") : t("travel.dates.overOrNot", { kind })].filter(Boolean).join(" ")}</Text>
          <ConfirmBar amount={editing ? (end ? t("travel.days", { count: days ?? 0 }) : t("travel.dates.pickLast")) : `${amount ? `${formatMinor(amount, currency)} ${currency}` : t("travel.start.noLimit")}${days ? ` · ${t("travel.days", { count: days })}` : ""}`}
            label={!end ? t("travel.dates.tapLastCalendar") : editing ? t("travel.dates.save") : end < today ? t("travel.dates.add") : start > today ? t("travel.dates.setUp", { kind }) : t("travel.dates.start", { kind })} onPress={confirm} disabled={!end} />
        </>
      }
    />
  );
}

const styles = themed(() => StyleSheet.create({
  top: { paddingHorizontal: S.xl, paddingTop: S.xl, paddingBottom: S.xs, gap: 4 },
  hint: { fontSize: 13, color: C.tertiary, textAlign: "center", paddingHorizontal: S.xl },
}));
