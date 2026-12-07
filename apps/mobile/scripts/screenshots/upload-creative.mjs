#!/usr/bin/env node
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MOBILE_DIR = path.resolve(HERE, "../..");
const FINALS = path.join(MOBILE_DIR, "screenshots/Finals");
const API = "https://api.appstoreconnect.apple.com";

const SLOTS = [
  { placementType: "PRODUCT_PAGE_HEADER_ASSET", file: "header-21x9.png", video: "header-21x9.mp4", label: "header" },
  { placementType: "APP_STORE_SEARCH_RESULTS_ASSET", file: "search-results-3x2.png", video: "search-results-3x2.mp4", label: "search results" },
];
const EDITABLE = new Set(["PREPARE_FOR_SUBMISSION", "DEVELOPER_REJECTED", "REJECTED", "METADATA_REJECTED", "INVALID_BINARY"]);

let version = null, onlyLang = null, dryRun = false;
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a === "--dry-run") dryRun = true;
  else if (a === "--lang") onlyLang = process.argv[++i];
  else if (a.startsWith("--lang=")) onlyLang = a.slice(7);
  else if (a === "-h" || a === "--help") { console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(2, 21).join("\n")); process.exit(0); }
  else if (!a.startsWith("--")) version = a;
  else fail(`unknown flag ${a}`);
}

function fail(msg) { console.error(`✗ ${msg}`); process.exit(1); }

function loadEnv() {
  const file = path.join(MOBILE_DIR, ".env");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}
loadEnv();
const { ASC_KEY_PATH, ASC_KEY_ID, ASC_ISSUER_ID } = process.env;
if (!ASC_KEY_PATH || !ASC_KEY_ID || !ASC_ISSUER_ID) fail("set ASC_KEY_PATH, ASC_KEY_ID and ASC_ISSUER_ID in apps/mobile/.env (see .env.example)");
const KEY = crypto.createPrivateKey(fs.readFileSync(ASC_KEY_PATH.replace(/^~/, process.env.HOME), "utf8"));

let jwt = null, jwtExp = 0;
function token() {
  const now = Math.floor(Date.now() / 1000);
  if (jwt && now < jwtExp - 60) return jwt;
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const head = b64({ alg: "ES256", kid: ASC_KEY_ID, typ: "JWT" });
  jwtExp = now + 15 * 60;
  const body = b64({ iss: ASC_ISSUER_ID, iat: now, exp: jwtExp, aud: "appstoreconnect-v1" });
  const sig = crypto.sign("sha256", Buffer.from(`${head}.${body}`), { key: KEY, dsaEncoding: "ieee-p1363" }).toString("base64url");
  return (jwt = `${head}.${body}.${sig}`);
}

