#!/usr/bin/env node
/* global Buffer */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { languages } from "./langs.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOTS_DIR = path.resolve(HERE, "../../screenshots");
const { THEMES } = await import(pathToFileURL(path.resolve(HERE, "../../../../packages/core/src/themes.ts")).href);
const FRAMES_DIR = path.join(SHOTS_DIR, "frames");

function findBin(name) {
  const candidates = [`/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`];
  for (const c of candidates) if (fs.existsSync(c)) return c;
  try {
    return execFileSync("/usr/bin/which", [name], { encoding: "utf8" }).trim();
  } catch {
    return null;
  }
}
const RSVG = findBin("rsvg-convert");
const MAGICK = findBin("magick");

const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
  const header = fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0];
  console.log(header.replace(/^#!.*\n/, "").replace(/^\/\*\*?\n?/, "").replace(/^ ?\* ?/gm, ""));
  process.exit(0);
}
const flag = (name, fallback) => {
  const i = args.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (i < 0) return fallback;
  const hit = args[i];
  if (hit.includes("=")) return hit.slice(hit.indexOf("=") + 1);
  const next = args[i + 1];
  return next && !next.startsWith("--") ? next : true;
};
const RAW_ROOT = path.resolve(String(flag("raw", path.join(SHOTS_DIR, "raw"))));
const OUT_ROOT = path.resolve(String(flag("out", path.join(SHOTS_DIR, "appstore"))));
const LANGS = languages(flag("lang", "all"));
const I18N_DIR = path.join(SHOTS_DIR, "i18n");
let RAW_DIR = RAW_ROOT;
let OUT_DIR = OUT_ROOT;
const SHOTS_FILE = path.resolve(String(flag("shots", path.join(SHOTS_DIR, "shots.json"))));
const ONLY = flag("only", null);
const ONLY_SET = ONLY && ONLY !== true ? new Set(String(ONLY).split(",").map((s) => s.trim()).filter(Boolean)) : null;
const CONTACT_SHEET = flag("contact-sheet", false);
const KEEP_SVG = flag("keep-svg", false) === true;
const CREATIVE_ONLY = flag("creative-only", false) === true;
const IPAD = flag("no-ipad", false) !== true && !CREATIVE_ONLY;
const BARE = flag("no-bare", false) !== true && !CREATIVE_ONLY;
const CREATIVE = flag("no-creative", false) !== true;
const BARE_PALETTE = typeof flag("bare-palette", null) === "string" ? flag("bare-palette", null) : null;

const IPHONE_SIZES = [
  { dir: "iphone-6.9", w: 1320, h: 2868, label: '6.9" (iPhone 17 Pro Max)' },
  { dir: "iphone-6.3", w: 1206, h: 2622, label: '6.3" (iPhone 17 Pro / 17 / 18 Pro)' },
  { dir: "iphone-6.5", w: 1284, h: 2778, label: '6.5" (iPhone 14 Plus / 11 Pro Max)' },
  { dir: "iphone-6.5-1242", w: 1242, h: 2688, label: '6.5" legacy (iPhone 11 Pro Max / XS Max)' },
];

const IPAD_SIZES = [{ dir: "ipad-13", w: 2064, h: 2752, label: '13" (iPad Pro M4/M5, iPad Air 13")' }];

const DUO_SIZES = [{ dir: "duo", w: 1398, h: 2034, label: 'iPhone Duo, folded (outer display)' }];

const WATCH_SIZES = [
  { w: 422, h: 514, label: "Ultra 3 / 4 (49 mm)" },
  { w: 416, h: 496, label: "Series 10–12 (46 mm)" },
  { w: 410, h: 502, label: "Ultra 2 (49 mm)" },
  { w: 396, h: 484, label: "Series 7–9 (45 mm)" },
  { w: 368, h: 448, label: "Series 4–6 / SE (44 mm)" },
];

const FONT = "-apple-system, 'SF Pro Display', 'Helvetica Neue', Helvetica, Arial, sans-serif";

const PHONE_FRAME = {
  file: "iphone-17-pro-max-silver.png",
  canvas: [1470, 3000],
  body: { x: 21, y: 20, w: 1428, h: 2959 },
  screen: { x: 75, y: 66, w: 1320, h: 2868, r: 185 },
};
const WATCH_FRAME = {
  file: "watch-ultra-3-natural-milanese.png",
  canvas: [600, 960],
  body: { x: 34, y: 17, w: 561, h: 920 },
  screen: { x: 89, y: 223, w: 422, h: 514 },
  case: { y: 135, h: 655 },
};

const IPAD_SCREEN = { w: 2064, h: 2752 };
const IPAD_BEZEL = 0.0392;

const PHONE_BEZEL = 0.0295;
const DEVICE_TOP = 0.268;

const phoneHeightFor = (w) => w * (PHONE_FRAME.body.h / PHONE_FRAME.body.w);
const phoneWidthFor = (h) => h * (PHONE_FRAME.body.w / PHONE_FRAME.body.h);
const IPAD_H_PER_W = (1 - 2 * IPAD_BEZEL) * (IPAD_SCREEN.h / IPAD_SCREEN.w) + 2 * IPAD_BEZEL;
const ipadHeightFor = (w) => w * IPAD_H_PER_W;
const ipadWidthFor = (h) => h / IPAD_H_PER_W;

const BRAND = {
  offwhite: "#F4F4F1",
  warm: "#ECEAE3",
  graphite: "#2B2B2E",
  ink: "#141413",
  gold: "#C8A96A",
  bezel: "#1C1C1E",
  titanium: "#8E8E93",
};

function short(file) {
  const rel = path.relative(process.cwd(), file);
  return rel.length < file.length && !rel.startsWith("../../") ? rel : file;
}

function readPngSize(file) {
  const fd = fs.openSync(file, "r");
  const head = Buffer.alloc(33);
  fs.readSync(fd, head, 0, 33, 0);
  fs.closeSync(fd);
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!head.subarray(0, 8).equals(sig)) throw new Error(`${file} is not a PNG`);
  if (head.subarray(12, 16).toString("ascii") !== "IHDR") throw new Error(`${file}: no IHDR chunk`);
  return { w: head.readUInt32BE(16), h: head.readUInt32BE(20) };
}

const W_REG = { " ": 278, "!": 278, '"': 355, "#": 556, $: 556, "%": 889, "&": 667, "'": 191, "(": 333, ")": 333, "*": 389, "+": 584, ",": 278, "-": 333, ".": 278, "/": 278, ":": 278, ";": 278, "<": 584, "=": 584, ">": 584, "?": 556, "@": 1015, "[": 278, "\\": 278, "]": 278, "^": 469, _: 556, "`": 333, "{": 334, "|": 260, "}": 334, "~": 584, A: 667, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 500, K: 667, L: 556, M: 833, N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611, a: 556, b: 556, c: 500, d: 556, e: 556, f: 278, g: 556, h: 556, i: 222, j: 222, k: 500, l: 222, m: 833, n: 556, o: 556, p: 556, q: 556, r: 333, s: 500, t: 278, u: 556, v: 500, w: 722, x: 500, y: 500, z: 500 };
const W_BOLD = { " ": 278, "!": 333, '"': 474, "#": 556, $: 556, "%": 889, "&": 722, "'": 238, "(": 333, ")": 333, "*": 389, "+": 584, ",": 278, "-": 333, ".": 278, "/": 278, ":": 333, ";": 333, "<": 584, "=": 584, ">": 584, "?": 611, "@": 975, "[": 333, "\\": 278, "]": 333, "^": 584, _: 556, "`": 333, "{": 389, "|": 280, "}": 389, "~": 584, A: 722, B: 722, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 556, K: 722, L: 611, M: 833, N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611, a: 556, b: 611, c: 556, d: 611, e: 556, f: 333, g: 611, h: 611, i: 278, j: 278, k: 556, l: 278, m: 889, n: 611, o: 611, p: 611, q: 611, r: 389, s: 556, t: 333, u: 611, v: 556, w: 778, x: 556, y: 556, z: 500 };
const W_EXTRA = { "—": 1000, "–": 556, "…": 1000, "€": 556, "’": 222, "‘": 222, "“": 333, "”": 333, "·": 278 };
const W_CYR_REG = { "Ѐ": 611, "Ё": 611, "Ђ": 750, "Ѓ": 550, "Є": 718, "Ѕ": 648, "І": 259, "Ї": 259, "Ј": 519, "Љ": 1105, "Њ": 1124, "Ћ": 750, "Ќ": 667, "Ѝ": 730, "Ў": 611, "Џ": 712, "А": 648, "Б": 675, "В": 685, "Г": 550, "Д": 729, "Е": 611, "Ж": 1011, "З": 654, "И": 730, "Й": 730, "К": 667, "Л": 703, "М": 871, "Н": 722, "О": 760, "П": 712, "Р": 648, "С": 722, "Т": 574, "У": 611, "Ф": 861, "Х": 611, "Ц": 720, "Ч": 658, "Ш": 1011, "Щ": 1032, "Ъ": 778, "Ы": 872, "Ь": 653, "Э": 718, "Ю": 1020, "Я": 671, "а": 537, "б": 573, "в": 540, "г": 424, "д": 589, "е": 537, "ж": 783, "з": 506, "и": 566, "й": 566, "к": 526, "л": 563, "м": 688, "н": 560, "о": 574, "п": 550, "р": 593, "с": 537, "т": 463, "у": 500, "ф": 800, "х": 518, "ц": 564, "ч": 523, "ш": 769, "щ": 831, "ъ": 617, "ы": 708, "ь": 534, "э": 537, "ю": 774, "я": 536, "ѐ": 537, "ё": 537, "ђ": 566, "ѓ": 424, "є": 537, "ѕ": 500, "і": 222, "ї": 242, "ј": 222, "љ": 879, "њ": 876, "ћ": 566, "ќ": 526, "ѝ": 566, "ў": 500, "џ": 550, "Ѣ": 730, "ѣ": 581, "Ѥ": 1017, "ѥ": 735, "Ѧ": 667, "ѧ": 500, "Ѩ": 950, "ѩ": 726, "Ѫ": 935, "ѫ": 729, "Ѭ": 1042, "ѭ": 734, "Ѱ": 832, "ѱ": 722, "Ѳ": 760, "ѳ": 574, "Ѵ": 667, "ѵ": 530, "Ѷ": 667, "ѷ": 589, "Ѹ": 1278, "ѹ": 1056, "Ҍ": 730, "ҍ": 565, "Ґ": 550, "ґ": 424, "Ғ": 611, "ғ": 471, "Җ": 1026, "җ": 797, "Ҙ": 654, "ҙ": 506, "Қ": 684, "қ": 540, "Ҝ": 670, "ҝ": 551, "Ҡ": 792, "ҡ": 614, "Ң": 739, "ң": 582, "Ҥ": 1015, "ҥ": 769, "Ҫ": 722, "ҫ": 537, "Ҭ": 621, "ҭ": 509, "Ү": 648, "ү": 500, "Ұ": 648, "ұ": 500, "Ҳ": 629, "ҳ": 526, "Ҵ": 931, "ҵ": 712, "Ҷ": 675, "ҷ": 545, "Ҹ": 658, "ҹ": 523, "Һ": 665, "һ": 556, "Ҽ": 910, "ҽ": 697, "Ҿ": 910, "ҿ": 697, "Ӏ": 259, "Ӂ": 1011, "ӂ": 783, "Ӈ": 734, "ӈ": 565, "ӏ": 278, "Ӑ": 648, "ӑ": 537, "Ӓ": 648, "ӓ": 537, "Ӕ": 926, "ӕ": 870, "Ӗ": 611, "ӗ": 537, "Ә": 743, "ә": 547, "Ӛ": 751, "ӛ": 556, "Ӝ": 1011, "ӝ": 783, "Ӟ": 654, "ӟ": 506, "Ӡ": 549, "ӡ": 500, "Ӣ": 730, "ӣ": 566, "Ӥ": 730, "ӥ": 566, "Ӧ": 760, "ӧ": 574, "Ө": 760, "ө": 574, "Ӫ": 792, "ӫ": 565, "Ӭ": 734, "ӭ": 509, "Ӯ": 611, "ӯ": 500, "Ӱ": 611, "ӱ": 500, "Ӳ": 611, "ӳ": 500, "Ӵ": 658, "ӵ": 523, "Ӷ": 606, "ӷ": 436, "Ӹ": 877, "ӹ": 708, "Ӿ": 678, "ӿ": 509, "ʼ": 222, "«": 463, "»": 463, "–": 500, "—": 1000, "₴": 655, "№": 1035 };
const W_CYR_BOLD = { "Ѐ": 648, "Ё": 648, "Ђ": 804, "Ѓ": 574, "Є": 736, "Ѕ": 649, "І": 295, "Ї": 295, "Ј": 556, "Љ": 1125, "Њ": 1123, "Ћ": 804, "Ќ": 722, "Ѝ": 745, "Ў": 647, "Џ": 732, "А": 685, "Б": 702, "В": 704, "Г": 574, "Д": 772, "Е": 648, "Ж": 1061, "З": 647, "И": 745, "Й": 745, "К": 722, "Л": 743, "М": 907, "Н": 741, "О": 778, "П": 732, "Р": 667, "С": 741, "Т": 611, "У": 647, "Ф": 923, "Х": 667, "Ц": 752, "Ч": 680, "Ш": 1041, "Щ": 1061, "Ъ": 814, "Ы": 929, "Ь": 677, "Э": 738, "Ю": 1023, "Я": 725, "а": 574, "б": 607, "в": 581, "г": 453, "д": 624, "е": 574, "ж": 812, "з": 542, "и": 600, "й": 600, "к": 574, "л": 599, "м": 738, "н": 593, "о": 611, "п": 583, "р": 611, "с": 574, "т": 502, "у": 519, "ф": 856, "х": 537, "ц": 603, "ч": 574, "ш": 819, "щ": 834, "ъ": 646, "ы": 778, "ь": 548, "э": 576, "ю": 835, "я": 578, "ѐ": 574, "ё": 574, "ђ": 613, "ѓ": 453, "є": 576, "ѕ": 537, "і": 258, "ї": 300, "ј": 278, "љ": 897, "њ": 891, "ћ": 613, "ќ": 574, "ѝ": 600, "ў": 519, "џ": 583, "Ѣ": 754, "ѣ": 588, "Ѥ": 1017, "ѥ": 735, "Ѧ": 722, "ѧ": 556, "Ѩ": 1005, "ѩ": 782, "Ѫ": 997, "ѫ": 822, "Ѭ": 1067, "ѭ": 831, "Ѱ": 834, "ѱ": 722, "Ѳ": 778, "ѳ": 611, "Ѵ": 670, "ѵ": 540, "Ѷ": 740, "ѷ": 611, "Ѹ": 1334, "ѹ": 1167, "Ҍ": 754, "ҍ": 588, "Ґ": 574, "ґ": 453, "Ғ": 627, "ғ": 495, "Җ": 1082, "җ": 832, "Ҙ": 647, "ҙ": 542, "Қ": 743, "қ": 586, "Ҝ": 752, "ҝ": 615, "Ҡ": 859, "ҡ": 672, "Ң": 761, "ң": 610, "Ҥ": 1015, "ҥ": 791, "Ҫ": 741, "ҫ": 574, "Ҭ": 621, "ҭ": 509, "Ү": 667, "ү": 519, "Ұ": 667, "ұ": 519, "Ҳ": 688, "ҳ": 553, "Ҵ": 919, "ҵ": 658, "Ҷ": 699, "ҷ": 591, "Ҹ": 680, "ҹ": 574, "Һ": 675, "һ": 593, "Ҽ": 925, "ҽ": 746, "Ҿ": 925, "ҿ": 746, "Ӏ": 295, "Ӂ": 1061, "ӂ": 812, "Ӈ": 734, "ӈ": 565, "ӏ": 278, "Ӑ": 685, "ӑ": 574, "Ӓ": 685, "ӓ": 574, "Ӕ": 981, "ӕ": 907, "Ӗ": 648, "ӗ": 574, "Ә": 748, "ә": 574, "Ӛ": 751, "ӛ": 556, "Ӝ": 1061, "ӝ": 812, "Ӟ": 647, "ӟ": 542, "Ӡ": 600, "ӡ": 551, "Ӣ": 745, "ӣ": 600, "Ӥ": 745, "ӥ": 600, "Ӧ": 778, "ӧ": 611, "Ө": 778, "ө": 611, "Ӫ": 792, "ӫ": 565, "Ӭ": 734, "ӭ": 509, "Ӯ": 647, "ӯ": 519, "Ӱ": 647, "ӱ": 519, "Ӳ": 647, "ӳ": 519, "Ӵ": 675, "ӵ": 574, "Ӷ": 606, "ӷ": 436, "Ӹ": 929, "ӹ": 778, "Ӿ": 678, "ӿ": 509, "ʼ": 278, "«": 444, "»": 444, "–": 500, "—": 1000, "₴": 637, "№": 1066 };

