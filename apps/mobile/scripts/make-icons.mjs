#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SIZE = 1024;
const C = SIZE / 2;

const PALETTE = {
  light: { bg: "#141413", face: "#F4F4F1", side: "#4E4E52" },
  dark: { bg: "#0F0F0E", face: "#DCDCD6", side: "#3E3E44" },
  tinted: { bg: null, face: "#E8E8E8", side: "#7A7A7A" },
};

const MARK = { h: 594, w: 137, depth: 94 };
const markBox = ({ h, w, depth }) => ({ width: 0.64 * h + w + depth, height: h + w + depth });
const scaled = (factor) => ({ h: MARK.h * factor, w: MARK.w * factor, depth: MARK.depth * factor });
const fit = (fraction) => (SIZE * fraction) / markBox(MARK).height;
const markRadius = ({ h, w, depth }) => {
  const caps = [];
  for (const t of [-depth / 2, depth / 2])
    for (const x of [-0.3 * h, 0.34 * h])
      for (const y of [-h / 2, h / 2]) caps.push(Math.hypot(x + t, y + t));
  return Math.max(...caps) + w / 2;
};
const fitCircle = (fraction) => (SIZE * fraction) / (2 * markRadius(MARK));

function kay({ h, w }, colour, dx, dy) {
  const half = h / 2, sx = C - 0.3 * h + dx, ax = C + 0.34 * h + dx, cy = C + dy;
  return (
    `<g fill="none" stroke="${colour}" stroke-width="${w.toFixed(1)}" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="M ${sx.toFixed(1)},${(cy - half).toFixed(1)} V ${(cy + half).toFixed(1)}"/>` +
    `<path d="M ${ax.toFixed(1)},${(cy - half).toFixed(1)} L ${(sx + w * 0.1).toFixed(1)},${cy.toFixed(1)} L ${ax.toFixed(1)},${(cy + half).toFixed(1)}"/>` +
    `</g>`
  );
}

function mark(geom, { face, side }, { flat = false, shadow = true } = {}) {
  const o = -geom.depth / 2;
  if (flat) return kay(geom, face, o, o);
  const steps = 40;
  let body = "";
  for (let i = steps; i > 0; i--) {
    const t = i / steps;
    body += kay(geom, side, o + geom.depth * t, o + geom.depth * t);
  }
  const lit = shadow ? `<g filter="url(#lift)">${body}</g>` : body;
  return `${lit}${kay(geom, face, o, o)}`;
}

function svg(body, bg, { filters = true } = {}) {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">` +
    (filters
      ? `<defs><filter id="lift" x="-40%" y="-40%" width="180%" height="180%">` +
        `<feDropShadow dx="8" dy="16" stdDeviation="20" flood-color="#000" flood-opacity="0.30"/>` +
        `</filter></defs>`
      : "") +
    (bg ? `<rect width="${SIZE}" height="${SIZE}" fill="${bg}"/>` : "") +
    body +
    `</svg>`
  );
}

function silhouette(colour) {
  const { h, w } = MARK;
  const o = -MARK.depth / 2;
  const [width, height] = [(0.64 * h + w).toFixed(1), (h + w).toFixed(1)];
  const [x, y] = [(C + o - 0.3 * h - w / 2).toFixed(1), (C + o - h / 2 - w / 2).toFixed(1)];
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" ` +
    `viewBox="${x} ${y} ${width} ${height}">${kay(MARK, colour, o, o)}</svg>`
  );
}

const out = (...p) => resolve(ROOT, ...p);
function png(source, file, width = SIZE) {
  const tmp = `${file}.tmp.svg`;
  writeFileSync(tmp, source);
  execFileSync("rsvg-convert", ["-w", String(width), "-h", String(width), "-o", file, tmp]);
  rmSync(tmp);
}

mkdirSync(out("assets/expo.icon/Assets"), { recursive: true });

writeFileSync(out("assets/images/kopiyka.svg"), svg(mark(MARK, PALETTE.light), PALETTE.light.bg));

