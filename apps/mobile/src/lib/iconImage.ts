import * as ImagePicker from "expo-image-picker";
import { SaveFormat, manipulateAsync } from "expo-image-manipulator";

export const ICON_PX = 120;

export async function shrinkIcon(uri: string, alpha: boolean): Promise<string> {
  const r = await manipulateAsync(uri, [{ resize: { width: ICON_PX, height: ICON_PX } }], { format: alpha ? SaveFormat.PNG : SaveFormat.JPEG, compress: 0.85, base64: true });
  if (!r.base64) throw new Error("no image data");
  return `data:image/${alpha ? "png" : "jpeg"};base64,${r.base64}`;
}

export async function iconFromPhotos(): Promise<string | null> {
  const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 1 });
  const uri = res.canceled ? null : res.assets[0]?.uri;
  return uri ? shrinkIcon(uri, false) : null;
}
