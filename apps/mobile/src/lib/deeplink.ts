import { AppState } from "react-native";
import { router, type useNavigationContainerRef } from "expo-router";
import { markLaunchTarget } from "@/lib/boot";

type NavRef = ReturnType<typeof useNavigationContainerRef>;
type Params = Record<string, string>;

let navRef: NavRef | null = null;

export function registerNavigationRef(ref: NavRef) {
  navRef = ref;
}

function rootStackRoutes(): { name: string; params?: object }[] {
  if (!navRef?.isReady()) return [];
  const state = navRef.getRootState();
  const stack = state.routes[0]?.name === "__root" ? state.routes[0].state : state;
  return (stack?.routes as { name: string; params?: object }[] | undefined) ?? [];
}

const ENTRY_KEYS = ["id", "kind", "account", "category", "amount", "note", "tags", "receipt"];

function sameParams(a: Params, b: object | undefined) {
  const other = (b ?? {}) as Params;
  return ENTRY_KEYS.every((k) => String(a[k] ?? "") === String(other[k] ?? ""));
}

function whenActive(fn: () => void) {
  if (AppState.currentState === "active") return fn();
  const sub = AppState.addEventListener("change", (s) => {
    if (s !== "active") return;
    sub.remove();
    fn();
  });
}

export function openEntrySheet(params: Params) {
  const target = { id: "new", ...params };
  whenActive(() => {
    const routes = rootStackRoutes();
    const top = routes[routes.length - 1];
    if (top?.name === "transaction/[id]" && sameParams(target, top.params)) return;
    if (routes.length > 1) router.dismiss(routes.length - 1);
    router.push({ pathname: "/transaction/[id]", params: target });
  });
}

function entryTarget(name: string): string {
  const m = /^transaction\/([^/]+)$/.exec(name);
  if (!m || m[1] === "new") return name;
  const { db } = require("@/db") as typeof import("@/db"); // eslint-disable-line @typescript-eslint/no-require-imports
  const row = db.get<{ pending: number }>("SELECT pending FROM transactions WHERE id=? AND deleted=0", [m[1]!]);
  if (!row) return name;
  if (row.pending !== 1) return `receipt/${m[1]}`;
  const waiting = db.get<{ n: number }>("SELECT COUNT(*) AS n FROM transactions WHERE deleted=0 AND pending=1")?.n ?? 0;
  return waiting > 1 ? "pending" : name;
}

export function parseLink(url: string): { name: string; params: Params } {
  const [route = "", query = ""] = url.replace(/^[a-z][a-z0-9+.-]*:\/*/i, "").split("?");
  return { name: route.replace(/^\/+|\/+$/g, ""), params: parseQuery(query) };
}

export function parseQuery(query: string): Params {
  const out: Params = {};
  for (const pair of query.split("&")) {
    if (!pair) continue;
    const eq = pair.indexOf("=");
    const decode = (x: string) => { try { return decodeURIComponent(x.replace(/\+/g, " ")); } catch { return x; } };
    out[decode(eq < 0 ? pair : pair.slice(0, eq))] = eq < 0 ? "" : decode(pair.slice(eq + 1));
  }
  return out;
}

export function openDeepLink(url: string) {
  const parsed = parseLink(url);
  const params = parsed.params;
  const name = entryTarget(parsed.name);
  if (!name) return;
  markLaunchTarget();
  if (name === "log" || name === "transaction/new") { openEntrySheet(params); return; }
  whenActive(() => {
    const routes = rootStackRoutes();
    if (routes.length > 1) router.dismiss(routes.length - 1);
    const href = Object.keys(params).length ? { pathname: `/${name}`, params } : `/${name}`;
    router.push(href as Parameters<typeof router.push>[0]);
  });
}