for (const [name, tone] of [["kay", PALETTE.light], ["kay-dark", PALETTE.dark]]) {
  writeFileSync(out(`assets/expo.icon/Assets/${name}.svg`), svg(mark(MARK, tone, { shadow: false }), null, { filters: false }));
}
writeFileSync(
  out("assets/expo.icon/icon.json"),
  JSON.stringify(
    {
      "fill-specializations": [
        { value: { solid: srgb(PALETTE.light.bg) } },
        { appearance: "dark", value: { solid: srgb(PALETTE.dark.bg) } },
      ],
      groups: [
        {
          layers: [
            {
              "image-name-specializations": [
                { value: "kay.svg" },
                { appearance: "dark", value: "kay-dark.svg" },
              ],
              name: "kay",
              position: { scale: 1, "translation-in-points": [0, 0] },
            },
          ],
          shadow: { kind: "neutral", opacity: 0 },
          translucency: { enabled: false, value: 0 },
        },
      ],
      "supported-platforms": { circles: ["watchOS"], squares: "shared" },
    },
    null,
    2,
  ) + "\n",
);

png(svg(mark(MARK, PALETTE.light), PALETTE.light.bg), out("assets/images/icon.png"));
png(svg(mark(MARK, PALETTE.dark), PALETTE.dark.bg), out("assets/images/icon-dark.png"));
png(svg(mark(MARK, PALETTE.tinted), "#000000"), out("assets/images/icon-tinted.png"));

const android = scaled(fit(0.61));
png(svg(mark(android, PALETTE.light), null), out("assets/images/android-icon-foreground.png"));
png(svg("", PALETTE.light.bg), out("assets/images/android-icon-background.png"));
png(svg(mark(android, { face: "#FFFFFF" }, { flat: true }), null), out("assets/images/android-icon-monochrome.png"));

png(svg(mark(scaled(fit(0.7)), { face: "#FFFFFF" }, { flat: true }), null), out("assets/images/notification-icon.png"), 96);

png(svg(mark(MARK, PALETTE.light), PALETTE.light.bg), out("assets/images/favicon.png"), 48);

const watch = svg(mark(scaled(fitCircle(0.88)), PALETTE.light, { shadow: false }), PALETTE.light.bg, { filters: false });
png(watch, out("targets/watch/icon.png"));
png(watch, out("targets/watch/Assets.xcassets/AppIcon.appiconset/App-Icon-1024x1024@1x.png"));

mkdirSync(out("targets/watch-widget/Assets.xcassets/Kay.imageset"), { recursive: true });
writeFileSync(out("targets/watch-widget/Assets.xcassets/Kay.imageset/kay.svg"), silhouette("#000000"));

{
  const SPLASH = { light: { bg: "#F4F4F1", text: "#141413" }, dark: { bg: "#141413", text: "#F1F1EE" } };
  const SPLASH_SIDE_OPACITY = 0.35;
  const SPLASH_PX = 3 * 96;
  const { h, w, depth } = MARK;
  const box = { x: C - 0.3 * h - w / 2 - depth / 2, y: C - h / 2 - w / 2 - depth / 2, width: 0.64 * h + w + depth, height: h + w + depth };
  const crop = (body) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${box.width.toFixed(1)}" height="${box.height.toFixed(1)}" ` +
    `viewBox="${box.x.toFixed(1)} ${box.y.toFixed(1)} ${box.width.toFixed(1)} ${box.height.toFixed(1)}">${body}</svg>`;
  const o = -depth / 2;
  const body = (colour) => { let b = ""; for (let i = 40; i > 0; i--) b += kay(MARK, colour, o + (depth * i) / 40, o + (depth * i) / 40); return b; };
  const face = (colour) => kay(MARK, colour, o, o);
  mkdirSync(out("assets/splash"), { recursive: true });
  const write = (source, file) => {
    const tmp = `${file}.tmp.svg`;
    writeFileSync(tmp, source);
    execFileSync("rsvg-convert", ["-w", String(SPLASH_PX), "-o", file, tmp]);
    rmSync(tmp);
  };
  for (const [side, { bg, text }] of Object.entries(SPLASH))
    write(crop(body(blend(text, bg, SPLASH_SIDE_OPACITY)) + face(text)), out(`assets/splash/kay-${side}.png`));
  write(crop(body("#FFFFFF")), out("assets/splash/kay-body.png"));
  write(crop(face("#FFFFFF")), out("assets/splash/kay-face.png"));
}

function blend(fg, bg, alpha) {
  const ch = (hex, i) => parseInt(hex.slice(i, i + 2), 16);
  return "#" + [1, 3, 5].map((i) => Math.round(ch(bg, i) + (ch(fg, i) - ch(bg, i)) * alpha).toString(16).padStart(2, "0")).join("").toUpperCase();
}

function srgb(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return `extended-srgb:${r.toFixed(5)},${g.toFixed(5)},${b.toFixed(5)},1.00000`;
}

console.log("icons written");
