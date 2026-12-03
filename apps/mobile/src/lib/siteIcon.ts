import { shrinkIcon } from "@/lib/iconImage";

const MAX_ICON_BYTES = 512 * 1024;
const MAX_PAGE_BYTES = 2 * 1024 * 1024;
const TIMEOUT_MS = 8000;
const MAX_TRIES = 4;
const RESERVED_TLD = new Set(["local", "localhost", "lan", "home", "internal", "intranet", "corp", "private", "arpa", "test", "invalid", "example", "onion", "localdomain", "domain", "router"]);

const SECOND_LEVEL = new Set(["com", "co", "org", "net", "gov", "edu", "ac", "biz", "info", "in", "kiev", "kyiv"]);

export function domainsIn(...texts: (string | null | undefined)[]): string[] {
  const out: string[] = [];
  for (const text of texts) {
    for (const m of (text ?? "").toLowerCase().matchAll(/(?:https?:\/\/)?((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,12})(?=$|[\s/:?#),;*])/g)) {
      const host = m[1]!.replace(/^www\./, "");
      if (!isPublicHost(host)) continue;
      const labels = host.split(".");
      const depth = labels.length >= 3 && SECOND_LEVEL.has(labels[labels.length - 2]!) ? 3 : 2;
      const root = labels.slice(-depth).join(".");
      for (const d of [root, host]) if (!out.includes(d)) out.push(d);
    }
  }
  return out;
}

export function domainOf(text: string): string | null {
  return /\s/.test(text.trim()) ? null : domainsIn(text)[0] ?? null;
}

export function isPublicHost(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  if (!h || h.includes(":") || /^\d+(\.\d+){3}$/.test(h) || /^\[/.test(h)) return false;
  const labels = h.split(".");
  return labels.length >= 2 && /^[a-z]{2,24}$/.test(labels[labels.length - 1]!) && !RESERVED_TLD.has(labels[labels.length - 1]!);
}

function safeUrl(url: string): string | null {
  const m = /^https:\/\/([^/:?#]+)(?::\d+)?(?:[/?#]|$)/i.exec(url);
  return m && isPublicHost(m[1]!) ? url : null;
}

async function get(url: string, maxBytes: number): Promise<{ url: string; type: string; bytes: Uint8Array } | null> {
  if (!safeUrl(url)) return null;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { credentials: "omit", signal: abort.signal });
    if (!res.ok || (res.url && !safeUrl(res.url))) return null;
    if (Number(res.headers.get("content-length") ?? 0) > maxBytes) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (!bytes.length || bytes.length > maxBytes) return null;
    return { url: res.url || url, type: (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase(), bytes };
  } catch { return null; }
  finally { clearTimeout(timer); }
}

function sniff(b: Uint8Array): string | null {
  const at = (i: number, ...xs: number[]) => xs.every((x, k) => b[i + k] === x);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x00, 0x00, 0x01, 0x00)) return "image/x-icon";
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return "image/gif";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  return null;
}

function latin1(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return s;
}

function resolve(href: string, base: string): string {
  if (/^https?:\/\//i.test(href)) return href;
  const origin = /^(https?:\/\/[^/]+)/i.exec(base)?.[1] ?? base;
  if (href.startsWith("//")) return `https:${href}`;
  if (href.startsWith("/")) return origin + href;
  return base.replace(/[^/]*([?#].*)?$/, "") + href;
}

function declared(html: string, base: string): string[] {
  const found: { url: string; score: number }[] = [];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    const rel = /\brel\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase() ?? "";
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (!href || !/\bicon\b|apple-touch-icon/.test(rel) || rel.includes("mask-icon") || /\.svg(\?|$)/i.test(href)) continue;
    const size = Number(/\bsizes\s*=\s*["'](\d+)x\d+/i.exec(tag)?.[1] ?? 0);
    found.push({ url: resolve(href.replace(/&amp;/g, "&"), base), score: (rel.includes("apple-touch-icon") ? 1000 : 0) + (size || 16) });
  }
  return found.sort((a, b) => b.score - a.score).map((f) => f.url);
}

async function asDataUri(url: string): Promise<string | null> {
  const got = await get(url, MAX_ICON_BYTES);
  const mime = got ? sniff(got.bytes) : null;
  if (!got || !mime) return null;
  try {
    const bin = latin1(got.bytes);
    return await shrinkIcon(`data:${mime};base64,${btoa(bin)}`, true);
  } catch { return null; }
}

export async function siteIcon(domain: string): Promise<string | null> {
  if (!isPublicHost(domain)) return null;
  const home = `https://${domain}/`;
  const page = await get(home, MAX_PAGE_BYTES);
  const base = page?.url ?? home;
  const html = page && page.type.includes("html") ? latin1(page.bytes.subarray(0, 300_000)) : "";
  const origin = /^(https:\/\/[^/]+)/i.exec(base)?.[1] ?? `https://${domain}`;
  const tries = [...declared(html, base), `${origin}/apple-touch-icon.png`, `${origin}/favicon.ico`].filter((u) => safeUrl(u));
  for (const url of [...new Set(tries)].slice(0, MAX_TRIES)) {
    const uri = await asDataUri(url);
    if (uri) return uri;
  }
  return null;
}
