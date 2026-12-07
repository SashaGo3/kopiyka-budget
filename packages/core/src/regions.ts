const EURO_AREA = [
  "AT", "BE", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR", "IE", "IT", "LT", "LU", "LV", "MT",
  "NL", "PT", "SI", "SK", "AD", "MC", "SM", "VA", "ME", "XK", "BL", "GF", "GP", "MF", "MQ", "PM",
  "RE", "YT", "AX", "TF",
];

const DOLLAR_AREA = ["US", "EC", "SV", "PA", "TL", "ZW", "PR", "GU", "VI", "AS", "MP", "MH", "FM", "PW", "TC", "VG", "BQ"];

const BY_COUNTRY: Record<string, string> = {
  ...Object.fromEntries(EURO_AREA.map((c) => [c, "EUR"])),
  ...Object.fromEntries(DOLLAR_AREA.map((c) => [c, "USD"])),
  PL: "PLN", UA: "UAH", GB: "GBP", GG: "GBP", JE: "GBP", IM: "GBP",
  CH: "CHF", LI: "CHF", CZ: "CZK", SE: "SEK", NO: "NOK", SJ: "NOK", DK: "DKK", FO: "DKK", GL: "DKK",
  HU: "HUF", RO: "RON", BG: "BGN", TR: "TRY", GE: "GEL", MD: "MDL", RS: "RSD", IS: "ISK",
  CA: "CAD", AU: "AUD", CX: "AUD", CC: "AUD", NF: "AUD", KI: "AUD", NR: "AUD", TV: "AUD",
  NZ: "NZD", CK: "NZD", NU: "NZD", TK: "NZD", PN: "NZD",
  JP: "JPY", CN: "CNY", KR: "KRW", IN: "INR", BT: "INR", SG: "SGD", HK: "HKD", TH: "THB",
  VN: "VND", ID: "IDR", MY: "MYR", PH: "PHP", AE: "AED", SA: "SAR",
  IL: "ILS", PS: "ILS", EG: "EGP", ZA: "ZAR", LS: "ZAR", NA: "ZAR", SZ: "ZAR",
  MX: "MXN", BR: "BRL", AR: "ARS", CL: "CLP", CO: "COP",
  KZ: "KZT", KG: "KGS", AM: "AMD", AZ: "AZN",
};

export function countryCurrency(country: string | null | undefined): string | null {
  return country ? BY_COUNTRY[country.trim().toUpperCase()] ?? null : null;
}

export function currencyForCountry(country: string | null | undefined): string {
  if (!country) return "EUR";
  return BY_COUNTRY[country.trim().toUpperCase()] ?? "EUR";
}

export function currencyForLocale(locale: string | null | undefined): string {
  return currencyForCountry(regionOfLocale(locale));
}

export function regionOfLocale(locale: string | null | undefined): string | null {
  if (!locale) return null;
  const parts = locale.replace(/_/g, "-").split("-");
  if (parts.length === 1) return /^[A-Za-z]{2}$/.test(parts[0]!) && parts[0] === parts[0]!.toUpperCase() ? parts[0]!.toUpperCase() : null;
  for (const p of parts.slice(1)) if (/^[A-Za-z]{2}$/.test(p)) return p.toUpperCase();
  return null;
}
