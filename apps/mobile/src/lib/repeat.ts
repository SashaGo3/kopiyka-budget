import type { Frequency } from "@kopiyka/core";
import { t } from "@/i18n";

const PRESETS: { freq: Frequency; interval: number }[] = [
  { freq: "daily", interval: 1 },
  { freq: "weekly", interval: 1 },
  { freq: "weekly", interval: 2 },
  { freq: "monthly", interval: 1 },
  { freq: "monthly", interval: 2 },
  { freq: "monthly", interval: 3 },
  { freq: "monthly", interval: 6 },
  { freq: "yearly", interval: 1 },
];

export function repeats(): { value: string; label: string; freq: Frequency; interval: number }[] {
  return PRESETS.map((p) => ({ value: repeatValue(p.freq, p.interval), label: repeatLabel(p.freq, p.interval), ...p }));
}

export const CUSTOM = "custom";

export function repeatOptions(): { value: string; label: string; subtitle?: string }[] {
  return [...repeats().map(({ value, label }) => ({ value, label })), { value: CUSTOM, label: t("recurring.repeat.custom"), subtitle: t("recurring.repeat.customSubtitle") }];
}

const UNITS: Frequency[] = ["daily", "weekly", "monthly", "yearly"];

export function repeatUnits(): { value: Frequency; label: string }[] {
  return UNITS.map((value) => ({ value, label: t(`recurring.repeat.unit.${value}`) }));
}

export function repeatCountTitle(freq: Frequency): string {
  return t(`recurring.repeat.howMany.${freq}`);
}

export function repeatCounts(freq: Frequency): { value: string; label: string }[] {
  const max = freq === "daily" ? 30 : freq === "weekly" ? 12 : freq === "monthly" ? 24 : 10;
  return Array.from({ length: max }, (_, i) => ({ value: String(i + 1), label: repeatLabel(freq, i + 1) }));
}

export function repeatValue(freq: Frequency, interval: number): string {
  return `${freq}/${interval}`;
}

export function parseRepeat(value: string): { freq: Frequency; interval: number } | null {
  const [f, i] = value.split("/");
  const unit = UNITS.find((u) => u === f);
  const n = Number(i);
  return unit && Number.isFinite(n) && n > 0 ? { freq: unit, interval: n } : null;
}

export function repeatLabel(freq: Frequency, interval: number): string {
  switch (freq) {
    case "daily": return t("recurring.repeat.every.daily", { count: interval });
    case "weekly": return t("recurring.repeat.every.weekly", { count: interval });
    case "monthly": return t("recurring.repeat.every.monthly", { count: interval });
    case "yearly": return t("recurring.repeat.every.yearly", { count: interval });
    default: return `${interval} × ${String(freq)}`;
  }
}
