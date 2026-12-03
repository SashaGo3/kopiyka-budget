import { router } from "expo-router";
import { redirectSystemPath } from "@/app/+native-intent";
import { SCREENSHOT_BUILD } from "@/constants/features";
import { KPBridge } from "./bridge";

export function openLaunchLink(): void {
  if (!SCREENSHOT_BUILD) return;
  const link = KPBridge.launchLink();
  if (!link) return;
  const path = redirectSystemPath({ path: link, initial: false });
  if (path) router.navigate(path.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "/") as never);
}