function textWidth(str, size, bold, tracking = 0) {
  const table = bold ? W_BOLD : W_REG;
  let units = 0;
  const cyr = bold ? W_CYR_BOLD : W_CYR_REG;
  for (const ch of str) units += table[ch] ?? cyr[ch] ?? W_EXTRA[ch] ?? (bold ? 611 : 556);
  return (units / 1000) * size + tracking * Math.max(0, [...str].length - 1);
}

function wrapText(text, maxWidth, size, bold, tracking = 0) {
  const out = [];
  for (const para of String(text).split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) {
      out.push("");
      continue;
    }
    let line = words[0];
    for (const word of words.slice(1)) {
      const next = `${line} ${word}`;
      if (textWidth(next, size, bold, tracking) <= maxWidth) line = next;
      else {
        out.push(line);
        line = word;
      }
    }
    out.push(line);
  }
  return out;
}

const RUNT = 0.25;

function balancedWrap(text, maxWidth, size, bold, tracking = 0) {
  const target = wrapText(text, maxWidth, size, bold, tracking);
  if (target.length < 2) return target;
  const last = target[target.length - 1];
  if (textWidth(last, size, bold, tracking) > maxWidth * RUNT) return target;
  let lo = maxWidth * 0.45;
  let hi = maxWidth;
  let best = target;
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    const cand = wrapText(text, mid, size, bold, tracking);
    if (cand.length <= target.length) {
      best = cand;
      hi = mid;
    } else lo = mid;
  }
  return best;
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const CAPTION_FIELDS = ["title", "subtitle", "note"];
const isKey = (v) => typeof v === "string" && /^store\.[A-Za-z0-9_.]+$/.test(v);

