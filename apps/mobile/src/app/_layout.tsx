import { UndoToast } from "@/components/UndoToast";
import { DialogHost } from "@/kit/Dialog";
import { useEffect, useRef, useState, type ReactElement } from "react";
import { ClearOfSides, Tap } from "@/components/ui";
import { Stack, router, useNavigationContainerRef, ThemeProvider, DarkTheme, DefaultTheme, type ErrorBoundaryProps } from "expo-router";
import { useColorScheme, AppState, InteractionManager, StyleSheet, Text, View, type ViewStyle } from "react-native";
import "@/db"; // opens + migrates synchronously before first render
import { C, NAMED_COLORS, R, S, layoutColor, themed, Fonts } from "@/constants/theme";
import { themeColors, themeOf, type ThemeId } from "@kopiyka/core";
import { themeMounted, useTheme } from "@/lib/theme";
import { onAfterWrite, notifyChange } from "@/store";
import { installBackupTriggers } from "@/lib/backup";
import { writeWidgetSnapshot } from "@/lib/widget";
import { KPBridge } from "@/lib/bridge";
import { installNativeWrites } from "@/lib/nativeWrites";
import { openDeepLink, registerNavigationRef } from "@/lib/deeplink";
import { installCrashLog, recordCrash } from "@/lib/crashlog";
import { markAppCodeStart, markBooted, markRootLayoutRender, onBooted } from "@/lib/boot";
import { LaunchCover } from "@/components/LaunchCover";
import { maybeShowWhatsNew } from "@/lib/whatsNew";
import { openLaunchLink } from "@/lib/launchLink";
import { needsOnboarding } from "@/lib/onboarding";
import { READ_SHEET_DETENTS } from "@/lib/photoShown";
import { WindowInsets, contentStyleFor, headerTitleFonts, isPad } from "@/constants/layout";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { t, useLanguage } from "@/i18n";

// Boot trace: the first line of our own code the JS bundle runs (see lib/boot.ts's `bootTrace`).
markAppCodeStart();

// Persist the last uncaught error to disk before anything else can go wrong. All builds, not just __DEV__.
installCrashLog();

// Answer watch / Shortcut writes from the first moment the bundle runs (they may arrive before the first render).
installNativeWrites();

/** A cold-start deep link (widget / watch / Shortcut) mounts `(tabs)` first and pushes the target sheet on top of it, instead of the sheet becoming the only screen. */
export const unstable_settings = { anchor: "(tabs)" };

/**
 * Sheets. On a phone a form sheet is sized by its detents — `fitToContents` measures the content and
 * the sheet is exactly that tall.
 *
 * On an iPad a form sheet is a fixed-size card and UIKit ignores those detents (react-native-screens
 * only applies sheet configuration to `formSheet`, and iPadOS sizes that presentation itself), so
 * anything taller than the card had its bottom quietly cut off — on the entry sheet that was the
 * save bar, which is the one thing the screen exists to reach. A page sheet there is a tall card the
 * content fits inside, and the content is pinned to its bottom edge so the room that is left over
 * appears above it, where the design already puts empty space.
 */
// Takes the theme and draws it in plain colours of exactly that theme (`layoutColor`): no layout
// re-mounts on a theme switch, and the React Compiler memoises a call on its arguments.
function sheetOptions(theme: ThemeId) {
  const sheetContent: ViewStyle = { backgroundColor: layoutColor(theme, "bgGrouped"), ...(isPad ? { justifyContent: "flex-end" as const } : null) };
  // No `sheetCornerRadius`: iOS 26 floats a sheet a few points in from the screen and rounds its
  // corners to follow the screen's own. A fixed 24 is far tighter than an iPhone's corners, so the
  // sheet's bottom corners ran under the curve of the display and were cut off.
  const sheet = { presentation: (isPad ? "modal" : "formSheet") as "modal" | "formSheet", headerShown: false, sheetGrabberVisible: true, contentStyle: sheetContent };
  return {
    /** Entry sheets hug their content: no dead space above the amount (a phone sheet; see `sheet`). */
    fit: { ...sheet, sheetAllowedDetents: "fitToContents" as const },
    medium: { ...sheet, sheetAllowedDetents: [0.55, 0.92] },
    /** Pickers: a half-height sheet whose only child is the list (search lives in the list header). */
    picker: { ...sheet, sheetAllowedDetents: [0.6, 0.95], sheetInitialDetentIndex: 0 },
    /** Card modals draw their own plain header (ModalHeader), so no native glass buttons appear on iOS 26. */
    modal: { presentation: "modal" as const, headerShown: false, contentStyle: { backgroundColor: layoutColor(theme, "bgGrouped") } },
  };
}
/**
 * Navigation colours that match the theme's backgrounds, so native headers never differ from the
 * content. Built at render from the theme passed in, so a switch re-renders them in place.
 */
