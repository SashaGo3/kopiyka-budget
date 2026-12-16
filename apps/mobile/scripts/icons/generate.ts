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

type Santa = { bg: string; side: string; face: string; hat: string; fold: string; fur: string; furShade: string; stars: string };
const SANTA: Record<string, Santa> = {
  pine: { bg: "#13241C", side: "#3E5647", face: "#F6F0EA", hat: "#D21F2B", fold: "#A3121C", fur: "#FFFFFF", furShade: "#E4DED6", stars: "#F2C49B" },
  red: { bg: "#A60311", side: "#5A0610", face: "#F6F0EA", hat: "#1F6B45", fold: "#124A2F", fur: "#FFFFFF", furShade: "#E4DED6", stars: "#F2C49B" },
  gold: { bg: "#EFE2C8", side: "#CDB98F", face: "#1A2821", hat: "#C8102E", fold: "#930B20", fur: "#FFFFFF", furShade: "#E6D9C2", stars: "#A6762F" },
};

function santaSvg(source: string, v: Santa): string {
  const hat = `<g transform="translate(287,180) rotate(-10) scale(0.9)">` +
    `<path d="M -104,-30 C -104,-120 -60,-196 24,-200 C 104,-204 168,-150 186,-60 C 188,-48 186,-36 180,-28 C 168,-70 140,-118 108,-112 C 108,-84 106,-56 104,-30 Z" fill="${v.hat}"/>` +
    `<path d="M 108,-112 C 140,-118 168,-70 180,-28 C 160,-60 136,-84 112,-88 Z" fill="${v.fold}"/>` +
    `<path d="M -50,-140 C -20,-176 20,-188 56,-184 C 20,-170 -8,-148 -30,-112 Z" fill="${v.fold}" opacity="0.3"/>` +
    `<circle cx="184" cy="-16" r="36" fill="${v.fur}"/><circle cx="192" cy="-6" r="17" fill="${v.furShade}" opacity="0.7"/>` +
    `<path d="M -124,-14 C -126,-44 -64,-56 0,-56 C 64,-56 126,-44 124,-14 C 124,14 64,26 0,26 C -64,26 -124,14 -124,-14 Z" fill="${v.fur}"/>` +
    `<path d="M -110,0 C -60,16 60,16 110,0 C 100,18 60,26 0,26 C -60,26 -100,18 -110,0 Z" fill="${v.furShade}"/></g>`;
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