function readMessages(code) {
  const file = path.join(I18N_DIR, `${code}.json`);
  if (!fs.existsSync(file)) throw new Error(`no captions for "${code}" at ${short(file)} — run: bun run i18n`);
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function localize(shots, code, warnings) {
  const own = readMessages(code);
  const source = code === "en" ? own : readMessages("en");
  const text = (v) => {
    if (!isKey(v)) return v;
    if (own[v] !== undefined) return own[v];
    if (source[v] !== undefined) {
      warnings.push(`${code}: no text for ${v} — the slide uses the English`);
      return source[v];
    }
    throw new Error(`caption key ${v} is in no message file — add it to packages/i18n/locales/en/store.json`);
  };
  const each = (list) => (list || []).map((shot) => {
    const out = { ...shot };
    for (const f of CAPTION_FIELDS) if (out[f] !== undefined) out[f] = text(out[f]);
    return out;
  });
  const creative = shots.creative && { ...shots.creative, slogan: text(shots.creative.slogan), line: text(shots.creative.line), features: each(shots.creative.features) };
  return { ...shots, iphone: each(shots.iphone), extras: each(shots.extras), watch: each(shots.watch), creative };
}

function luminance(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 1;
  const n = parseInt(m[1], 16);
  const lin = (c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}
const isDarkBg = (hex) => luminance(hex) < 0.35;

function shade(hex, amount) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const mix = (c) => Math.round(amount > 0 ? c + (255 - c) * amount : c * (1 + amount));
  const out = (mix((n >> 16) & 255) << 16) | (mix((n >> 8) & 255) << 8) | mix(n & 255);
  return `#${out.toString(16).padStart(6, "0")}`;
}

function blend(a, b, t) {
  const rgb = (h) => { const n = parseInt(h.replace("#", ""), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const [x, y] = [rgb(a), rgb(b)];
  return `#${x.map((c, i) => Math.round(c + (y[i] - c) * t).toString(16).padStart(2, "0")).join("")}`;
}

function dataUri(file) {
  return `data:image/png;base64,${fs.readFileSync(file).toString("base64")}`;
}

const frameCache = new Map();
function loadFrame(meta, warnings) {
  if (frameCache.has(meta.file)) return frameCache.get(meta.file);
  const file = path.join(FRAMES_DIR, meta.file);
  let href = null;
  if (fs.existsSync(file)) {
    const { w, h } = readPngSize(file);
    if (w !== meta.canvas[0] || h !== meta.canvas[1]) {
      warnings.push(`${meta.file} is ${w}x${h}, expected ${meta.canvas[0]}x${meta.canvas[1]} — geometry in frame.mjs will be wrong; re-measure per frames/README.md`);
    }
    href = dataUri(file);
  } else {
    warnings.push(`${short(file)} is missing — falling back to the drawn bezel`);
  }
  frameCache.set(meta.file, href);
  return href;
}

const phone = (args) => (args.frameHref ? phoneFramed(args) : phoneDrawn(args));
const watchDevice = (args) => (args.frameHref ? watchFramed(args) : watchDrawn(args));

function phoneFramed({ uid, x, y, w, href, frameHref, extrude }) {
  const f = PHONE_FRAME;
  const k = w / f.body.w;
  const h = f.body.h * k;
  const fx = x - f.body.x * k;
  const fy = y - f.body.y * k;
  const sx = x + (f.screen.x - f.body.x) * k;
  const sy = y + (f.screen.y - f.body.y) * k;
  const sw = f.screen.w * k;
  const sh = f.screen.h * k;
  const sr = f.screen.r * k;
  const shadowR = (f.screen.r + (f.screen.x - f.body.x)) * k;

  return {
    h,
    svg: `
  <g>
    ${extrude ? `<rect x="${(x + w * 0.035).toFixed(2)}" y="${(y + w * 0.04).toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${shadowR.toFixed(2)}" fill="${extrude}"/>` : `<g filter="url(#f-shadow)">
      <rect x="${(x + w * 0.035).toFixed(2)}" y="${(y + h * 0.022).toFixed(2)}" width="${(w - w * 0.07).toFixed(2)}" height="${h.toFixed(2)}" rx="${shadowR.toFixed(2)}" fill="#000" opacity="0.34"/>
    </g>`}
    <clipPath id="clip-${uid}"><rect x="${sx.toFixed(2)}" y="${sy.toFixed(2)}" width="${sw.toFixed(2)}" height="${sh.toFixed(2)}" rx="${sr.toFixed(2)}"/></clipPath>
    <g clip-path="url(#clip-${uid})">
      <rect x="${sx.toFixed(2)}" y="${sy.toFixed(2)}" width="${sw.toFixed(2)}" height="${sh.toFixed(2)}" fill="#000"/>
      <image x="${sx.toFixed(2)}" y="${sy.toFixed(2)}" width="${sw.toFixed(2)}" height="${sh.toFixed(2)}" preserveAspectRatio="xMidYMin slice" href="${href}" xlink:href="${href}"/>
    </g>
    <image x="${fx.toFixed(2)}" y="${fy.toFixed(2)}" width="${(f.canvas[0] * k).toFixed(2)}" height="${(f.canvas[1] * k).toFixed(2)}" href="${frameHref}" xlink:href="${frameHref}"/>
  </g>`,
  };
}

function watchFramed({ uid, x, y, w, href, frameHref }) {
  const f = WATCH_FRAME;
  const k = w / f.body.w;
  const h = f.body.h * k;
  const fx = x - f.body.x * k;
  const fy = y - f.body.y * k;
  const fw = f.canvas[0] * k;
  const fh = f.canvas[1] * k;
  const sx = x + (f.screen.x - f.body.x) * k;
  const sy = y + (f.screen.y - f.body.y) * k;
  const sw = f.screen.w * k;
  const sh = f.screen.h * k;
  const cy = y + (f.case.y - f.body.y) * k;
  const ch = f.case.h * k;

  return {
    h,
    svg: `
  <g>
    <g filter="url(#f-shadow)">
      <rect x="${(x + w * 0.05).toFixed(2)}" y="${(cy + ch * 0.04).toFixed(2)}" width="${(w - w * 0.1).toFixed(2)}" height="${ch.toFixed(2)}" rx="${(w * 0.24).toFixed(2)}" fill="#000" opacity="0.42"/>
    </g>
    <rect x="${sx.toFixed(2)}" y="${sy.toFixed(2)}" width="${sw.toFixed(2)}" height="${sh.toFixed(2)}" fill="#000"/>
    <image x="${sx.toFixed(2)}" y="${sy.toFixed(2)}" width="${sw.toFixed(2)}" height="${sh.toFixed(2)}" preserveAspectRatio="xMidYMid slice" href="${href}" xlink:href="${href}"/>
    <image x="${fx.toFixed(2)}" y="${fy.toFixed(2)}" width="${fw.toFixed(2)}" height="${fh.toFixed(2)}" mask="url(#m-band-${uid})" href="${frameHref}" xlink:href="${frameHref}"/>
  </g>`,
    defs: `
    <linearGradient id="g-band-${uid}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#000"/>
      <stop offset="0.1" stop-color="#fff"/>
      <stop offset="0.9" stop-color="#fff"/>
      <stop offset="1" stop-color="#000"/>
    </linearGradient>
    <mask id="m-band-${uid}" maskUnits="userSpaceOnUse" x="${fx.toFixed(2)}" y="${fy.toFixed(2)}" width="${fw.toFixed(2)}" height="${fh.toFixed(2)}">
      <rect x="${fx.toFixed(2)}" y="${fy.toFixed(2)}" width="${fw.toFixed(2)}" height="${fh.toFixed(2)}" fill="url(#g-band-${uid})"/>
    </mask>`,
  };
}

function bareSvg(kind, { href, frameHref }) {
  const f = kind === "watch" ? WATCH_FRAME : PHONE_FRAME;
  const [W, H] = f.canvas;
  const s = f.screen;
  const img = (extra) =>
    `<image x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" preserveAspectRatio="xMidYMid slice"${extra} href="${href}" xlink:href="${href}"/>`;

  const bandMask = kind === "watch";

  const defs = [
    kind === "watch"
      ? ""
      : `<clipPath id="bare-screen"><rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" rx="${s.r}" ry="${s.r}"/></clipPath>`,
    bandMask
      ? `<linearGradient id="bare-band" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#000"/>
      <stop offset="0.08" stop-color="#fff"/>
      <stop offset="0.92" stop-color="#fff"/>
      <stop offset="1" stop-color="#000"/>
    </linearGradient>
    <mask id="bare-band-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}">
      <rect x="0" y="0" width="${W}" height="${H}" fill="url(#bare-band)"/>
    </mask>`
      : "",
  ]
    .filter(Boolean)
    .join("\n    ");

  return {
    W,
    H,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    ${defs}
  </defs>
  <rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" fill="#000"${kind === "watch" ? "" : ' clip-path="url(#bare-screen)"'}/>
  ${img(kind === "watch" ? "" : ' clip-path="url(#bare-screen)"')}
  <image x="0" y="0" width="${W}" height="${H}"${bandMask ? ' mask="url(#bare-band-mask)"' : ""} href="${frameHref}" xlink:href="${frameHref}"/>
</svg>`,
  };
}

function bareIpadSvg({ href }) {
  const W = Math.round(IPAD_SCREEN.w / (1 - 2 * IPAD_BEZEL));
  const H = Math.round(ipadHeightFor(W));
  const uid = "bare-ipad";
  const device = ipadDrawn({ uid, x: 0, y: 0, w: W, href, imgW: IPAD_SCREEN.w, imgH: IPAD_SCREEN.h, shadow: false });
  return {
    W,
    H,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="g-frame-${uid}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#3A3A3E"/>
      <stop offset="0.08" stop-color="${BRAND.bezel}"/>
      <stop offset="0.9" stop-color="#101012"/>
      <stop offset="1" stop-color="#2F2F33"/>
    </linearGradient>
  </defs>${device.svg}
</svg>`,
  };
}

function phoneDrawn({ uid, x, y, w, href, imgW, imgH }) {
  const bezel = w * PHONE_BEZEL;
  const sw = w - 2 * bezel;
  const sh = sw * (imgH / imgW);
  const srx = sw * 0.047;
  const orx = srx + bezel;
  const h = sh + 2 * bezel;
  const sx = x + bezel;
  const sy = y + bezel;

  const iw = sw * 0.284;
  const ih = sw * 0.0834;
  const ix = sx + (sw - iw) / 2;
  const iy = sy + sw * 0.0255;

  const btn = (bx, by, bh, bw) =>
    `<rect x="${bx.toFixed(2)}" y="${by.toFixed(2)}" width="${bw.toFixed(2)}" height="${bh.toFixed(2)}" rx="${(bw / 2).toFixed(2)}" fill="url(#g-btn-${uid})"/>`;
  const bw = w * 0.0115;

  return {
    h,
    svg: `
  <g>
    <g filter="url(#f-shadow)">
      <rect x="${(x + w * 0.03).toFixed(2)}" y="${(y + h * 0.022).toFixed(2)}" width="${(w - w * 0.06).toFixed(2)}" height="${h.toFixed(2)}" rx="${orx.toFixed(2)}" fill="#000" opacity="0.34"/>
    </g>
    ${btn(x - bw * 0.66, y + h * 0.198, h * 0.05, bw)}
    ${btn(x - bw * 0.66, y + h * 0.278, h * 0.076, bw)}
    ${btn(x - bw * 0.66, y + h * 0.374, h * 0.076, bw)}
    ${btn(x + w - bw * 0.34, y + h * 0.292, h * 0.124, bw)}
    <rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${orx.toFixed(2)}" fill="url(#g-frame-${uid})"/>
    <rect x="${(x + w * 0.0028).toFixed(2)}" y="${(y + w * 0.0028).toFixed(2)}" width="${(w - w * 0.0056).toFixed(2)}" height="${(h - w * 0.0056).toFixed(2)}" rx="${(orx - w * 0.0028).toFixed(2)}" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="${(w * 0.0034).toFixed(2)}"/>
    <rect x="${(x + bezel * 0.78).toFixed(2)}" y="${(y + bezel * 0.78).toFixed(2)}" width="${(w - bezel * 1.56).toFixed(2)}" height="${(h - bezel * 1.56).toFixed(2)}" rx="${(orx - bezel * 0.78).toFixed(2)}" fill="none" stroke="rgba(0,0,0,0.88)" stroke-width="${(bezel * 0.46).toFixed(2)}"/>
    <clipPath id="clip-${uid}"><rect x="${sx.toFixed(2)}" y="${sy.toFixed(2)}" width="${sw.toFixed(2)}" height="${sh.toFixed(2)}" rx="${srx.toFixed(2)}"/></clipPath>
    <g clip-path="url(#clip-${uid})">
      <rect x="${sx.toFixed(2)}" y="${sy.toFixed(2)}" width="${sw.toFixed(2)}" height="${sh.toFixed(2)}" fill="#000"/>
      <image x="${sx.toFixed(2)}" y="${sy.toFixed(2)}" width="${sw.toFixed(2)}" height="${sh.toFixed(2)}" preserveAspectRatio="xMidYMin slice" href="${href}" xlink:href="${href}"/>
      <rect x="${ix.toFixed(2)}" y="${iy.toFixed(2)}" width="${iw.toFixed(2)}" height="${ih.toFixed(2)}" rx="${(ih / 2).toFixed(2)}" fill="#060607"/>
      <circle cx="${(ix + iw - ih * 0.5).toFixed(2)}" cy="${(iy + ih / 2).toFixed(2)}" r="${(ih * 0.185).toFixed(2)}" fill="#16161C"/>
    </g>
    <rect x="${sx.toFixed(2)}" y="${sy.toFixed(2)}" width="${sw.toFixed(2)}" height="${sh.toFixed(2)}" rx="${srx.toFixed(2)}" fill="none" stroke="rgba(255,255,255,0.09)" stroke-width="${(w * 0.0022).toFixed(2)}"/>
  </g>`,
  };
}

function watchDrawn({ uid, x, y, w, href, imgW, imgH }) {
  const padX = w * 0.083;
  const sw = w - 2 * padX;
  const sh = sw * (imgH / imgW);
  const padY = w * 0.062;
  const h = sh + 2 * padY;
  const rx = w * 0.245;
  const srx = sw * 0.27;
  const sx = x + padX;
  const sy = y + padY;
  const bw = w * 0.038;

  return {
    h,
    svg: `
  <g>
    <g filter="url(#f-shadow)">
      <rect x="${(x + w * 0.04).toFixed(2)}" y="${(y + h * 0.03).toFixed(2)}" width="${(w - w * 0.08).toFixed(2)}" height="${h.toFixed(2)}" rx="${rx.toFixed(2)}" fill="#000" opacity="0.4"/>
    </g>
    <rect x="${(x - bw * 0.55).toFixed(2)}" y="${(y + h * 0.305).toFixed(2)}" width="${bw.toFixed(2)}" height="${(h * 0.105).toFixed(2)}" rx="${(bw * 0.42).toFixed(2)}" fill="#D2622A"/>
    <rect x="${(x + w - bw * 0.45).toFixed(2)}" y="${(y + h * 0.255).toFixed(2)}" width="${(bw * 1.25).toFixed(2)}" height="${(h * 0.145).toFixed(2)}" rx="${(bw * 0.42).toFixed(2)}" fill="url(#g-crown-${uid})"/>
    <rect x="${(x + w - bw * 0.3).toFixed(2)}" y="${(y + h * 0.5).toFixed(2)}" width="${(bw * 0.72).toFixed(2)}" height="${(h * 0.115).toFixed(2)}" rx="${(bw * 0.3).toFixed(2)}" fill="#6E6E73"/>
    <rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${rx.toFixed(2)}" fill="url(#g-case-${uid})"/>
    <rect x="${(x + w * 0.007).toFixed(2)}" y="${(y + w * 0.007).toFixed(2)}" width="${(w - w * 0.014).toFixed(2)}" height="${(h - w * 0.014).toFixed(2)}" rx="${(rx - w * 0.007).toFixed(2)}" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="${(w * 0.006).toFixed(2)}"/>
    <rect x="${(x + w * 0.055).toFixed(2)}" y="${(y + w * 0.055).toFixed(2)}" width="${(w - w * 0.11).toFixed(2)}" height="${(h - w * 0.11).toFixed(2)}" rx="${(rx - w * 0.055).toFixed(2)}" fill="#08080A"/>
    <rect x="${(x + w * 0.055).toFixed(2)}" y="${(y + w * 0.055).toFixed(2)}" width="${(w - w * 0.11).toFixed(2)}" height="${(h - w * 0.11).toFixed(2)}" rx="${(rx - w * 0.055).toFixed(2)}" fill="none" stroke="rgba(0,0,0,0.6)" stroke-width="${(w * 0.014).toFixed(2)}"/>
    <clipPath id="wclip-${uid}"><rect x="${sx.toFixed(2)}" y="${sy.toFixed(2)}" width="${sw.toFixed(2)}" height="${sh.toFixed(2)}" rx="${srx.toFixed(2)}"/></clipPath>
    <g clip-path="url(#wclip-${uid})">
      <rect x="${sx.toFixed(2)}" y="${sy.toFixed(2)}" width="${sw.toFixed(2)}" height="${sh.toFixed(2)}" fill="#000"/>
      <image x="${sx.toFixed(2)}" y="${sy.toFixed(2)}" width="${sw.toFixed(2)}" height="${sh.toFixed(2)}" preserveAspectRatio="xMidYMid slice" href="${href}" xlink:href="${href}"/>
    </g>
  </g>`,
  };
}

function ipadDrawn({ uid, x, y, w, href, imgW, imgH, shadow = true, bezelFrac = IPAD_BEZEL, corner = 0.026, camera = true, extrude }) {
  const bezel = w * bezelFrac;
  const sw = w - 2 * bezel;
  const sh = sw * (imgH / imgW);
  const srx = sw * corner;
  const orx = srx + bezel;
  const h = sh + 2 * bezel;
  const sx = x + bezel;
  const sy = y + bezel;
  const edge = w * 0.0022;

  return {
    h,
    svg: `
  <g>
    ${extrude ? `<rect x="${(x + w * 0.022).toFixed(2)}" y="${(y + w * 0.027).toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${orx.toFixed(2)}" fill="${extrude}"/>` : shadow ? `<g filter="url(#f-shadow)">
      <rect x="${(x + w * 0.03).toFixed(2)}" y="${(y + h * 0.02).toFixed(2)}" width="${(w - w * 0.06).toFixed(2)}" height="${h.toFixed(2)}" rx="${orx.toFixed(2)}" fill="#000" opacity="0.32"/>
    </g>` : ""}
    <rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${orx.toFixed(2)}" fill="url(#g-frame-${uid})"/>
    <rect x="${(x + edge).toFixed(2)}" y="${(y + edge).toFixed(2)}" width="${(w - 2 * edge).toFixed(2)}" height="${(h - 2 * edge).toFixed(2)}" rx="${(orx - edge).toFixed(2)}" fill="none" stroke="rgba(255,255,255,0.2)" stroke-width="${(edge * 1.5).toFixed(2)}"/>
    <rect x="${(x + bezel * 0.5).toFixed(2)}" y="${(y + bezel * 0.5).toFixed(2)}" width="${(w - bezel).toFixed(2)}" height="${(h - bezel).toFixed(2)}" rx="${(orx - bezel * 0.5).toFixed(2)}" fill="#0C0C0E"/>
    <clipPath id="clip-${uid}"><rect x="${sx.toFixed(2)}" y="${sy.toFixed(2)}" width="${sw.toFixed(2)}" height="${sh.toFixed(2)}" rx="${srx.toFixed(2)}"/></clipPath>
    <g clip-path="url(#clip-${uid})">
      <rect x="${sx.toFixed(2)}" y="${sy.toFixed(2)}" width="${sw.toFixed(2)}" height="${sh.toFixed(2)}" fill="#000"/>
      <image x="${sx.toFixed(2)}" y="${sy.toFixed(2)}" width="${sw.toFixed(2)}" height="${sh.toFixed(2)}" preserveAspectRatio="xMidYMin slice" href="${href}" xlink:href="${href}"/>
    </g>
    ${camera ? `<circle cx="${(x + bezel * 0.5).toFixed(2)}" cy="${(y + h / 2).toFixed(2)}" r="${(bezel * 0.16).toFixed(2)}" fill="#0A0A0C"/>` : ""}
    <rect x="${sx.toFixed(2)}" y="${sy.toFixed(2)}" width="${sw.toFixed(2)}" height="${sh.toFixed(2)}" rx="${srx.toFixed(2)}" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="${(w * 0.0016).toFixed(2)}"/>
  </g>`,
  };
}

const duoDrawn = (args) => ipadDrawn({ ...args, bezelFrac: 0.03, corner: 0.075, camera: false });

const PHONE_TYPE = { title: 0.0855, sub: 0.0394, note: 0.0318, rule: 0.062, ruleH: 0.0046, ruleGap: 0.038, mx: 0.085, measure: 1, align: "start" };
const IPAD_TYPE = { title: 0.058, sub: 0.0268, note: 0.0216, rule: 0.042, ruleH: 0.0031, ruleGap: 0.0258, mx: 0.1, measure: 0.66, align: "middle" };

const PHONE_DEVICE = {
  key: "phone",
  raw: "iphone",
  screen: PHONE_FRAME.screen,
  frame: "phone",
  render: phone,
  type: PHONE_TYPE,
  widthFor: phoneWidthFor,
  heightFor: phoneHeightFor,
  maxFull: 0.735,
  maxBottom: 0.795,
};
const DUO_DEVICE = {
  key: "duo",
  raw: "duo",
  screen: { w: 1398, h: 2034 },
  frame: null,
  render: duoDrawn,
  type: IPAD_TYPE,
  widthFor: (h) => h / (2034 / 1398),
  heightFor: (w) => w * (2034 / 1398),
  maxFull: 0.8,
  maxBottom: 0.86,
};
const IPAD_DEVICE = {
  key: "ipad",
  raw: "ipad",
  screen: IPAD_SCREEN,
  frame: null,
  render: ipadDrawn,
  type: IPAD_TYPE,
  widthFor: ipadWidthFor,
  heightFor: ipadHeightFor,
  maxFull: 0.8,
  maxBottom: 0.87,
};

function textBlock({ shot, W, H, x, maxWidth, top, color, sub, accent, type = PHONE_TYPE, align = type.align }) {
  const titleSize = W * type.title;
  const titleTrack = -titleSize * 0.022;
  const titleLead = titleSize * 1.07;
  const subSize = W * type.sub;
  const subLead = subSize * 1.36;

  const ruleW = W * type.rule;
  const ruleH = Math.max(3, W * type.ruleH);
  const ruleGap = W * type.ruleGap;

  const titleLines = balancedWrap(shot.title ?? "", maxWidth, titleSize, true, titleTrack);
  const subLines = shot.subtitle ? balancedWrap(shot.subtitle, maxWidth, subSize, false, 0) : [];

  const anchor = align === "middle" ? "middle" : "start";
  const tx = align === "middle" ? x + maxWidth / 2 : x;
  const rx = align === "middle" ? tx - ruleW / 2 : x;

  let parts = [
    `<rect x="${rx.toFixed(2)}" y="${top.toFixed(2)}" width="${ruleW.toFixed(2)}" height="${ruleH.toFixed(2)}" rx="${(ruleH / 2).toFixed(2)}" fill="${accent}"/>`,
  ];

  let y = top + ruleH + ruleGap + titleSize * 0.78;
  for (const line of titleLines) {
    parts.push(
      `<text x="${tx.toFixed(2)}" y="${y.toFixed(2)}" text-anchor="${anchor}" font-family="${FONT}" font-size="${titleSize.toFixed(2)}" font-weight="700" letter-spacing="${titleTrack.toFixed(2)}" fill="${color}">${esc(line)}</text>`,
    );
    y += titleLead;
  }
  y -= titleLead;
  let bottom = y + titleSize * 0.24;

  if (subLines.length) {
    let sy = y + titleSize * 0.62 + subSize * 0.92;
    for (const line of subLines) {
      parts.push(
        `<text x="${tx.toFixed(2)}" y="${sy.toFixed(2)}" text-anchor="${anchor}" font-family="${FONT}" font-size="${subSize.toFixed(2)}" font-weight="400" fill="${sub}">${esc(line)}</text>`,
      );
      sy += subLead;
    }
    bottom = sy - subLead + subSize * 0.3;
  }

  return { svg: parts.join("\n    "), bottom };
}

function textColumn(W, type) {
  const mx = W * type.mx;
  const width = (W - 2 * mx) * type.measure;
  return { x: type.align === "middle" ? (W - width) / 2 : mx, width };
}

function deviceTopFor(list, W, H, type = PHONE_TYPE) {
  const col = textColumn(W, type);
  let lowest = 0;
  for (const shot of list) {
    const t = textBlock({ shot, W, H, x: col.x, maxWidth: col.width, top: H * 0.062, color: "#000", sub: "#000", accent: "#000", type });
    lowest = Math.max(lowest, t.bottom);
  }
  return Math.max(DEVICE_TOP * H, lowest + H * 0.038);
}

function buildSlide({ shot, W, H, device = PHONE_DEVICE, phoneImg, watchImg, deviceTop, frames }) {
  const uid = `${shot.id}-${W}`;
  const bg = shot.bg || (shot.theme === "dark" ? BRAND.ink : BRAND.offwhite);
  const dark = isDarkBg(bg);
  const fg = shot.fg || (dark ? BRAND.offwhite : BRAND.graphite);
  const sub = shot.sub || (dark ? shade(BRAND.offwhite, -0.38) : shade(BRAND.graphite, 0.36));
  const accent = shot.accent || BRAND.gold;

  const type = device.type;
  const col = textColumn(W, type);
  const topPad = H * 0.062;

  const extraDefs = [];
  const frameHref = device.frame ? frames[device.frame] : null;

  const defs = () => `
  <defs>${extraDefs.join("")}
    <linearGradient id="g-bg-${uid}" x1="0" y1="0" x2="0.35" y2="1">
      <stop offset="0" stop-color="${shade(bg, dark ? 0.055 : 0.04)}"/>
      <stop offset="0.55" stop-color="${bg}"/>
      <stop offset="1" stop-color="${shade(bg, dark ? -0.18 : -0.045)}"/>
    </linearGradient>
    <linearGradient id="g-frame-${uid}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#3A3A3E"/>
      <stop offset="0.08" stop-color="${BRAND.bezel}"/>
      <stop offset="0.9" stop-color="#101012"/>
      <stop offset="1" stop-color="#2F2F33"/>
    </linearGradient>
    <linearGradient id="g-btn-${uid}" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#4A4A4F"/>
      <stop offset="1" stop-color="#1E1E21"/>
    </linearGradient>
    <linearGradient id="g-case-${uid}" x1="0.05" y1="0" x2="0.95" y2="1">
      <stop offset="0" stop-color="#E3E3E7"/>
      <stop offset="0.34" stop-color="#BDBDC2"/>
      <stop offset="0.7" stop-color="#9B9BA0"/>
      <stop offset="1" stop-color="#6B6B70"/>
    </linearGradient>
    <linearGradient id="g-crown-${uid}" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#A5A5AA"/>
      <stop offset="1" stop-color="#6A6A6F"/>
    </linearGradient>
    <filter id="f-shadow" x="-40%" y="-40%" width="180%" height="180%">
      <feGaussianBlur stdDeviation="${(W * 0.021).toFixed(2)}"/>
    </filter>
  </defs>`;

  const body = [];
  body.push(`<rect width="${W}" height="${H}" fill="url(#g-bg-${uid})"/>`);

  const layout = shot.layout || "phone";

  if (layout === "phone-watch") {
    const text = textBlock({ shot, W, H, x: col.x, maxWidth: col.width, top: topPad, color: fg, sub, accent, type });
    body.push(text.svg);

    const gx = W * 0.05;
    const avail = H - deviceTop - H * 0.05;

    const pw = Math.min(W * 0.57, device.widthFor(avail));
    const ph = device.heightFor(pw);
    const py = deviceTop;
    const p = device.render({ uid: `p-${uid}`, x: gx, y: py, w: pw, href: phoneImg.href, frameHref, imgW: phoneImg.w, imgH: phoneImg.h });

    const ww = W * 0.34;
    const probe = watchDevice({ uid: `w-${uid}`, x: 0, y: 0, w: ww, href: watchImg.href, frameHref: frames.watch, imgW: watchImg.w, imgH: watchImg.h });
    const wx = W - W * 0.035 - ww;
    const wy = py + ph * 0.62 - probe.h / 2;
    const wd = watchDevice({ uid: `w-${uid}`, x: wx, y: wy, w: ww, href: watchImg.href, frameHref: frames.watch, imgW: watchImg.w, imgH: watchImg.h });
    if (wd.defs) extraDefs.push(wd.defs);

    body.push(p.svg);
    body.push(wd.svg);
  } else {
    const text = textBlock({ shot, W, H, x: col.x, maxWidth: col.width, top: topPad, color: fg, sub, accent, type });
    body.push(text.svg);

    const noteSize = W * type.note;
    const noteBand = shot.note ? noteSize * 3.2 : 0;

    let pw;
    if (layout === "phone-bottom") {
      pw = W * device.maxBottom;
    } else {
      const avail = H - deviceTop - H * 0.045 - noteBand;
      pw = Math.min(W * device.maxFull, device.widthFor(avail));
    }
    const px = (W - pw) / 2;
    const p = device.render({ uid: `p-${uid}`, x: px, y: deviceTop, w: pw, href: phoneImg.href, frameHref, imgW: phoneImg.w, imgH: phoneImg.h });
    body.push(p.svg);

    if (shot.note) {
      const lines = balancedWrap(shot.note, W - 2 * W * type.mx * 0.72, noteSize, false, 0);
      let ny = H - H * 0.045 - (lines.length - 1) * noteSize * 1.36;
      for (const line of lines) {
        body.push(
          `<text x="${(W / 2).toFixed(2)}" y="${ny.toFixed(2)}" text-anchor="middle" font-family="${FONT}" font-size="${noteSize.toFixed(2)}" font-weight="500" fill="${sub}">${esc(line)}</text>`,
        );
        ny += noteSize * 1.36;
      }
    }
  }

  return {
    bg,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${defs()}
  ${body.join("\n  ")}
</svg>`,
  };
}

const SERIF = "'.New York', 'New York', Georgia, serif";
const STORY = { bg: "#0F1217", ink: "#F0F3F7", accent: "#9DC4E8", sub: "#AAB4C1", shadow: "#000000", extrude: "#464C55", line: "#2A313B" };
const CAT_DIR = path.resolve(SHOTS_DIR, "../assets/siriusia");
const STORY_TYPE = { title: 0.128, sub: 0.04, note: 0.032, mx: 0.072, top: 0.07, bottom: 0.94 };

const plainLine = (l) => l.replace(/\*/g, "");
const richLine = (l, accent) =>
  l.split(/(\*[^*]+\*)/).filter(Boolean).map((p) => (p.startsWith("*") ? `<tspan fill="${accent}">${esc(p.slice(1, -1))}</tspan>` : esc(p))).join("");

const titleWidths = new Map();
let measureDir = null;
function titleWidth(line) {
  if (!line.trim()) return 0;
  if (titleWidths.has(line)) return titleWidths.get(line);
  const ref = 200;
  measureDir ??= fs.mkdtempSync(path.join(os.tmpdir(), "kp-measure-"));
  const svg = path.join(measureDir, "line.svg");
  const png = path.join(measureDir, "line.png");
  fs.writeFileSync(svg, `<svg xmlns="http://www.w3.org/2000/svg" width="${ref * 40}" height="${ref * 2}"><text x="${ref / 2}" y="${ref * 1.3}" font-family="${SERIF}" font-weight="700" font-size="${ref}" letter-spacing="${-ref * 0.025}" fill="#000">${esc(line)}</text></svg>`);
  execFileSync(RSVG, ["-o", png, svg], { stdio: "pipe" });
  const w = Number(execFileSync(MAGICK, [png, "-trim", "-format", "%w", "info:"], { encoding: "utf8" })) / ref;
  titleWidths.set(line, w);
  return w;
}

function storyTitleSize(list, max, width) {
  const widest = Math.max(0, ...list.flatMap((shot) => String(shot.title ?? "").split("\n").map((l) => titleWidth(plainLine(l)))));
  return widest ? Math.min(max, width / widest) : max;
}

function storyText({ shot, x, y, W, size, align = "start", width }) {
  const anchor = align === "end" ? "end" : align === "middle" ? "middle" : "start";
  const parts = [];
  const lead = size * 1.0;
  const titleLines = String(shot.title ?? "").split("\n");
  let by = y + size * 0.8;
  for (const l of titleLines) {
    parts.push(`<text x="${x.toFixed(1)}" y="${by.toFixed(1)}" text-anchor="${anchor}" font-family="${SERIF}" font-weight="700" font-size="${size.toFixed(1)}" letter-spacing="${(-size * 0.025).toFixed(2)}" fill="${STORY.ink}">${richLine(l, STORY.accent)}</text>`);
    by += lead;
  }
  by -= lead;
  for (const [field, frac, weight] of [["subtitle", STORY_TYPE.sub, 500], ["note", STORY_TYPE.note, 500]]) {
    if (!shot[field]) continue;
    const s = W * frac;
    const lines = balancedWrap(String(shot[field]).replace(/\n/g, " "), width, s, false, 0);
    by += field === "subtitle" ? size * 0.32 + s * 1.1 : s * 1.5;
    for (const l of lines) {
      parts.push(`<text x="${x.toFixed(1)}" y="${by.toFixed(1)}" text-anchor="${anchor}" font-family="${FONT}" font-weight="${weight}" font-size="${s.toFixed(1)}" fill="${STORY.sub}">${esc(l)}</text>`);
      by += s * 1.3;
    }
    by -= s * 1.3;
  }
  return { svg: parts.join("\n  "), h: by - y + size * 0.25 };
}

function storyPhone({ uid, cx, cy, w, rot, img, frames }) {
  const h = phoneHeightFor(w);
  const p = phone({ uid, x: cx - w / 2, y: cy - h / 2, w, href: img.href, frameHref: frames.phone, imgW: img.w, imgH: img.h, extrude: STORY.extrude });
  return `<g transform="rotate(${rot} ${cx.toFixed(1)} ${cy.toFixed(1)})">${p.svg}</g>`;
}

const cardCache = new Map();
function storyCard({ uid, rawFile, crop, cx, cy, w, rot }) {
  const key = `${rawFile}|${crop.join(",")}`;
  if (!cardCache.has(key)) {
    const out = path.join(TMP, `card-${cardCache.size}.png`);
    execFileSync(MAGICK, [rawFile, "-crop", `${crop[2]}x${crop[3]}+${crop[0]}+${crop[1]}`, "+repage", out], { stdio: "pipe" });
    cardCache.set(key, dataUri(out));
  }
  const href = cardCache.get(key);
  const h = (w * crop[3]) / crop[2];
  const x = cx - w / 2;
  const y = cy - h / 2;
  const r = w * 0.04;
  return {
    top: y,
    svg: `<g transform="rotate(${rot} ${cx.toFixed(1)} ${cy.toFixed(1)})">
    <rect x="${(x + w * 0.022).toFixed(1)}" y="${(y + w * 0.027).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="${r.toFixed(1)}" fill="${STORY.extrude}"/>
    <clipPath id="clip-${uid}"><rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="${r.toFixed(1)}"/></clipPath>
    <image clip-path="url(#clip-${uid})" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" preserveAspectRatio="none" href="${href}" xlink:href="${href}"/>
    <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="${r.toFixed(1)}" fill="none" stroke="${STORY.line}" stroke-width="${(w * 0.003).toFixed(2)}"/>
  </g>`,
  };
}

const catCache = new Map();
function catImage(name) {
  if (catCache.has(name)) return catCache.get(name);
  const src = path.join(CAT_DIR, `${name}.png`);
  if (!fs.existsSync(src)) throw new Error(`no cat called "${name}" in ${short(CAT_DIR)}`);
  const out = path.join(TMP, `cat-${name}.png`);
  execFileSync(MAGICK, [src, "-filter", "Lanczos", "-resize", "300%", "(", "+clone", "-alpha", "extract", "-morphology", "Erode", "Disk:5", "-blur", "0x2.5", ")", "-alpha", "off", "-compose", "CopyOpacity", "-composite", out], { stdio: "pipe" });
  const { w, h } = readPngSize(out);
  const entry = { href: dataUri(out), ratio: h / w };
  catCache.set(name, entry);
  return entry;
}
function storyCat({ name, x, y, w }) {
  const c = catImage(name);
  return `<image x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${(w * c.ratio).toFixed(1)}" href="${c.href}" xlink:href="${c.href}"/>`;
}

const storyDefs = (W) => `<defs>
    <filter id="f-shadow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="${(W * 0.021).toFixed(2)}"/></filter>
    <filter id="f-pop" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${(W * 0.015).toFixed(2)}"/></filter>
  </defs>`;

const rawTheme = ({ palette, theme }) => {
  const side = theme === "dark" ? "dark" : "light";
  return palette && palette !== "graphite" ? `${palette}-${side}` : side;
};

const cropFor = (crop, lang) => (Array.isArray(crop) ? crop : crop[lang] ?? crop.en);

function storySlideBody({ shot, ox, W, H, titleSize, img, rawFile, watchImg, frames, lang }) {
  const st = shot.story || {};
  const uid = `${shot.id}-${W}`;
  const at = ([x, y, w, rot = 0]) => ({ cx: ox + x * W, cy: y * H, w: w * W, rot });
  const body = [];

  const col = W * (1 - 2 * STORY_TYPE.mx);
  const align = st.align === "end" ? "end" : "start";
  const tx = ox + (align === "end" ? W * (1 - STORY_TYPE.mx) : W * STORY_TYPE.mx);
  let text = storyText({ shot, x: tx, y: 0, W, size: titleSize, align, width: col });
  const ty = st.text === "bottom" ? H * STORY_TYPE.bottom - text.h : H * STORY_TYPE.top;
  text = storyText({ shot, x: tx, y: ty, W, size: titleSize, align, width: col });
  body.push(text.svg);

  const clip = `cat-${uid}`;
  const catSvg = (c, y) => `<clipPath id="${clip}"><rect x="${ox}" y="0" width="${W}" height="${H}"/></clipPath><g clip-path="url(#${clip})">${storyCat({ name: c.name, x: ox + c.x * W, y, w: c.w * W })}</g>`;
  const cat = st.cat;
  if (cat && cat.onCard === undefined && !cat.front) body.push(catSvg(cat, H - cat.w * W * catImage(cat.name).ratio * (cat.bottom ?? 0.9)));

  const p = at(st.phone || [0.5, 0.84, 0.74, 0]);
  body.push(storyPhone({ uid: `p-${uid}`, ...p, img, frames }));
  if (st.watch && watchImg) {
    const wa = at(st.watch);
    const probe = watchDevice({ uid: `w-${uid}`, x: 0, y: 0, w: wa.w, href: watchImg.href, frameHref: frames.watch, imgW: watchImg.w, imgH: watchImg.h });
    const wd = watchDevice({ uid: `w-${uid}`, x: wa.cx - wa.w / 2, y: wa.cy - probe.h / 2, w: wa.w, href: watchImg.href, frameHref: frames.watch, imgW: watchImg.w, imgH: watchImg.h });
    body.push(`${wd.defs ? `<defs>${wd.defs}</defs>` : ""}<g transform="rotate(${wa.rot} ${wa.cx.toFixed(1)} ${wa.cy.toFixed(1)})">${wd.svg}</g>`);
  }
  const cards = (st.cards || []).map((c, i) => storyCard({ uid: `k${i}-${uid}`, rawFile, crop: cropFor(c.crop, lang), ...at(c.at) }));
  for (const c of cards) body.push(c.svg);

  if (cat && (cat.onCard !== undefined || cat.front)) {
    const h = cat.w * W * catImage(cat.name).ratio;
    const y = cat.onCard !== undefined ? cards[cat.onCard].top - h * (cat.sink ?? 0.85) : H - h * (cat.bottom ?? 0.9);
    body.push(catSvg(cat, y));
  }
  return body.join("\n  ");
}

function renderStoryPhones(entries, { frames, lang, warnings, loadWatch }) {
  const made = [];
  for (const size of IPHONE_SIZES) {
    const { w: W, h: H } = size;
    const dir = path.join(OUT_DIR, size.dir);
    fs.mkdirSync(dir, { recursive: true });
    const keep = new Set(entries.map(({ shot, i }) => `${String(i + 1).padStart(2, "0")}-${shot.id}.png`));
    for (const f of fs.readdirSync(dir)) if (f.endsWith(".png") && !keep.has(f)) fs.rmSync(path.join(dir, f));

    const titleSize = storyTitleSize(entries.map((e) => e.shot), W * STORY_TYPE.title, W * (1 - 2 * STORY_TYPE.mx));
    const bodies = [];
    entries.forEach(({ shot }, n) => {
      const rawFile = path.join(RAW_DIR, "iphone", rawTheme(shot), `${shot.id}.png`);
      if (!fs.existsSync(rawFile)) {
        warnings.push(`story: missing raw ${short(rawFile)} — slide ${n + 1} drawn without its phone`);
        return;
      }
      const { w, h } = readPngSize(rawFile);
      const img = { href: dataUri(rawFile), w, h };
      const watchImg = shot.layout === "phone-watch" ? loadWatch(shot.watch || shot.id) : null;
      bodies.push(storySlideBody({ shot, ox: n * W, W, H, titleSize, img, rawFile, watchImg, frames, lang }));
    });
    const PW = W * entries.length;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${PW}" height="${H}" viewBox="0 0 ${PW} ${H}">${storyDefs(W)}
  <rect width="${PW}" height="${H}" fill="${STORY.bg}"/>
  ${bodies.join("\n  ")}
</svg>`;
    const pano = path.join(TMP, `panorama-${size.dir}.png`);
    rasterize(svg, { W: PW, H, out: pano, bg: STORY.bg, tag: `pano-${size.dir}` });
    entries.forEach(({ shot, i }, n) => {
      const name = `${String(i + 1).padStart(2, "0")}-${shot.id}.png`;
      const out = path.join(dir, name);
      execFileSync(MAGICK, [pano, "-crop", `${W}x${H}+${n * W}+0`, "+repage", "-alpha", "off", "-strip", out], { stdio: "pipe" });
      const v = verify(out, W, H);
      console.log(`${v.ok ? "ok  " : "BAD "} ${path.join(size.dir, name)}  ${v.detail}`);
      if (!v.ok) warnings.push(`${out} is ${v.detail}`);
      if (size.dir === "iphone-6.9") made.push(out);
    });
    fs.rmSync(pano, { force: true });
  }
  return made;
}

function buildStorySlide({ shot, W, H, device, phoneImg, rawFile, frames, titleSize, lang }) {
  if (device.key === "phone") {
    const body = storySlideBody({ shot: { ...shot, story: shot.story || {} }, ox: 0, W, H, titleSize, img: phoneImg, rawFile, watchImg: null, frames, lang });
    return { bg: STORY.bg, svg: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${storyDefs(W)}<rect width="${W}" height="${H}" fill="${STORY.bg}"/>${body}</svg>` };
  }
  const uid = `${shot.id}-${W}`;
  const col = W * 0.8;
  const duo = device.key === "duo";
  const text = storyText({ shot, x: W / 2, y: H * 0.06, W: W * (duo ? 0.8 : 0.62), size: titleSize, align: "middle", width: col });
  const dw = W * (duo ? 0.74 : 0.78);
  const top = H * 0.06 + text.h + H * 0.05;
  const d = device.render({ uid, x: (W - dw) / 2, y: top, w: dw, href: phoneImg.href, imgW: phoneImg.w, imgH: phoneImg.h, extrude: STORY.extrude });
  const body = [text.svg];
  const lift = duo ? shot.story?.cards?.[0] : null;
  const liftRaw = lift && path.join(RAW_DIR, "iphone", rawTheme(shot), `${shot.id}.png`);
  const cat = shot.story?.cat;
  const catW = W * 0.24;
  const catLayer = cat ? storyCat({ name: cat.name, x: -W * 0.02, y: H - catW * catImage(cat.name).ratio * 0.85, w: catW }) : "";
  body.push(d.svg, catLayer);
  if (lift && fs.existsSync(liftRaw)) {
    const rot = lift.at?.[3] ?? 0;
    body.push(storyCard({ uid: `dk-${uid}`, rawFile: liftRaw, crop: cropFor(lift.crop, lang), cx: W / 2 + Math.sign(rot || 1) * W * 0.03, cy: top + d.h * 0.58, w: W * 0.86, rot: rot * 0.6 }).svg);
  }
  return {
    bg: STORY.bg,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${storyDefs(W)}
  <defs><linearGradient id="g-frame-${uid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3A3A3E"/><stop offset="0.08" stop-color="${BRAND.bezel}"/><stop offset="0.9" stop-color="#101012"/><stop offset="1" stop-color="#2F2F33"/></linearGradient></defs>
  <rect width="${W}" height="${H}" fill="${STORY.bg}"/>
  ${body.join("\n  ")}
</svg>`,
  };
}

function buildStoryCreative({ size, slogan, line, left, right, catName, frames }) {
  const { w: W, h: H, safe } = size;
  const cx = safe.x + safe.w / 2;
  const ts = Math.min(safe.h * 0.34, storyTitleSize([{ title: slogan }], safe.h * 0.34, safe.w * 0.96));
  const lines = String(slogan).split("\n");
  const blockH = ts * lines.length + ts * 0.5;
  let y = safe.y + (safe.h - blockH) / 2 - ts * 0.15;
  const body = [];
  for (const l of lines) {
    y += ts * 0.8;
    body.push(`<text x="${cx}" y="${y.toFixed(1)}" text-anchor="middle" font-family="${SERIF}" font-weight="700" font-size="${ts.toFixed(1)}" letter-spacing="${(-ts * 0.025).toFixed(2)}" fill="${STORY.ink}">${richLine(l, STORY.accent)}</text>`);
    y += ts * 0.2;
  }
  if (line) body.push(`<text x="${cx}" y="${(y + ts * 0.5).toFixed(1)}" text-anchor="middle" font-family="${FONT}" font-weight="500" font-size="${(ts * 0.3).toFixed(1)}" fill="${STORY.sub}">${esc(line)}</text>`);

  const side = Math.min(safe.x, W - safe.x - safe.w);
  const pw = Math.min(side * 0.82, W * 0.2);
  const ph = phoneHeightFor(pw);
  const cy = Math.max(H * 0.14, safe.y - ph * 0.12) + ph / 2;
  const devices = [];
  const moving = [];
  for (const [f, sgn] of [[left, -1], [right, 1]]) {
    if (!f) continue;
    const pcx = sgn < 0 ? safe.x - side / 2 - pw * 0.02 : safe.x + safe.w + side / 2 + pw * 0.02;
    moving.push({ kind: "phone", sgn, start: devices.length });
    devices.push(storyPhone({ uid: `cr-${f.id}-${W}`, cx: pcx, cy, w: pw, rot: sgn * 8, img: f.img, frames }));
    if (f.crop) {
      const rot = sgn * 8;
      const a = (rot * Math.PI) / 180;
      const dx = -sgn * pw * 0.06;
      const dy = ((f.crop[1] + f.crop[3] / 2) / readPngSize(f.rawFile).h - 0.5) * ph - ph * 0.012;
      moving.push({ kind: "card", sgn, start: devices.length });
      devices.push(storyCard({ uid: `crk-${f.id}-${W}`, rawFile: f.rawFile, crop: f.crop, cx: pcx + dx * Math.cos(a) - dy * Math.sin(a), cy: cy + dx * Math.sin(a) + dy * Math.cos(a), w: pw * 1.04, rot: sgn * 4 }).svg);
    }
  }
  const catW = safe.w * 0.32;
  const catLayer = catName ? storyCat({ name: catName, x: cx - catW / 2, y: H - catW * catImage(catName).ratio * 0.78, w: catW }) : "";
  const wrap = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${storyDefs(pw * 4)}
  ${inner}
</svg>`;
  const svg = wrap(`<rect width="${W}" height="${H}" fill="${STORY.bg}"/>
  ${devices.join("\n  ")}
  ${catLayer}
  ${body.join("\n  ")}`);
  const layers = moving.map((m) => ({ ...m, svg: wrap(devices[m.start]) }));
  return { svg, layers, top: wrap(`${catLayer}\n  ${body.join("\n  ")}`) };
}

const LOOP = { seconds: 12, fps: 30, phone: { period: 6, amp: 0.006 }, card: { period: 4, amp: 0.01 } };

function creativeLoop({ layers, top, W, H, out, tag }) {
  const files = [];
  const layer = (svg, name) => {
    const f = path.join(TMP, `${tag}-${name}.png`);
    rasterizeLayer(svg, { W, H, out: f, tag: `${tag}-${name}` });
    files.push(f);
    return f;
  };
  const inputs = layers.map((l, i) => layer(l.svg, `l${i}`));
  const topFile = layer(top, "top");
  const args = ["-y", "-f", "lavfi", "-i", `color=c=${STORY.bg.replace("#", "0x")}:s=${W}x${H}:r=${LOOP.fps}:d=${LOOP.seconds}`];
  for (const f of [...inputs, topFile]) args.push("-loop", "1", "-framerate", String(LOOP.fps), "-i", f);
  const chain = [];
  let last = "0:v";
  layers.forEach((l, i) => {
    const m = LOOP[l.kind];
    const phase = (l.sgn < 0 ? 0 : Math.PI) + (l.kind === "card" ? Math.PI / 2 : 0);
    const amp = (H * m.amp).toFixed(1);
    chain.push(`[${last}][${i + 1}:v]overlay=x=0:y='${amp}*sin(2*PI*t/${m.period}+${phase.toFixed(3)})':eval=frame:shortest=1[v${i}]`);
    last = `v${i}`;
  });
  chain.push(`[${last}][${layers.length + 1}:v]overlay=0:0:shortest=1,format=yuv420p[out]`);
  args.push("-filter_complex", chain.join(";"), "-map", "[out]", "-t", String(LOOP.seconds), "-r", String(LOOP.fps), "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-profile:v", "high", "-movflags", "+faststart", "-an", out);
  execFileSync("ffmpeg", args, { stdio: "pipe" });
  for (const f of files) fs.rmSync(f, { force: true });
}

function rasterizeLayer(svg, { W, H, out, tag }) {
  const svgPath = path.join(TMP, `${tag}.svg`);
  const assets = externalize(svg, svgPath, tag);
  fs.writeFileSync(svgPath, assets.svg);
  execFileSync(RSVG, ["-w", String(W), "-h", String(H), "--format", "png", "-o", out, svgPath], { stdio: "pipe" });
  fs.rmSync(svgPath, { force: true });
  for (const f of assets.files) fs.rmSync(f, { force: true });
}

const CREATIVE_SIZES = [
  { file: "header-21x9", video: true, w: 3840, h: 1646, safe: { x: 1097, y: 493, w: 1646, h: 661 }, stage: { w: 0.8, labelY: 0.25, phone: 0.92, watch: false }, label: "product page header (21:9)" },
  { file: "search-results-3x2", video: true, w: 3840, h: 2560, safe: { x: 836, y: 765, w: 2168, h: 1030 }, stage: { w: 0.84, labelY: 0.1, phone: 0.92, watchAt: 0.3 }, label: "search results (3:2)" },
  { file: "universal-16x9", w: 5244, h: 2950, safe: { x: 1921, y: 660, w: 1402, h: 962 }, stage: { w: 0.8, labelY: 0.14, phone: 0.92, watchAt: 0.3 }, label: "header or search results (16:9)" },
];

function buildCreative({ size, features }) {
  const { w: W, h: H, safe } = size;
  const uid = `c-${W}x${H}`;
  const n = features.length;
  const stage = { x: (W * (1 - size.stage.w)) / 2, w: W * size.stage.w };
  const col = stage.w / n;
  const pw = col * size.stage.phone;
  const maxW = col * 0.84;
  const track = (ts) => -ts * 0.015;
  const measure = (x, ts) => textWidth(x, ts, true, track(ts)) * 1.12;
  const flat = (t) => t.replace(/\s*\n\s*/g, " ");
  const top = col * 0.1;
  const fits = (ts, rows) => features.every((f) => {
    const l = rows === 1 ? [flat(f.title)] : balancedWrap(f.title, maxW, ts, true, track(ts));
    return l.length <= rows && l.every((x) => measure(x, ts) <= maxW);
  });
  const largest = (rows) => { let ts = top; while (!fits(ts, rows) && ts > 1) ts *= 0.97; return ts; };
  const one = largest(1);
  const rows = one >= top * 0.7 ? 1 : 2;
  const ts = rows === 1 ? one : largest(2);
  const lines = features.map((f) => (rows === 1 ? [flat(f.title)] : balancedWrap(f.title, maxW, ts, true, track(ts))));
  const lineH = ts * 1.15;
  const height = Math.max(...lines.map((l) => l.length));
  const barH = Math.max(4, ts * 0.09);
  const labelTop = H * size.stage.labelY;
  const textTop = labelTop + barH + ts * 0.55;
  const phoneTop = textTop + height * lineH + ts * 0.6;

  const defs = [];
  const bands = [];
  const body = [];
  features.forEach((f, i) => {
    const { bg, text, accent } = f.colors;
    const dark = isDarkBg(bg);
    const band = dark ? bg : blend(bg, accent, 0.14);
    const x0 = i === 0 ? 0 : stage.x + col * i;
    const x1 = i === n - 1 ? W : stage.x + col * (i + 1);
    defs.push(`<linearGradient id="g-band-${uid}-${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${shade(band, dark ? 0.05 : 0.03)}"/><stop offset="1" stop-color="${shade(band, dark ? -0.2 : -0.08)}"/></linearGradient>`);
    bands.push(`<rect x="${x0.toFixed(2)}" y="0" width="${(x1 - x0).toFixed(2)}" height="${H}" fill="url(#g-band-${uid}-${i})"/>`);

    const px = stage.x + col * (i + 0.5) - pw / 2;
    body.push(`<rect x="${px.toFixed(2)}" y="${labelTop.toFixed(2)}" width="${(ts * 0.9).toFixed(2)}" height="${barH.toFixed(2)}" rx="${(barH / 2).toFixed(2)}" fill="${accent}"/>`);
    lines[i].forEach((line, k) => {
      const y = textTop + (k + 0.8) * lineH;
      body.push(`<text x="${px.toFixed(2)}" y="${y.toFixed(2)}" font-family="${FONT}" font-size="${ts.toFixed(2)}" font-weight="700" letter-spacing="${track(ts).toFixed(2)}" fill="${text}">${esc(line)}</text>`);
    });
    body.push(phone({ uid: `${uid}-p${i}`, x: px, y: phoneTop, w: pw, href: f.img.href, frameHref: f.frame, imgW: f.img.w, imgH: f.img.h }).svg);
    if (f.watch && size.stage.watch !== false) {
      const ww = pw * 0.58;
      const wd = watchDevice({ uid: `${uid}-w${i}`, x: px - ww * 0.42, y: phoneTop + phoneHeightFor(pw) * size.stage.watchAt, w: ww, href: f.watch.href, frameHref: f.watchFrame, imgW: f.watch.w, imgH: f.watch.h });
      if (wd.defs) defs.push(wd.defs);
      body.push(wd.svg);
    }
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>${defs.join("")}
    <filter id="f-shadow" x="-40%" y="-40%" width="180%" height="180%">
      <feGaussianBlur stdDeviation="${(pw * 0.03).toFixed(2)}"/>
    </filter>
  </defs>
  ${bands.join("\n  ")}
  ${body.join("\n  ")}
</svg>`;
}

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "kopiyka-frame-"));

function rasterize(svg, { W, H, out, bg, tag }) {
  const svgPath = KEEP_SVG ? out.replace(/\.png$/, ".svg") : path.join(TMP, `${tag}.svg`);
  const assets = externalize(svg, svgPath, tag);
  fs.writeFileSync(svgPath, assets.svg);
  const rawPng = path.join(TMP, `${tag}.png`);
  execFileSync(RSVG, ["-w", String(W), "-h", String(H), "-b", bg, "--format", "png", "-o", rawPng, svgPath], { stdio: "pipe" });
  execFileSync(MAGICK, [rawPng, "-background", bg, "-flatten", "-alpha", "off", "-colorspace", "sRGB", "-strip", out], { stdio: "pipe" });
  fs.rmSync(rawPng, { force: true });
  if (!KEEP_SVG) fs.rmSync(svgPath, { force: true });
  for (const f of assets.files) fs.rmSync(f, { force: true });
}

function externalize(svg, svgPath, tag) {
  if (svg.length < 8e6) return { svg, files: [] };
  const names = new Map();
  const files = [];
  const out = svg.replace(/data:image\/png;base64,[A-Za-z0-9+/=]+/g, (uri) => {
    if (!names.has(uri)) {
      const name = `${tag}-asset-${names.size}.png`;
      const file = path.join(path.dirname(svgPath), name);
      fs.writeFileSync(file, Buffer.from(uri.slice(uri.indexOf(",") + 1), "base64"));
      names.set(uri, name);
      files.push(file);
    }
    return names.get(uri);
  });
  return { svg: out, files };
}

function rasterizeAlpha(svg, { W, H, out, tag }) {
  const svgPath = KEEP_SVG ? out.replace(/\.png$/, ".svg") : path.join(TMP, `${tag}.svg`);
  fs.writeFileSync(svgPath, svg);
  const rawPng = path.join(TMP, `${tag}.png`);
  execFileSync(RSVG, ["-w", String(W), "-h", String(H), "--format", "png", "-o", rawPng, svgPath], { stdio: "pipe" });
  execFileSync(MAGICK, [rawPng, "-strip", "-define", "png:compression-level=9", out], { stdio: "pipe" });
  fs.rmSync(rawPng, { force: true });
  if (!KEEP_SVG) fs.rmSync(svgPath, { force: true });
}

function verify(file, W, H, { alpha = false } = {}) {
  const out = execFileSync(MAGICK, ["identify", "-format", "%w %h %[channels]", file], { encoding: "utf8" }).trim();
  const [w, h, channels] = out.split(/\s+/);
  const hasAlpha = /a$/.test(channels);
  const ok = Number(w) === W && Number(h) === H && hasAlpha === alpha;
  return { ok, detail: `${w}x${h} ${channels}` };
}

function main() {
  if (!RSVG) throw new Error("rsvg-convert not found (brew install librsvg)");
  if (!MAGICK) throw new Error("magick not found (brew install imagemagick)");
  if (!fs.existsSync(SHOTS_FILE)) throw new Error(`shot list not found: ${SHOTS_FILE}`);
  const shotList = JSON.parse(fs.readFileSync(SHOTS_FILE, "utf8"));
  for (const [i, lang] of LANGS.entries()) {
    if (i) console.log("");
    RAW_DIR = path.join(RAW_ROOT, lang.code);
    OUT_DIR = path.join(OUT_ROOT, lang.store);
    if (!fs.existsSync(RAW_DIR)) {
      console.warn(`warn ${lang.code}: no raw captures in ${short(RAW_DIR)} — capture them with scripts/screenshots/capture.sh --lang ${lang.code}`);
      continue;
    }
    frameLanguage(shotList, lang);
  }
}

function frameLanguage(shotList, lang) {
  const warnings = [];
  const shots = localize(shotList, lang.code, warnings);
  const STYLE = shotList.style || "classic";
  const watchShots = CREATIVE_ONLY ? [] : (shots.watch || []).filter((s) => !ONLY_SET || ONLY_SET.has(s.id));

  console.log(`lang  ${lang.code} (App Store: ${lang.store})`);
  console.log(`raw   ${RAW_DIR}`);
  console.log(`out   ${OUT_DIR}`);
  console.log(`shots ${SHOTS_FILE}\n`);

  const frames = { phone: loadFrame(PHONE_FRAME, warnings), watch: loadFrame(WATCH_FRAME, warnings) };
  if (BARE_PALETTE) {
    renderBare();
    for (const w of warnings) console.warn(`warn ${w}`);
    return;
  }
  const madeSixNine = [];
  const madeExtras = [];

  const watchCache = new Map();
  const loadWatch = (id) => {
    if (watchCache.has(id)) return watchCache.get(id);
    const file = path.join(RAW_DIR, "watch", `${id}.png`);
    if (!fs.existsSync(file)) {
      watchCache.set(id, null);
      return null;
    }
    const { w, h } = readPngSize(file);
    const entry = { href: dataUri(file), w, h, file };
    watchCache.set(id, entry);
    return entry;
  };

  function renderSet(list, { device = PHONE_DEVICE, sizes = IPHONE_SIZES, subdir = "", numbered = true, collect = null }) {
    if (CREATIVE_ONLY) return;
    const entries = list
      .map((shot, i) => ({ shot, i }))
      .filter(({ shot }) => device.key === "phone" || shot.layout !== "phone-watch");
    if (!entries.length) return;
    if (STYLE === "story" && device.key === "phone" && numbered) {
      const made = renderStoryPhones(entries, { frames, lang: lang.code, warnings, loadWatch });
      if (collect) collect.push(...made);
      return;
    }
    const storySizes = new Map(sizes.map((s) => [s.dir, device.key !== "phone"
      ? storyTitleSize(entries.map((e) => e.shot), s.w * (device.key === "duo" ? 0.095 : 0.062), s.w * 0.8)
      : storyTitleSize(entries.map((e) => e.shot), s.w * STORY_TYPE.title, s.w * (1 - 2 * STORY_TYPE.mx))]));
    const tops = new Map(sizes.map((s) => [s.dir, deviceTopFor(entries.map((e) => e.shot), s.w, s.h, device.type)]));
    for (const size of sizes) fs.mkdirSync(path.join(OUT_DIR, subdir, size.dir), { recursive: true });
    if (numbered) {
      const keep = new Set(entries.map(({ shot, i }) => `${String(i + 1).padStart(2, "0")}-${shot.id}.png`));
      for (const size of sizes) {
        const dir = path.join(OUT_DIR, subdir, size.dir);
        for (const f of fs.readdirSync(dir)) {
          if (f.endsWith(".png") && !keep.has(f)) fs.rmSync(path.join(dir, f));
        }
      }
    }

    for (const { shot, i } of entries) {
      if (ONLY_SET && !ONLY_SET.has(shot.id)) continue;
      const name = numbered ? `${String(i + 1).padStart(2, "0")}-${shot.id}` : shot.id;
      const theme = shot.theme === "dark" ? "dark" : "light";
      const rawFile = path.join(RAW_DIR, device.raw, theme, `${shot.id}.png`);
      if (!fs.existsSync(rawFile)) {
        warnings.push(`skip ${path.join(subdir, name)} (${device.key}): missing raw ${short(rawFile)}`);
        continue;
      }
      const { w: iw, h: ih } = readPngSize(rawFile);
      if (iw !== device.screen.w || ih !== device.screen.h) {
        warnings.push(`note ${name}: raw is ${iw}x${ih}, expected ${device.screen.w}x${device.screen.h} (framed anyway)`);
      }
      const phoneImg = { href: dataUri(rawFile), w: iw, h: ih };

      let watchImg = null;
      if (shot.layout === "phone-watch") {
        watchImg = loadWatch(shot.watch || shot.id);
        if (!watchImg) {
          warnings.push(`skip ${name}: missing raw watch shot "${shot.watch || shot.id}"`);
          continue;
        }
      }

      for (const size of sizes) {
        const rel = path.join(subdir, size.dir, `${name}.png`);
        const out = path.join(OUT_DIR, rel);
        const { svg, bg } = STYLE === "story"
          ? buildStorySlide({ shot, W: size.w, H: size.h, device, phoneImg, rawFile, frames, titleSize: storySizes.get(size.dir), lang: lang.code })
          : buildSlide({ shot, W: size.w, H: size.h, device, phoneImg, watchImg, deviceTop: tops.get(size.dir), frames });
        rasterize(svg, { W: size.w, H: size.h, out, bg, tag: `${name}-${size.w}` });
        const v = verify(out, size.w, size.h);
        console.log(`${v.ok ? "ok  " : "BAD "} ${rel}  ${v.detail}`);
        if (!v.ok) warnings.push(`${out} is ${v.detail}`);
        if (collect && size.dir === "iphone-6.9") collect.push(out);
      }
    }
  }

  renderSet(shots.iphone || [], { collect: madeSixNine });
  if ((shots.extras || []).length) {
    console.log("");
    renderSet(shots.extras, { subdir: "extras", numbered: false, collect: madeExtras });
  }

  if (IPAD) {
    const ipadRaw = path.join(RAW_DIR, IPAD_DEVICE.raw);
    if (!fs.existsSync(ipadRaw)) {
      warnings.push(`iPad set skipped: nothing in ${short(ipadRaw)} — capture it with scripts/screenshots/capture.sh --ipad`);
    } else {
      console.log("");
      renderSet(shots.iphone || [], { device: IPAD_DEVICE, sizes: IPAD_SIZES });
      if ((shots.extras || []).length) {
        renderSet(shots.extras, { device: IPAD_DEVICE, sizes: IPAD_SIZES, subdir: "extras", numbered: false });
      }
    }
  }

  if (IPAD && shotList.style === "story") {
    const duoRaw = path.join(RAW_DIR, DUO_DEVICE.raw);
    if (!fs.existsSync(duoRaw)) {
      warnings.push(`iPhone Duo set skipped: nothing in ${short(duoRaw)} — capture it with bun run screenshots:duo`);
    } else {
      console.log("");
      renderSet(shots.iphone || [], { device: DUO_DEVICE, sizes: DUO_SIZES });
    }
  }

  if (watchShots.length) {
    const watchOut = path.join(OUT_DIR, "watch");
    fs.mkdirSync(watchOut, { recursive: true });
    console.log("");
    for (const [i, shot] of (shots.watch || []).entries()) {
      if (!watchShots.includes(shot)) continue;
      const nn = String(i + 1).padStart(2, "0");
      const rawFile = path.join(RAW_DIR, "watch", `${shot.id}.png`);
      if (!fs.existsSync(rawFile)) {
        warnings.push(`skip watch/${nn}-${shot.id}: missing raw ${short(rawFile)}`);
        continue;
      }
      const { w, h } = readPngSize(rawFile);
      const slot = WATCH_SIZES.find((s) => s.w === w && s.h === h);
      if (!slot) {
        const accepted = WATCH_SIZES.map((s) => `${s.w}x${s.h} ${s.label}`).join(", ");
        throw new Error(`watch/${shot.id}.png is ${w}x${h}, which App Store Connect does not accept. Accepted: ${accepted}`);
      }
      const out = path.join(watchOut, `${nn}-${shot.id}.png`);
      execFileSync(MAGICK, [rawFile, "-background", "black", "-flatten", "-alpha", "off", "-colorspace", "sRGB", "-strip", out], { stdio: "pipe" });
      const v = verify(out, w, h);
      console.log(`${v.ok ? "ok  " : "BAD "} watch/${nn}-${shot.id}.png  ${v.detail}  -> ${slot.w}x${slot.h} ${slot.label}`);
      if (!v.ok) warnings.push(`${out} is ${v.detail}`);
    }
  }

  function renderBare() {
    const phoneShots = [...(shots.iphone || []), ...(shots.extras || [])];
    const bareDir = BARE_PALETTE ? `bare-${BARE_PALETTE}` : "bare";
    const bareTheme = (theme) => (BARE_PALETTE ? `${BARE_PALETTE}-${theme}` : theme);
    const outPhone = path.join(OUT_DIR, bareDir, "iphone");
    const outWatch = path.join(OUT_DIR, bareDir, "watch");
    if (!frames.phone) {
      warnings.push("bare iPhone set skipped: no bezel PNG (there is no drawn fallback for it)");
    } else {
      fs.mkdirSync(outPhone, { recursive: true });
      console.log("");
      for (const shot of phoneShots) {
        if (ONLY_SET && !ONLY_SET.has(shot.id)) continue;
        const theme = (shot.site ?? shot.theme) === "dark" ? "dark" : "light";
        const rawFile = path.join(RAW_DIR, "iphone", bareTheme(theme), `${shot.id}.png`);
        if (!fs.existsSync(rawFile)) {
          if (!BARE_PALETTE) warnings.push(`skip bare/iphone/${shot.id}: missing raw ${short(rawFile)}`);
          continue;
        }
        const { W, H, svg } = bareSvg("phone", { href: dataUri(rawFile), frameHref: frames.phone });
        const out = path.join(outPhone, `${shot.id}.png`);
        rasterizeAlpha(svg, { W, H, out, tag: `bare-${shot.id}` });
        const v = verify(out, W, H, { alpha: true });
        console.log(`${v.ok ? "ok  " : "BAD "} bare/iphone/${shot.id}.png  ${v.detail}`);
        if (!v.ok) warnings.push(`${out} is ${v.detail}, expected ${W}x${H} with alpha`);
      }
    }

    const ipadRaw = path.join(RAW_DIR, IPAD_DEVICE.raw);
    if (!IPAD || !fs.existsSync(ipadRaw)) {
      warnings.push(`bare iPad set skipped: nothing in ${short(ipadRaw)}`);
    } else {
      const outIpad = path.join(OUT_DIR, bareDir, "ipad");
      fs.mkdirSync(outIpad, { recursive: true });
      for (const shot of phoneShots) {
        if (ONLY_SET && !ONLY_SET.has(shot.id)) continue;
        if (shot.layout === "phone-watch") continue;
        const theme = shot.theme === "dark" ? "dark" : "light";
        const rawFile = path.join(ipadRaw, bareTheme(theme), `${shot.id}.png`);
        if (!fs.existsSync(rawFile)) {
          if (!BARE_PALETTE) warnings.push(`skip bare/ipad/${shot.id}: missing raw ${short(rawFile)}`);
          continue;
        }
        const { W, H, svg } = bareIpadSvg({ href: dataUri(rawFile) });
        const out = path.join(outIpad, `${shot.id}.png`);
        rasterizeAlpha(svg, { W, H, out, tag: `bare-ipad-${shot.id}` });
        const v = verify(out, W, H, { alpha: true });
        console.log(`${v.ok ? "ok  " : "BAD "} bare/ipad/${shot.id}.png  ${v.detail}`);
        if (!v.ok) warnings.push(`${out} is ${v.detail}, expected ${W}x${H} with alpha`);
      }
    }

    if (BARE_PALETTE) return;
    if (!frames.watch) {
      warnings.push("bare watch set skipped: no bezel PNG (there is no drawn fallback for it)");
      return;
    }
    fs.mkdirSync(outWatch, { recursive: true });
    for (const shot of shots.watch || []) {
      if (ONLY_SET && !ONLY_SET.has(shot.id)) continue;
      const rawFile = path.join(RAW_DIR, "watch", `${shot.id}.png`);
      if (!fs.existsSync(rawFile)) {
        warnings.push(`skip bare/watch/${shot.id}: missing raw ${short(rawFile)}`);
        continue;
      }
      const { W, H, svg } = bareSvg("watch", { href: dataUri(rawFile), frameHref: frames.watch });
      const out = path.join(outWatch, `${shot.id}.png`);
      rasterizeAlpha(svg, { W, H, out, tag: `bare-watch-${shot.id}` });
      const v = verify(out, W, H, { alpha: true });
      console.log(`${v.ok ? "ok  " : "BAD "} bare/watch/${shot.id}.png  ${v.detail}`);
      if (!v.ok) warnings.push(`${out} is ${v.detail}, expected ${W}x${H} with alpha`);
    }
  }

  if (BARE) renderBare();

  const creative = shots.creative;
  if (CREATIVE && creative && !ONLY_SET && STYLE === "story") {
    const side = (f) => {
      if (!f) return null;
      const rawFile = path.join(RAW_DIR, "iphone", rawTheme({ ...f, theme: f.theme ?? "light" }), `${f.id}.png`);
      if (!fs.existsSync(rawFile)) {
        warnings.push(`creative: missing raw ${short(rawFile)}; that phone is left out`);
        return null;
      }
      const { w, h } = readPngSize(rawFile);
      return { id: f.id, rawFile, img: { href: dataUri(rawFile), w, h }, crop: f.crop ? cropFor(f.crop, lang.code) : null };
    };
    const left = side(creative.left);
    const right = side(creative.right);
    const outDir = path.join(OUT_DIR, "creative");
    fs.mkdirSync(outDir, { recursive: true });
    console.log("");
    for (const size of CREATIVE_SIZES) {
      const { svg, layers, top } = buildStoryCreative({ size, slogan: creative.slogan, line: creative.line, left, right, catName: creative.cat, frames });
      if (size.video) {
        const mp4 = path.join(outDir, `${size.file}.mp4`);
        creativeLoop({ layers, top, W: size.w, H: size.h, out: mp4, tag: `loop-${size.file}` });
        console.log(`ok   creative/${size.file}.mp4  ${size.w}x${size.h} ${LOOP.seconds}s ${LOOP.fps}fps loop  -> ${size.label}`);
      }
      const out = path.join(outDir, `${size.file}.png`);
      rasterize(svg, { W: size.w, H: size.h, out, bg: STORY.bg, tag: `creative-${size.file}` });
      const v = verify(out, size.w, size.h);
      console.log(`${v.ok ? "ok  " : "BAD "} creative/${size.file}.png  ${v.detail}  -> ${size.label}`);
      if (!v.ok) warnings.push(`${out} is ${v.detail}`);
    }
  } else if (CREATIVE && creative && !ONLY_SET) {
    const features = [];
    for (const { id, title, palette = "graphite", theme = "light", watch } of creative.features || []) {
      const colors = THEMES[palette]?.[theme];
      if (!colors) throw new Error(`creative: no colour theme "${palette}" (${theme}) in packages/core/src/themes.ts`);
      const dir = palette === "graphite" ? theme : `${palette}-${theme}`;
      const rawFile = path.join(RAW_DIR, "iphone", dir, `${id}.png`);
      if (!fs.existsSync(rawFile)) {
        warnings.push(`creative: missing raw ${short(rawFile)} — capture.sh --phone --palette ${palette} --theme ${theme} --only ${id}; left out`);
        continue;
      }
      const { w, h } = readPngSize(rawFile);
      const watchImg = watch ? loadWatch(watch) : null;
      if (watch && !watchImg) warnings.push(`creative: missing raw watch shot "${watch}", drawn without it`);
      features.push({ title, colors, img: { href: dataUri(rawFile), w, h }, frame: frames.phone, watch: watchImg, watchFrame: frames.watch });
    }
    if (!features.length) {
      warnings.push("creative assets skipped: none of their phone captures exist");
    } else {
      const outDir = path.join(OUT_DIR, "creative");
      fs.mkdirSync(outDir, { recursive: true });
      console.log("");
      const bg = features[0].colors.bg;
      for (const size of CREATIVE_SIZES) {
        const svg = buildCreative({ size, features });
        const out = path.join(outDir, `${size.file}.png`);
        rasterize(svg, { W: size.w, H: size.h, out, bg, tag: `creative-${size.file}` });
        const v = verify(out, size.w, size.h);
        console.log(`${v.ok ? "ok  " : "BAD "} creative/${size.file}.png  ${v.detail}  -> ${size.label}`);
        if (!v.ok) warnings.push(`${out} is ${v.detail}`);
      }
    }
  }

  if (CONTACT_SHEET && !CREATIVE_ONLY) {
    const sheet = CONTACT_SHEET === "all" ? [...madeSixNine, ...madeExtras] : madeSixNine;
    if (!sheet.length) {
      warnings.push("contact sheet skipped: nothing rendered");
    } else {
      const out = path.join(OUT_DIR, "contact-sheet.png");
      execFileSync(
        MAGICK,
        [...sheet, "-resize", "x900", "-bordercolor", "#D8D6D0", "-border", "2", "-background", "#FFFFFF", "+append", "-bordercolor", "#FFFFFF", "-border", "24", "-alpha", "off", "-strip", out],
        { stdio: "pipe" },
      );
      const dims = execFileSync(MAGICK, ["identify", "-format", "%wx%h", out], { encoding: "utf8" });
      console.log(`\nok   contact-sheet.png  ${dims}  (${sheet.length} slides${CONTACT_SHEET === "all" ? ", extras included" : ""})`);
    }
  }

  if (warnings.length) {
    console.log("");
    for (const w of warnings) console.warn(`warn ${w}`);
  }
}

try {
  main();
  fs.rmSync(TMP, { recursive: true, force: true });
} catch (err) {
  fs.rmSync(TMP, { recursive: true, force: true });
  console.error(`\nframe.mjs: ${err.message}`);
  process.exit(1);
}
