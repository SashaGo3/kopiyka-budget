import { File, Paths } from "expo-file-system";
import { exportBackupJson, importBackup, packBundle, unpackBundle, type ImportMode } from "@kopiyka/core";
import { db } from "@/db";
import { mutate } from "@/store";
import { localPhotoNames, photosDirectory } from "@/lib/photos";
import { importSummary } from "@/lib/backup";
import { t } from "@/i18n";

function referencedPhotos(): string[] {
  const wanted = new Set(db.all<{ photo: string }>(`SELECT DISTINCT photo FROM transactions WHERE photo IS NOT NULL AND photo<>''`).map((r) => r.photo));
  return localPhotoNames().filter((n) => wanted.has(n));
}

export interface BundleBuild { bytes: Uint8Array; photos: number }

export function buildBundle(): BundleBuild {
  const images: Record<string, Uint8Array> = {};
  for (const name of referencedPhotos()) {
    try { images[name] = new File(photosDirectory(), name).bytesSync(); } catch { }
  }
  return { bytes: packBundle(exportBackupJson(db), images), photos: Object.keys(images).length };
}

export function writePhotos(photos: Record<string, Uint8Array>): number {
  const dir = photosDirectory();
  if (!dir.exists) dir.create();
  let n = 0;
  for (const [name, data] of Object.entries(photos)) {
    const f = new File(dir, name);
    if (f.exists) continue;
    try { f.write(data); n++; } catch { }
  }
  return n;
}

export interface BundleImport { summary: string; photos: number }

export function importBundle(bytes: Uint8Array, mode: ImportMode = "merge"): BundleImport {
  const { json, photos } = unpackBundle(bytes);
  const r = mutate((d) => importBackup(d, json, { mode }));
  const written = writePhotos(photos);
  return {
    summary: t("data.summary.photosAdded", { summary: importSummary(r, mode), count: written }),
    photos: written,
  };
}

export function bundleFile(day: string): { file: File; photos: number; size: number } {
  const { bytes, photos } = buildBundle();
  const file = new File(Paths.cache, `Kopiyka-${day}.zip`);
  if (file.exists) file.delete();
  file.write(bytes);
  return { file, photos, size: bytes.length };
}
