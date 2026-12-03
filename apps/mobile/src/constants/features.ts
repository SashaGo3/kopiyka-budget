import { Platform } from "react-native";

export const AUTOMATION_MIN_IOS = 27;
const iosVersion = Platform.OS === "ios" ? parseFloat(String(Platform.Version)) : 0;
export const SCREENSHOT_BUILD = process.env.EXPO_PUBLIC_SCREENSHOTS === "1";
export const AUTOMATION_SUPPORTED =
  SCREENSHOT_BUILD || Platform.OS !== "ios" || !Number.isFinite(iosVersion) || iosVersion >= AUTOMATION_MIN_IOS;
export const IOS_VERSION = Platform.OS === "ios" && Number.isFinite(iosVersion) ? String(Platform.Version) : "";
