import { Alert } from "@/kit/Dialog";
import { KPBridge } from "@/lib/bridge";
import { t } from "@/i18n";

let busy = false;

export async function takePhoto(): Promise<string | null> {
  if (busy) return null;
  busy = true;
  try {
    if (KPBridge.canScanDocument()) {
      try { return await KPBridge.scanDocument(); } catch { }
    }
    return await fromLibrary();
  } finally { busy = false; }
}

export async function choosePicture(): Promise<string | null> {
  if (busy) return null;
  busy = true;
  try { return await fromLibrary(true); } finally { busy = false; }
}

async function fromLibrary(crop = false): Promise<string | null> {
  try {
    const ImagePicker = require("expo-image-picker") as typeof import("expo-image-picker"); // eslint-disable-line @typescript-eslint/no-require-imports
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8, ...(crop ? { allowsEditing: true, aspect: [4, 3] as [number, number] } : null) });
    return r.canceled ? null : r.assets?.[0]?.uri ?? null;
  } catch (e) {
    Alert.alert(t("photo.libraryError"), (e as Error).message);
    return null;
  }
}
