#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MOBILE = path.resolve(HERE, "../..");
const CONFIG = path.resolve(MOBILE, "../../packages/i18n/i18n.config.ts");
const LIST = path.join(MOBILE, "locales", "languages.json");

export function allLanguages() {
  const codes = JSON.parse(fs.readFileSync(LIST, "utf8"));
  const config = fs.readFileSync(CONFIG, "utf8");
  return codes.map((code) => {
    const line = config.split("\n").find((l) => new RegExp(`code:\\s*"${code}"`).test(l));
    const field = (name) => (line && new RegExp(`${name}:\\s*"([^"]+)"`).exec(line)?.[1]) || null;
    return { code, store: field("appStore") ?? code, locale: field("locale") ?? code };
  });
}

export function languages(spec = "all") {
  const all = allLanguages();
  if (!spec || spec === "all" || spec === true) return all;
  return String(spec).split(",").map((s) => s.trim()).filter(Boolean).map((code) => {
    const hit = all.find((l) => l.code === code);
    if (!hit) throw new Error(`unknown language "${code}" — the app has ${all.map((l) => l.code).join(", ")}`);
    return hit;
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    for (const l of languages(process.argv[2])) console.log(`${l.code} ${l.store} ${l.locale}`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
