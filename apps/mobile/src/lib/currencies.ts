import { currencyForCountry, currencyForLocale } from "@kopiyka/core";
import { deviceLocales } from "./device";
import { t } from "@/i18n";

export interface CurrencyInfo { code: string; name: string; symbol: string }

export const CURRENCY_LIST: CurrencyInfo[] = [
  { code: "PLN", name: "Polish złoty", symbol: "zł" },
  { code: "EUR", name: "Euro", symbol: "€" },
  { code: "USD", name: "US dollar", symbol: "$" },
  { code: "UAH", name: "Ukrainian hryvnia", symbol: "₴" },
  { code: "GBP", name: "British pound", symbol: "£" },
  { code: "CHF", name: "Swiss franc", symbol: "CHF" },
  { code: "CZK", name: "Czech koruna", symbol: "Kč" },
  { code: "SEK", name: "Swedish krona", symbol: "kr" },
  { code: "NOK", name: "Norwegian krone", symbol: "kr" },
  { code: "DKK", name: "Danish krone", symbol: "kr" },
  { code: "HUF", name: "Hungarian forint", symbol: "Ft" },
  { code: "RON", name: "Romanian leu", symbol: "lei" },
  { code: "BGN", name: "Bulgarian lev", symbol: "лв" },
  { code: "TRY", name: "Turkish lira", symbol: "₺" },
  { code: "GEL", name: "Georgian lari", symbol: "₾" },
  { code: "MDL", name: "Moldovan leu", symbol: "L" },
  { code: "RSD", name: "Serbian dinar", symbol: "din" },
  { code: "ISK", name: "Icelandic króna", symbol: "kr" },
  { code: "CAD", name: "Canadian dollar", symbol: "$" },
  { code: "AUD", name: "Australian dollar", symbol: "$" },
  { code: "NZD", name: "New Zealand dollar", symbol: "$" },
  { code: "JPY", name: "Japanese yen", symbol: "¥" },
  { code: "CNY", name: "Chinese yuan", symbol: "¥" },
  { code: "KRW", name: "South Korean won", symbol: "₩" },
  { code: "INR", name: "Indian rupee", symbol: "₹" },
  { code: "SGD", name: "Singapore dollar", symbol: "$" },
  { code: "HKD", name: "Hong Kong dollar", symbol: "$" },
  { code: "THB", name: "Thai baht", symbol: "฿" },
  { code: "VND", name: "Vietnamese dong", symbol: "₫" },
  { code: "IDR", name: "Indonesian rupiah", symbol: "Rp" },
  { code: "MYR", name: "Malaysian ringgit", symbol: "RM" },
  { code: "PHP", name: "Philippine peso", symbol: "₱" },
  { code: "AED", name: "UAE dirham", symbol: "د.إ" },
  { code: "SAR", name: "Saudi riyal", symbol: "﷼" },
  { code: "ILS", name: "Israeli new shekel", symbol: "₪" },
  { code: "EGP", name: "Egyptian pound", symbol: "£" },
  { code: "ZAR", name: "South African rand", symbol: "R" },
  { code: "MXN", name: "Mexican peso", symbol: "$" },
  { code: "BRL", name: "Brazilian real", symbol: "R$" },
  { code: "ARS", name: "Argentine peso", symbol: "$" },
  { code: "CLP", name: "Chilean peso", symbol: "$" },
  { code: "COP", name: "Colombian peso", symbol: "$" },
  { code: "KZT", name: "Kazakhstani tenge", symbol: "₸" },
  { code: "KGS", name: "Kyrgyzstani som", symbol: "сом" },
  { code: "AMD", name: "Armenian dram", symbol: "֏" },
  { code: "AZN", name: "Azerbaijani manat", symbol: "₼" },
];

const CODES = ["pln", "eur", "usd", "uah", "gbp", "chf", "czk", "sek", "nok", "dkk", "huf", "ron", "bgn", "try", "gel", "mdl", "rsd", "isk", "cad", "aud", "nzd", "jpy", "cny", "krw", "inr", "sgd", "hkd", "thb", "vnd", "idr", "myr", "php", "aed", "sar", "ils", "egp", "zar", "mxn", "brl", "ars", "clp", "cop", "kzt", "amd", "azn"] as const;
type Code = (typeof CODES)[number];

export function currencyName(code: string): string {
  const k = code.toLowerCase();
  if ((CODES as readonly string[]).includes(k)) return t(`pick.currency.names.${k as Code}`);
  return CURRENCY_LIST.find((c) => c.code === code)?.name ?? code;
}

export function isKnownCurrency(code: string): boolean { return CURRENCY_LIST.some((c) => c.code === code); }

export function suggestedCurrency(country?: string | null): string {
  if (country) { const c = currencyForCountry(country); if (isKnownCurrency(c)) return c; }
  const d = deviceLocales();
  if (d.currency && isKnownCurrency(d.currency)) return d.currency;
  const byRegion = d.region ? currencyForCountry(d.region) : currencyForLocale(d.locale);
  return isKnownCurrency(byRegion) ? byRegion : "EUR";
}
