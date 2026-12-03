import { config, outputsOf, type Output } from "../../i18n.config";
import type { Locale } from "../load";
import { parse, plainText } from "../parse";

export function emitFlat(locales: Map<string, Locale>, output: Output): Record<string, Record<string, string>> {
  const source = locales.get(config.source)!;
  const keys = [...source.values()].filter((e) => outputsOf(e.namespace).includes(output)).map((e) => e.key).sort();
  const out: Record<string, Record<string, string>> = {};
  for (const { code } of config.languages.filter((l) => locales.has(l.code))) {
    const locale = locales.get(code)!;
    out[code] = Object.fromEntries(keys.map((k) => [k, plainText(parse(locale.get(k)?.message ?? source.get(k)!.message))]));
  }
  return out;
}

export function emitExpo(locales: Map<string, Locale>): Record<string, string> {
  const flat = emitFlat(locales, "expo");
  const files: Record<string, string> = {};
  for (const { code } of config.languages.filter((l) => locales.has(l.code))) {
    const ios: Record<string, string> = {};
    for (const [key, text] of Object.entries(flat[code]!)) {
      const last = key.split(".").pop()!;
      ios[last] = text;
    }
    files[`${code}.json`] = JSON.stringify({ ios }, null, 2) + "\n";
  }
  files["languages.json"] = JSON.stringify(config.languages.map((l) => l.code)) + "\n";
  return files;
}
