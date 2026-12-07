import { Directory, File, Paths } from "expo-file-system";

const dir = () => new Directory(Paths.document, "photos");

export function photoUri(name: string): string { return new File(dir(), name).uri; }

export function keepPhoto(tempUri: string): string {
  const d = dir();
  if (!d.exists) d.create();
  const name = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  new File(tempUri).copy(new File(d, name));
  return name;
}

export function photosDirectory(): Directory { return dir(); }

export function localPhotoNames(): string[] {
  const d = dir();
  if (!d.exists) return [];
  try { return d.list().map((f) => f.name).filter((n) => n.endsWith(".jpg")); } catch { return []; }
}

export function photoPath(name: string): string {
  return decodeURIComponent(new File(dir(), name).uri.replace(/^file:\/\//, ""));
}

export function deletePhoto(name: string | null | undefined): void {
  if (!name) return;
  try { const f = new File(dir(), name); if (f.exists) f.delete(); } catch { }
}
