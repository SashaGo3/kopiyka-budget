import { LOGOS } from "./logos.data";

export interface Logo {
  slug: string;
  title: string;
  hex: string;
  terms: string[];
  weak?: boolean;
}

export { LOGOS };

export type PaymentIcon =
  | { kind: "logo"; logo: Logo }
  | { kind: "img"; uri: string }
  | { kind: "emoji"; emoji: string }
  | { kind: "sf"; name: string }
  | { kind: "category" };

export const MAX_IMG_CHARS = 256 * 1024;

const bySlug = new Map(LOGOS.map((l) => [l.slug, l]));

export function logoBySlug(slug: string): Logo | null { return bySlug.get(slug) ?? null; }

export function normalizeName(s: string): string {
  return s.toLowerCase().replace(/ł/g, "l").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9\u0400-\u04ff]+/g, " ").trim();
}

export function parsePaymentIcon(value: string | null | undefined): PaymentIcon | null {
  if (!value) return null;
  if (value === "category") return { kind: "category" };
  const i = value.indexOf(":");
  if (i < 0) return null;
  const kind = value.slice(0, i), rest = value.slice(i + 1);
  if (!rest) return null;
  if (kind === "logo") { const logo = bySlug.get(rest); return logo ? { kind: "logo", logo } : null; }
  if (kind === "img") return /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(rest) && rest.length <= MAX_IMG_CHARS ? { kind: "img", uri: rest } : null;
  if (kind === "emoji") return { kind: "emoji", emoji: rest };
  if (kind === "sf") return { kind: "sf", name: rest };
  return null;
}

export function guessLogo(...names: (string | null | undefined)[]): Logo | null {
  let best: { logo: Logo; len: number; weak: boolean } | null = null;
  for (const name of names) {
    if (!name) continue;
    const hay = ` ${normalizeName(name)} `;
    if (hay.length <= 2) continue;
    for (const logo of LOGOS) {
      for (const term of logo.terms) {
        if (!term || !hay.includes(` ${term} `)) continue;
        const cand = { logo, len: term.length, weak: !!logo.weak };
        if (!best || (best.weak && !cand.weak) || (best.weak === cand.weak && cand.len > best.len)) best = cand;
      }
    }
  }
  return best?.logo ?? null;
}

export function resolvePaymentIcon(rule: { icon?: string | null; payee?: string | null; match_payee?: string | null }): PaymentIcon {
  const chosen = parsePaymentIcon(rule.icon);
  if (chosen) return chosen;
  const logo = guessLogo(rule.payee, rule.match_payee);
  return logo ? { kind: "logo", logo } : { kind: "category" };
}

export function searchLogos(query: string): Logo[] {
  const q = normalizeName(query);
  if (!q) return [...LOGOS].sort((a, b) => a.title.localeCompare(b.title));
  const starts: Logo[] = [], has: Logo[] = [];
  for (const l of LOGOS) {
    const title = normalizeName(l.title);
    if (title.startsWith(q) || l.slug.startsWith(q.replace(/ /g, ""))) starts.push(l);
    else if (title.includes(q) || l.terms.some((t) => t.includes(q))) has.push(l);
  }
  return [...starts, ...has];
}

export function shownPaymentIcon(rule: { icon?: string | null; payee?: string | null; match_payee?: string | null }): string | null {
  if (parsePaymentIcon(rule.icon)) return rule.icon === "category" ? null : rule.icon!;
  const logo = guessLogo(rule.payee, rule.match_payee);
  return logo ? `logo:${logo.slug}` : null;
}