function navigationTheme(dark: boolean, theme: ThemeId) {
  const s = themeOf(theme)[dark ? "dark" : "light"];
  const base = dark ? DarkTheme : DefaultTheme;
  // Header titles in the body text's colour as the app draws it (held to its contrast floor), not the
  // palette's raw value, which on several themes is the faded grey the floor exists to fix.
  const label = themeColors(themeOf(theme)).label[dark ? 1 : 0];
  return { ...base, colors: { ...base.colors, background: s.bg, card: s.bg, primary: s.accent, border: s.border, text: label } };
}

/**
 * Every screen of the root stack is kept clear of the side safe area: the folded iPhone Duo's strip
 * of camera, clock and bars (DESIGN.md §8). `ClearOfSides` pads only by what a screen actually
 * overlaps, so a pushed screen (already inset by `pushed`), a sheet floating clear of the strip and
 * every screen on any other iPhone or iPad get nothing. Only presented screens are wrapped: a pushed
 * one is inset by `pushed` without a measurement, so it never jumps. Left alone: the tabs (their own stacks inset
 * themselves, and the tab bar is the system's), the photo viewer and the log overlay (drawn edge to
 * edge on purpose, their buttons placed by hand), and the sheets built on `SheetFrame`, which pad only
 * their top so the keypad keeps the sheet's whole width.
 */
const OWN_SIDES = new Set(["(tabs)", "log", "photo/view", "transaction/[id]", "transfer/[id]", "debt/edit", "account/edit", "travel/dates", "travel/start", "pick/amount", "budget/edit"]);
function clearOfSides({ route, options, children }: { route: { name: string }; options: { presentation?: string; sheetAllowedDetents?: unknown }; children: ReactElement }): ReactElement {
  // A pushed screen is inset by `pushed` already, from the window's insets, with nothing to measure.
  if (!options.presentation || options.presentation === "card" || OWN_SIDES.has(route.name)) return children;
  // A sheet sized to its content has no height to fill; anything else is a whole screen.
  return <ClearOfSides style={options.sheetAllowedDetents === "fitToContents" ? undefined : { flex: 1 }}>{children}</ClearOfSides>;
}