async function api(method, url, body) {
  const res = await fetch(url.startsWith("http") ? url : API + url, {
    method,
    headers: { Authorization: `Bearer ${token()}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const why = (json?.errors ?? []).map((e) => `${e.code}: ${e.detail ?? e.title}`).join("; ") || res.statusText;
    throw new Error(`${method} ${url} → ${res.status} ${why}`);
  }
  return json;
}

function pngSize(file) {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), bytes: b.length, data: b };
}

function videoSize(file) {
  const b = fs.readFileSync(file);
  const [w, h] = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", file], { encoding: "utf8" }).trim().split(",").map(Number);
  return { w, h, bytes: b.length, data: b };
}

const MEDIA = {
  image: { type: "appAssetLibraryImages", list: "images", rel: "image" },
  video: { type: "appAssetLibraryVideos", list: "videos", rel: "video" },
};

const bundleId = JSON.parse(fs.readFileSync(path.join(MOBILE_DIR, "app.json"), "utf8")).expo.ios.bundleIdentifier;

const app = (await api("GET", `/v1/apps?filter[bundleId]=${encodeURIComponent(bundleId)}&fields[apps]=bundleId`)).data[0];
if (!app) fail(`no app with bundle id ${bundleId} on App Store Connect`);

const versions = (await api("GET", `/v1/apps/${app.id}/appStoreVersions?filter[platform]=IOS&limit=20&fields[appStoreVersions]=versionString,appStoreState`)).data;
const target = version
  ? versions.find((v) => v.attributes.versionString === version)
  : versions.find((v) => EDITABLE.has(v.attributes.appStoreState));
if (!target) fail(version ? `no iOS version ${version} on App Store Connect` : "no iOS version open for editing");
if (!EDITABLE.has(target.attributes.appStoreState)) fail(`version ${target.attributes.versionString} is ${target.attributes.appStoreState}: placements can only be added to a version still being prepared`);
console.log(`Creative art → ${bundleId} ${target.attributes.versionString} (${target.attributes.appStoreState})${dryRun ? " — dry run" : ""}`);

const localizations = (await api("GET", `/v1/appStoreVersions/${target.id}/appStoreVersionLocalizations?limit=50&fields[appStoreVersionLocalizations]=locale`)).data;
const library = (await api("GET", `/v1/apps/${app.id}/assetLibrary`)).data;

const ref = (await api("GET", `/v1/appAssetLibraryRefData?fields[appAssetLibraryRefData]=placementTypes,imageSpecs,videoSpecs`)).data[0].attributes;
const specs = new Map([...(ref.imageSpecs ?? []).map((s) => [s.specId, { ...s, kind: "image" }]), ...(ref.videoSpecs ?? []).map((s) => [s.specId, { ...s, kind: "video" }])]);
async function libraryMedia(kind) {
  const out = [];
  let url = `/v1/appAssetLibraries/${library.id}/${MEDIA[kind].list}?filter[category]=CREATIVE_ASSETS&limit=200&include=placements`;
  while (url) { const page = await api("GET", url); out.push(...page.data); url = page.links?.next ?? null; }
  return out;
}

function groupsFor(placementType, w, h, kind) {
  const type = (ref.placementTypes ?? []).find((t) => t.placementTypeId === placementType);
  if (!type) return [];
  return (type.specMappings ?? []).filter((m) => (m.specs ?? []).some((id) => {
    const sp = specs.get(id);
    const d = sp?.kind === kind ? sp.dimensions : null;
    return d && w >= d.minWidth && w <= d.maxWidth && h >= d.minHeight && h <= d.maxHeight;
  })).map((m) => m.placementGroupId);
}

for (const lang of fs.readdirSync(FINALS).sort()) {
  if (onlyLang && lang !== onlyLang) continue;
  if (!fs.statSync(path.join(FINALS, lang)).isDirectory()) continue;
  const loc = localizations.find((l) => l.attributes.locale === lang);
  if (!loc) { console.warn(`  ${lang}: the version has no ${lang} localization — skipped`); continue; }
  for (const slot of SLOTS) {
    const videoFile = slot.video && path.join(FINALS, lang, "creative", slot.video);
    const kind = videoFile && fs.existsSync(videoFile) ? "video" : "image";
    const M = MEDIA[kind];
    const file = kind === "video" ? videoFile : path.join(FINALS, lang, "creative", slot.file);
    if (!fs.existsSync(file)) { console.warn(`  ${lang}: no ${path.relative(MOBILE_DIR, file)} — skipped`); continue; }
    const png = kind === "video" ? videoSize(file) : pngSize(file);
    const fileName = path.basename(file);
    const groups = groupsFor(slot.placementType, png.w, png.h, kind);
    if (!groups.length) {
      console.warn(`  ${lang}: no placement group of ${slot.placementType} takes ${png.w}×${png.h} — skipped. Reference data:`);
      const ids = (ref.placementTypes ?? []).find((t) => t.placementTypeId === slot.placementType)?.specMappings?.flatMap((m) => m.specs ?? []) ?? [];
      for (const id of ids) console.warn(`    ${JSON.stringify(specs.get(id) ?? id)}`);
      continue;
    }
    const group = groups[0];
    const existing = (await api("GET", `/v1/appStoreVersionLocalizations/${loc.id}/placements?filter[placementType]=${slot.placementType}&include=image,video&limit=50`)).data;
    const prefix = `${slot.label} · ${lang} · `;
    const name = `${prefix}${target.attributes.versionString} · ${crypto.createHash("sha256").update(png.data).digest("hex").slice(0, 8)}`;
    const ours = (await libraryMedia(kind)).filter((i) => i.attributes.referenceName?.startsWith(prefix));
    const reuse = ours.find((i) => i.attributes.referenceName === name && !["FAILED", "AWAITING_UPLOAD"].includes(i.attributes.state));
    const placedHere = reuse && existing.some((p) => p.relationships?.[M.rel]?.data?.id === reuse.id);
    const stale = ours.filter((i) => i !== reuse && !(i.relationships?.placements?.data ?? []).length);
    if (dryRun) {
      console.log(`  ${lang} ${slot.label}: ${fileName} ${png.w}×${png.h} → ${slot.placementType} / ${group}${placedHere ? " (already there)" : reuse ? " (uploaded before; placing it)" : existing.length ? ` (replacing ${existing.length})` : ""}${stale.length ? `; clearing ${stale.length} unused` : ""}`);
      continue;
    }
    for (const i of stale) await api("DELETE", `/v1/${M.type}/${i.id}`).catch(() => {});
    if (placedHere) { console.log(`  = ${lang} ${slot.label}: ${fileName} is already there`); continue; }

    let imageId = reuse?.id, state = reuse?.attributes.state;
    if (!reuse) {
      const reserved = (await api("POST", `/v1/${M.type}`, { data: {
        type: M.type,
        attributes: { fileName: `${lang}-${fileName}`, fileSize: png.bytes, category: "CREATIVE_ASSETS", referenceName: name },
        relationships: { assetLibrary: { data: { type: "appAssetLibraries", id: library.id } } },
      } })).data;
      imageId = reserved.id;
      for (const op of reserved.attributes.uploadOperations ?? []) {
        const res = await fetch(op.url, {
          method: op.method,
          headers: Object.fromEntries((op.requestHeaders ?? []).map((h) => [h.name, h.value])),
          body: png.data.subarray(op.offset, op.offset + op.length),
        });
        if (!res.ok) throw new Error(`upload of ${fileName} (${lang}) → ${res.status} ${res.statusText}`);
      }
      await api("PATCH", `/v1/${M.type}/${imageId}`, { data: { type: M.type, id: imageId, attributes: { uploaded: true } } });

      state = "UPLOAD_COMPLETE";
      let details = null;
      for (let i = 0; i < 200 && state === "UPLOAD_COMPLETE"; i++) {
        await new Promise((r) => setTimeout(r, 3000));
        const a = (await api("GET", `/v1/${M.type}/${imageId}`)).data.attributes;
        state = a.state; details = a.stateDetails;
      }
      if (state === "FAILED") throw new Error(`${fileName} (${lang}) failed processing: ${JSON.stringify(details)}`);
    }

    for (const old of existing) await api("DELETE", `/v1/appAssetLibraryPlacements/${old.id}`);
    await api("POST", "/v1/appAssetLibraryPlacements", { data: {
      type: "appAssetLibraryPlacements",
      attributes: { placementType: slot.placementType, placementGroup: group },
      relationships: {
        [M.rel]: { data: { type: M.type, id: imageId } },
        appStoreVersionLocalization: { data: { type: "appStoreVersionLocalizations", id: loc.id } },
      },
    } });
    for (const old of existing) {
      for (const k of ["image", "video"]) {
        const id = old.relationships?.[MEDIA[k].rel]?.data?.id;
        if (id && id !== imageId) await api("DELETE", `/v1/${MEDIA[k].type}/${id}`).catch(() => {});
      }
    }
    console.log(`  ✓ ${lang} ${slot.label}: ${fileName} (${state})${existing.length ? `, replaced ${existing.length}` : ""}`);
  }
}
