#!/usr/bin/env bun
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DEFAULT_THEME, SEASON_THEME, THEME_IDS, THEMES } from "../../../../packages/core/src/themes";

const ROOT = resolve(dirname(import.meta.path), "../..");
const SOURCE = join(ROOT, "assets/images/kopiyka.svg");
const OUT = join(ROOT, "assets/icons");
const PREVIEW = join(OUT, "preview");
const PREVIEW_SIZE = 180;

const ORIGINAL = { bg: "#141413", side: "#4E4E52", face: "#F4F4F1" };
const MIN_CONTRAST = 3;
const DEPTH = 0.35;

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex = (c: number[]) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase();
function luminance(h: string): number {
  const [r, g, b] = rgb(h).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const mix = (a: string, b: string, t: number) => { const [x, y] = [rgb(a), rgb(b)]; return hex(x.map((v, i) => v + (y[i] - v) * t)); };

export function iconColours(id: (typeof THEME_IDS)[number]) {
  const { bg, accent, text } = THEMES[id].dark;
  const face = contrast(accent, bg) >= MIN_CONTRAST ? accent : text;
  return { bg, face, side: mix(bg, face, DEPTH) };
}

type Santa = { bg: string; side: string; face: string; hat: string; fur: string; stars: string };
const SANTA: Record<string, Santa> = {
  pine: { bg: "#13241C", side: "#3E5647", face: "#F6F0EA", hat: "#D21F2B", fur: "#FFFFFF", stars: "#F2C49B" },
  red: { bg: "#A60311", side: "#5A0610", face: "#F6F0EA", hat: "#1F6B45", fur: "#FFFFFF", stars: "#F2C49B" },
  snow: { bg: "#F4EEE8", side: "#C9BFB4", face: "#1A2821", hat: "#C8102E", fur: "#FFFFFF", stars: "#B27F49" },
};

function santaSvg(source: string, v: Santa): string {
  const hat = `<g transform="translate(287,176) rotate(-4) scale(0.84)">` +
    `<path d="M -92,-18 C -86,-120 -10,-178 92,-176 C 150,-175 196,-150 214,-98 C 176,-128 128,-132 96,-108 C 78,-92 84,-50 92,-18 Z" fill="${v.hat}"/>` +
    `<circle cx="214" cy="-92" r="40" fill="${v.fur}"/>` +
    `<rect x="-112" y="-42" width="224" height="78" rx="39" fill="${v.fur}"/></g>`;
  const stars = [[812, 210, 34], [880, 330, 20], [180, 860, 24]].map(([x, y, r]) =>
    `<path d="M ${x},${y - r} Q ${x},${y} ${x + r},${y} Q ${x},${y} ${x},${y + r} Q ${x},${y} ${x - r},${y} Q ${x},${y} ${x},${y - r} Z" fill="${v.stars}"/>`).join("");
  return source.replaceAll(ORIGINAL.bg, v.bg).replaceAll(ORIGINAL.side, v.side).replaceAll(ORIGINAL.face, v.face)
    .replace("</svg>", `${stars}${hat}</svg>`);
}

function have(cmd: string): boolean {
  return spawnSync("which", [cmd], { stdio: "ignore" }).status === 0;
}

if (import.meta.main) {
  if (!have("rsvg-convert")) { console.error("rsvg-convert not found — brew install librsvg"); process.exit(1); }
  const flatten = have("magick");
  const source = readFileSync(SOURCE, "utf8");
  for (const c of Object.values(ORIGINAL)) {
    if (!source.includes(c)) throw new Error(`${SOURCE} no longer draws in ${c}; update ORIGINAL in this script`);
  }
  mkdirSync(PREVIEW, { recursive: true });
  const tmp = join(OUT, ".tmp.svg");
  try {
    for (const [variant, v] of Object.entries(SANTA)) {
      const id = `${SEASON_THEME}-${variant}`;
      writeFileSync(tmp, santaSvg(source, v));
      for (const [file, size] of [[join(OUT, `${id}.png`), 1024], [join(PREVIEW, `${id}.png`), PREVIEW_SIZE]] as [string, number][]) {
        execFileSync("rsvg-convert", ["-w", String(size), "-h", String(size), "-o", file, tmp]);
        if (flatten) execFileSync("magick", [file, "-background", v.bg, "-alpha", "remove", "-alpha", "off", file]);
      }
      console.log(`${id.padEnd(11)} bg ${v.bg}  letter ${v.face}  hat ${v.hat}`);
    }
    for (const id of THEME_IDS) {
      if (id === SEASON_THEME) continue;
      const primary = id === DEFAULT_THEME;
      const colours = primary ? ORIGINAL : iconColours(id);
      const svg = source
        .replaceAll(ORIGINAL.bg, colours.bg)
        .replaceAll(ORIGINAL.side, colours.side)
        .replaceAll(ORIGINAL.face, colours.face);
      writeFileSync(tmp, svg);
      const outputs: [string, number][] = [[join(PREVIEW, `${id}.png`), PREVIEW_SIZE]];
      if (!primary) outputs.unshift([join(OUT, `${id}.png`), 1024]);
      for (const [file, size] of outputs) {
        execFileSync("rsvg-convert", ["-w", String(size), "-h", String(size), "-o", file, tmp]);
        if (flatten) execFileSync("magick", [file, "-background", colours.bg, "-alpha", "remove", "-alpha", "off", file]);
      }
      const ratio = contrast(colours.face, colours.bg).toFixed(1);
      console.log(`${id.padEnd(11)} bg ${colours.bg}  letter ${colours.face} (${ratio}:1)  depth ${colours.side}`);
    }
  } finally {
    rmSync(tmp, { force: true });
  }
}