export default function RootLayout() {
  markRootLayoutRender(); // boot trace: first render, not first effect — closer to when the tree starts committing
  const scheme = useColorScheme();
  // `+native-intent` navigates warm deep links itself, and needs the navigation state to do it.
  const navRef = useNavigationContainerRef();
  registerNavigationRef(navRef);
  // A pushed full screen keeps the iPad column (constants/layout.ts) and the side safe area. Sheets
  // and modals do not: on a tablet iOS already sizes those itself, and a column inside a centred card
  // is a card with margins. `(tabs)` is left out too — the tab bar belongs to the window.
  const windowInsets = useSafeAreaInsets();
  const pushed = { contentStyle: contentStyleFor(windowInsets) };
  // A new language mounts the whole tree again (see src/i18n): every screen, every memoised label.
  // The navigator starts over with it, so go back to where languages are changed — Settings, or the
  // restore that brought a different one in, which also lives there — or, before the welcome flow is
  // finished, to its first step, which has a language switch of its own.
  // What this layout wrote outside the tree is in the old language too: the widget snapshot and the
  // watch state carry names, and JS-scheduled reminders carry their text.
  const lang = useLanguage();
  // A new theme does not: nothing re-mounts or even re-renders, because every colour is named and
  // resolved natively (src/lib/theme.ts). What this layout draws itself takes the theme and
  // re-renders in place. Only where named colours are unavailable does a theme re-mount the tree too.
  const theme = useTheme();
  const tree = NAMED_COLORS ? lang : `${lang}:${theme}`;
  // The tree on screen was mounted for `shown`. When it differs the tree is "parked": one render with
  // no navigator at all, so the old one's state is gone (it clears it on unmount) before the new
  // navigator mounts.
  const [shown, setShown] = useState(tree);
  const parked = shown !== tree;
  const remounted = useRef(false);
  useEffect(() => {
    if (!parked) return;
    remounted.current = true;
    // Deliberately a second commit: the parked one had to land first (see `shown`).
    setShown(tree); // eslint-disable-line react-hooks/set-state-in-effect
  }, [parked, tree]);
  useEffect(() => {
    if (!remounted.current) return;
    remounted.current = false;
    const id = setTimeout(() => {
      themeMounted();
      if (needsOnboarding()) { router.navigate("/onboarding"); return; }
      router.navigate("/settings");
    }, 0);
    return () => clearTimeout(id);
  }, [shown]);
  const firstLang = useRef(lang);
  useEffect(() => {
    if (lang === firstLang.current) return;
    firstLang.current = lang;
    writeWidgetSnapshot();
    void (require("@/lib/notifications") as typeof import("@/lib/notifications")).rescheduleRecurringNotifications(); // eslint-disable-line @typescript-eslint/no-require-imports
  }, [lang]);
  useEffect(() => {
    // Startup-only work waits for the first frame (and any deep-linked sheet on top of it) to paint,
    // so a cold launch is never delayed by it. The safety timeout below guarantees this still
    // runs even when the landing screen never mounts (e.g. a deep link straight to a sheet).
    // expo-notifications (handler setup, native module discovery) is a heavy import nothing here
    // needs before the first frame, so it's required here instead of at module load.
    const notifications = require("@/lib/notifications") as typeof import("@/lib/notifications"); // eslint-disable-line @typescript-eslint/no-require-imports
    const Notifications = require("expo-notifications") as typeof import("expo-notifications"); // eslint-disable-line @typescript-eslint/no-require-imports
    const offBoot = onBooted(() => {
      openLaunchLink();
      InteractionManager.runAfterInteractions(() => {
        installBackupTriggers();
        writeWidgetSnapshot();
        maybeShowWhatsNew();
        void notifications.runAutoPosting().then(() => notifications.rescheduleRecurringNotifications());
        void notifications.syncBadge();
        void notifications.dismissSettledPaymentNotices();
      });
    });
    // Coming back to the foreground: post anything that fell due, and re-read the database. A
    // Shortcut automation writes card payments straight into it while the app is suspended, and
    // nothing in JS ever hears about those — without this the entry only appears on a cold start.
    // A Shortcut automation sets the badge itself while the app is away; coming back re-reads it
    // from the database, so a queue approved on another device does not leave a number behind.
    const appState = AppState.addEventListener("change", (s) => { if (s === "active") { notifyChange(); void notifications.runAutoPosting(); void notifications.syncBadge(); void notifications.dismissSettledPaymentNotices(); } });
    // The badge is derived, never incremented: approving the queue here, on the watch or on another
    // phone all end at the same recount. So is the automation's notification: once its entry is
    // approved or deleted there is nothing left on it to act on, and it goes.
    const off = onAfterWrite(() => { writeWidgetSnapshot(); void notifications.rescheduleRecurringNotifications(); void notifications.syncBadge(); void notifications.dismissSettledPaymentNotices(); });
    // A tapped reminder goes where it is about: this debt, this recurring occurrence. The same
    // response can arrive twice — once cached from the cold launch that the tap caused, once live —
    // so each notification is followed only once.
    let followed: string | null = null;
    const follow = (r: import("expo-notifications").NotificationResponse | null) => {
      const url = r?.notification.request.content.data?.url;
      const id = r?.notification.request.identifier ?? null;
      if (typeof url !== "string" || (id !== null && id === followed)) return;
      followed = id;
      openDeepLink(url);
    };
    const sub = Notifications.addNotificationResponseReceivedListener(follow);
    void Notifications.getLastNotificationResponseAsync().then(follow).catch(() => {});
    const offWatch = KPBridge.onExternalChange(() => notifyChange());
    // Safety: a launch whose first screen never calls `markBooted()` (a deep link straight to some
    // other screen) still gets its splash lifted and its startup work run.
    const safety = setTimeout(markBooted, 1500);
    return () => { clearTimeout(safety); offBoot(); off(); sub.remove(); offWatch(); appState.remove(); };
  }, []);
  const { fit, medium, picker, modal } = sheetOptions(theme);
  return (
    <WindowInsets.Provider value={windowInsets}>
    <ThemeProvider value={navigationTheme(scheme === "dark", theme)}>
      {parked ? <View style={{ flex: 1, backgroundColor: C.bg }} /> : <View key={shown} style={{ flex: 1 }}>
        <Stack screenOptions={{ headerBackButtonDisplayMode: "minimal", ...headerTitleFonts }} screenLayout={clearOfSides}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="log" options={{ headerShown: false, presentation: "transparentModal", animation: "none" }} />
          <Stack.Screen name="onboarding" options={{ headerShown: false, gestureEnabled: false }} />
          {/* A short read of variable length: a half sheet that can be dragged up, not a full card. */}
          <Stack.Screen name="whats-new" options={medium} />
          <Stack.Screen name="accounts/[id]" options={{ ...pushed, title: "", headerBackTitle: t("common.back") }} />
          <Stack.Screen name="search" options={{ ...pushed, title: t("transactions.searchTitle"), headerBackTitle: t("common.back") }} />
          <Stack.Screen name="pending" options={{ ...pushed, title: t("layout.pending"), headerBackTitle: t("common.back") }} />
          <Stack.Screen name="person/[id]" options={{ ...pushed, title: "", headerBackTitle: t("common.back") }} />
          <Stack.Screen name="tosplit" options={{ ...pushed, title: t("people.toSplit.title"), headerBackTitle: t("common.back") }} />
          <Stack.Screen name="transaction/[id]" options={fit} />
          <Stack.Screen name="receipt/[id]" options={fit} />
          <Stack.Screen name="transaction/split" options={modal} />
          <Stack.Screen name="shares/[id]" options={modal} />
          {/* A list that has to be read before it is agreed to, so a full card rather than a sheet. */}
          <Stack.Screen name="transaction/bulk" options={modal} />
          <Stack.Screen name="transfer/[id]" options={fit} />
          <Stack.Screen name="account/edit" options={fit} />
          <Stack.Screen name="category/edit" options={modal} />
          {/* Two questions and a list to read before agreeing to it, so a full card rather than a sheet. */}
          <Stack.Screen name="category/importance" options={modal} />
          <Stack.Screen name="category/types" options={modal} />
          <Stack.Screen name="category/names" options={modal} />
          <Stack.Screen name="category/presets" options={picker} />
          {/* A drag list, like budget/reorder: the sheet's own swipe would fight every row. */}
          <Stack.Screen name="category/reorder" options={{ ...modal, gestureEnabled: false }} />
          <Stack.Screen name="tag/edit" options={modal} />
          <Stack.Screen name="budget/edit" options={fit} />
          {/* The one screen with a drag: the sheet's own swipe-to-dismiss would be pulling against
              every downward drag of a row, and it has Cancel and Done of its own. */}
          <Stack.Screen name="budget/reorder" options={{ ...modal, gestureEnabled: false }} />
          <Stack.Screen name="budget/planned" options={modal} />
          <Stack.Screen name="debt/edit" options={fit} />
          <Stack.Screen name="travel/start" options={fit} />
          <Stack.Screen name="travel/dates" options={fit} />
          <Stack.Screen name="travel/backfill" options={modal} />
          <Stack.Screen name="travel/outside" options={modal} />
          <Stack.Screen name="photo/view" options={{ presentation: "fullScreenModal", headerShown: false }} />
          {/* Over the photo, which stays usable above it at the two lower heights; ✕ on the photo closes both. */}
          <Stack.Screen name="photo/read" options={{ ...medium, sheetAllowedDetents: READ_SHEET_DETENTS, sheetInitialDetentIndex: 1, sheetLargestUndimmedDetentIndex: 1, gestureEnabled: false }} />
          <Stack.Screen name="recurring/[id]" options={modal} />
          <Stack.Screen name="recurring/confirm" options={fit} />
          <Stack.Screen name="recurring/due" options={{ ...pushed, title: t("layout.recurringDue"), headerBackTitle: t("common.back") }} />
          <Stack.Screen name="pick/category" options={picker} />
          <Stack.Screen name="pick/icon" options={picker} />
          <Stack.Screen name="pick/payicon" options={picker} />
          <Stack.Screen name="pick/color" options={picker} />
          <Stack.Screen name="pick/account" options={picker} />
          <Stack.Screen name="pick/transfer" options={picker} />
          <Stack.Screen name="pick/currency" options={picker} />
          <Stack.Screen name="pick/tags" options={picker} />
          <Stack.Screen name="pick/group" options={picker} />
          <Stack.Screen name="pick/text" options={modal} />
          <Stack.Screen name="pick/date" options={fit} />
          <Stack.Screen name="pick/time" options={fit} />
          <Stack.Screen name="pick/option" options={fit} />
          <Stack.Screen name="pick/month" options={fit} />
          <Stack.Screen name="pick/amount" options={fit} />
          <Stack.Screen name="pick/split-amount" options={{ ...fit, sheetLargestUndimmedDetentIndex: "last" }} />
          <Stack.Screen name="pick/people" options={picker} />
          <Stack.Screen name="pick/items" options={modal} />
          <Stack.Screen name="pick/accounts" options={picker} />
          <Stack.Screen name="pick/categories" options={picker} />
          <Stack.Screen name="pick/types" options={picker} />
          <Stack.Screen name="pick/transaction" options={picker} />
          <Stack.Screen name="pick/location" options={modal} />
          <Stack.Screen name="insight/edit" options={modal} />
          <Stack.Screen name="insight/build" options={modal} />
          {/* A drag list, like budget/reorder: the sheet's own swipe would fight every row. */}
          <Stack.Screen name="insight/reorder" options={{ ...modal, gestureEnabled: false }} />
          <Stack.Screen name="filter" options={modal} />
        </Stack>
        <UndoToast />
        <DialogHost />
      </View>}
      <LaunchCover />
    </ThemeProvider>
    </WindowInsets.Provider>
  );
}

