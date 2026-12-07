import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import { KopiykaError } from "./errors";

export const BUNDLE_BACKUP = "backup.json";
export const BUNDLE_PHOTOS = "photos/";

export function packBundle(backupJson: string, photos: Record<string, Uint8Array>): Uint8Array {
  const files: Record<string, [Uint8Array, { level: 0 | 6 }]> = {
    [BUNDLE_BACKUP]: [strToU8(backupJson), { level: 6 }],
  };
  for (const [name, data] of Object.entries(photos)) files[BUNDLE_PHOTOS + name] = [data, { level: 0 }];
  return zipSync(files);
}

export interface UnpackedBundle { json: string; photos: Record<string, Uint8Array> }

export function unpackBundle(bytes: Uint8Array): UnpackedBundle {
  const entries = unzipSync(bytes);
  const backup = entries[BUNDLE_BACKUP];
  if (!backup) throw new KopiykaError("bundle_without_backup", `This zip has no ${BUNDLE_BACKUP} in it`);
  const photos: Record<string, Uint8Array> = {};
  for (const [path, data] of Object.entries(entries)) {
    if (!path.startsWith(BUNDLE_PHOTOS) || path.endsWith("/")) continue;
    const name = path.slice(BUNDLE_PHOTOS.length);
    if (name && !name.includes("/") && !name.includes("\\") && !name.startsWith(".")) photos[name] = data;
  }
  return { json: strFromU8(backup), photos };
}
