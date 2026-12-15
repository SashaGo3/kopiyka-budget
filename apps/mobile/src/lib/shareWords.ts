import { SELF, formatMinor, type BillPart, type Person, type ShareWords } from "@kopiyka/core";
import { fullDayLabel } from "@/lib/dates";
import { t } from "@/i18n";

export function shareWords(people: ReadonlyMap<string, Pick<Person, "name">>): ShareWords {
  return {
    name: (who) => (who === SELF ? t("people.split.youName") : people.get(who)?.name ?? "?"),
    money: (minor, currency) => `${formatMinor(minor, currency)} ${currency}`,
    day: (day) => fullDayLabel(day),
    paidBy: (name) => t("people.share.paidBy", { name }),
    total: (amount) => t("people.share.total", { amount }),
    shared: t("people.share.shared"),
    settled: t("people.share.settled"),
    pays: (debtor, creditor, amount) => t("people.share.pays", { debtor, creditor, amount }),
  };
}

export function partStatus(p: BillPart, payer: string, currency: string): string | null {
  if (p.who === payer) return null;
  if (p.open_minor === 0) return t("people.share.settled");
  if (p.open_minor < p.amount_minor) return t("people.share.paidSome", { paid: formatMinor(p.amount_minor - p.open_minor, currency), amount: formatMinor(p.amount_minor, currency) });
  return null;
}
