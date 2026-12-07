import { openEntrySheet, parseQuery } from "@/lib/deeplink";
import { needsOnboarding } from "@/lib/onboarding";
import { markLaunchTarget } from "@/lib/boot";

export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  const [route = "", query = ""] = path.replace(/^[a-z][a-z0-9+.-]*:\/*/i, "").split("?");
  const name = route.replace(/^\/+|\/+$/g, "");
  if (!name) {
    try { return needsOnboarding() ? "/onboarding" : "/transactions"; } catch { return path; }
  }
  markLaunchTarget();
  if (name !== "log" && name !== "transaction/new") return path;

  const params = { ...(name === "log" ? { kind: "expense" } : null), ...parseQuery(query) };
  if (initial) return `/transaction/new?${Object.entries(params).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&")}`;
  openEntrySheet(params);
  return null;
}
