import { compareVersions, getMeta, hasNotes, releasesSince, setMeta, type Release } from "@kopiyka/core";
import { router } from "expo-router";
import { db } from "@/db";
import { APP_MARKETING_VERSION } from "@/constants/app";
import { RELEASES } from "@/constants/releases";
import { needsOnboarding } from "@/lib/onboarding";
import { launchHadTarget } from "@/lib/boot";
import { SCREENSHOT_BUILD } from "@/constants/features";

const KEY = "whats_new_seen";
let asked = false;

export function pendingReleases(): Release[] {
  return releasesSince(RELEASES, { seen: getMeta(db, KEY) ?? null, current: APP_MARKETING_VERSION, fresh: needsOnboarding() });
}

export function releasesToRead(): Release[] {
  const pending = pendingReleases().filter(hasNotes);
  if (pending.length) return pending;
  const shipped = RELEASES.filter((r) => hasNotes(r) && compareVersions(r.version, APP_MARKETING_VERSION) <= 0);
  return shipped.slice(0, 1);
}

export function markWhatsNewSeen(): void {
  setMeta(db, KEY, APP_MARKETING_VERSION);
}

export function maybeShowWhatsNew(): void {
  if (asked) return;
  if (needsOnboarding()) { markWhatsNewSeen(); return; }
  const pending = pendingReleases();
  if (!pending.length || SCREENSHOT_BUILD) { markWhatsNewSeen(); return; }
  if (launchHadTarget()) return;
  asked = true;
  router.push("/whats-new");
}
