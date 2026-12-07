import * as Location from "expo-location";
import { getLocationEnabled } from "./settings";

export interface Coords { lat: number; lon: number }

export async function locationStatus(): Promise<"granted" | "denied" | "undetermined"> {
  const cur = await Location.getForegroundPermissionsAsync();
  return cur.granted ? "granted" : cur.canAskAgain ? "undetermined" : "denied";
}

export async function ensureLocationPermission(): Promise<boolean> {
  const cur = await Location.getForegroundPermissionsAsync();
  if (cur.granted) return true;
  if (!cur.canAskAgain) return false;
  return (await Location.requestForegroundPermissionsAsync()).granted;
}

export async function quickLocation(timeoutMs = 4000): Promise<Coords | null> {
  if (!getLocationEnabled()) return null;
  try {
    if (!(await Location.getForegroundPermissionsAsync()).granted) return null;
    const last = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000, requiredAccuracy: 500 });
    if (last) return { lat: last.coords.latitude, lon: last.coords.longitude };
    const fix = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low }),
      new Promise<null>((r) => setTimeout(() => r(null), timeoutMs)),
    ]);
    return fix ? { lat: fix.coords.latitude, lon: fix.coords.longitude } : null;
  } catch { return null; }
}

export async function preciseLocation(timeoutMs = 15_000): Promise<Coords | null> {
  try {
    if (!(await Location.getForegroundPermissionsAsync()).granted) return null;
    const fix = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>((r) => setTimeout(() => r(null), timeoutMs)),
    ]);
    if (fix) return { lat: fix.coords.latitude, lon: fix.coords.longitude };
    const last = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000 });
    return last ? { lat: last.coords.latitude, lon: last.coords.longitude } : null;
  } catch { return null; }
}

export async function placeName(c: Coords, timeoutMs = 3000): Promise<string | null> {
  try {
    const r = await Promise.race([Location.reverseGeocodeAsync({ latitude: c.lat, longitude: c.lon }), new Promise<null>((res) => setTimeout(() => res(null), timeoutMs))]);
    const p = r?.[0];
    if (!p) return null;
    return p.name && p.name !== p.street ? p.name : [p.street, p.streetNumber].filter(Boolean).join(" ") || p.district || p.city || null;
  } catch { return null; }
}

export async function addressCoords(address: string, timeoutMs = 4000): Promise<Coords | null> {
  try {
    if (!(await Location.getForegroundPermissionsAsync()).granted) return null;
    const r = await Promise.race([Location.geocodeAsync(address), new Promise<null>((res) => setTimeout(() => res(null), timeoutMs))]);
    const p = r?.[0];
    return p ? { lat: p.latitude, lon: p.longitude } : null;
  } catch { return null; }
}

export async function cityName(c: Coords, timeoutMs = 3000): Promise<string | null> {
  try {
    const r = await Promise.race([Location.reverseGeocodeAsync({ latitude: c.lat, longitude: c.lon }), new Promise<null>((res) => setTimeout(() => res(null), timeoutMs))]);
    const p = r?.[0];
    return p?.city || p?.subregion || p?.region || p?.country || null;
  } catch { return null; }
}

export async function countryCode(c: Coords, timeoutMs = 3000): Promise<string | null> {
  try {
    const r = await Promise.race([Location.reverseGeocodeAsync({ latitude: c.lat, longitude: c.lon }), new Promise<null>((res) => setTimeout(() => res(null), timeoutMs))]);
    return r?.[0]?.isoCountryCode?.toUpperCase() || null;
  } catch { return null; }
}