/** Deep link helpers, used by widgets/watch/notifications. */
export const links = {
  newTransaction: (p: { account?: string; category?: string; amount?: string; kind?: "expense" | "income" } = {}) =>
    router.push({ pathname: "/transaction/[id]", params: { id: "new", ...p } }),
};

/** expo-router renders this per route on an uncaught render error. Logs through the same writer as `installCrashLog`, then offers a retry instead of the native red/white crash screen. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => { recordCrash(error, false); }, [error]);
  return (
    <View style={errorStyles.screen}>
      <Text style={errorStyles.title}>{t("layout.error.title")}</Text>
      <Text style={errorStyles.message}>{error.message}</Text>
      <Tap onPress={() => void retry()} accessibilityRole="button" accessibilityLabel={t("common.retry")} style={errorStyles.button}>
        <Text style={errorStyles.buttonText}>{t("common.retry")}</Text>
      </Tap>
    </View>
  );
}

const errorStyles = themed(() => StyleSheet.create({
  screen: { flex: 1, alignItems: "center", justifyContent: "center", gap: S.md, padding: S.xl, backgroundColor: C.bgGrouped },
  title: { fontFamily: Fonts.rounded, fontSize: 20, fontWeight: "700", color: C.label },
  message: { fontSize: 15, color: C.secondary, textAlign: "center" },
  button: { marginTop: S.md, paddingHorizontal: S.xl, paddingVertical: S.md, borderRadius: R.lg, backgroundColor: C.tint },
  buttonText: { fontFamily: Fonts.rounded, fontSize: 17, fontWeight: "600", color: C.onTint },
}));
