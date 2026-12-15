import { UndoToast } from "@/components/UndoToast";
import { DialogHost } from "@/kit/Dialog";
import { useEffect, useRef, useState, type ReactElement } from "react";
import { ClearOfSides, Tap } from "@/components/ui";
import { Stack, router, useNavigationContainerRef, ThemeProvider, DarkTheme, DefaultTheme, type ErrorBoundaryProps } from "expo-router";
import { useColorScheme, AppState, InteractionManager, StyleSheet, Text, View, type ViewStyle } from "react-native";
import "@/db";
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
import { maybeShowWhatsNew } from "@/lib/whatsNew";
import { openLaunchLink } from "@/lib/launchLink";
import { needsOnboarding } from "@/lib/onboarding";
import { READ_SHEET_DETENTS } from "@/lib/photoShown";
import { WindowInsets, contentStyleFor, headerTitleFonts, isPad } from "@/constants/layout";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { t, useLanguage } from "@/i18n";

markAppCodeStart();

installCrashLog();

installNativeWrites();

export const unstable_settings = { anchor: "(tabs)" };

function sheetOptions(theme: ThemeId) {
  const sheetContent: ViewStyle = { backgroundColor: layoutColor(theme, "bgGrouped"), ...(isPad ? { justifyContent: "flex-end" as const } : null) };
  const sheet = { presentation: (isPad ? "modal" : "formSheet") as "modal" | "formSheet", headerShown: false, sheetGrabberVisible: true, contentStyle: sheetContent };
  return {
    fit: { ...sheet, sheetAllowedDetents: "fitToContents" as const },
    medium: { ...sheet, sheetAllowedDetents: [0.55, 0.92] },
    picker: { ...sheet, sheetAllowedDetents: [0.6, 0.95], sheetInitialDetentIndex: 0 },
    modal: { presentation: "modal" as const, headerShown: false, contentStyle: { backgroundColor: layoutColor(theme, "bgGrouped") } },
  };
}
function navigationTheme(dark: boolean, theme: ThemeId) {
  const s = themeOf(theme)[dark ? "dark" : "light"];
  const base = dark ? DarkTheme : DefaultTheme;
  const label = themeColors(themeOf(theme)).label[dark ? 1 : 0];
  return { ...base, colors: { ...base.colors, background: s.bg, card: s.bg, primary: s.accent, border: s.border, text: label } };
}

const OWN_SIDES = new Set(["(tabs)", "log", "photo/view", "transaction/[id]", "transfer/[id]", "debt/edit", "account/edit", "travel/dates", "travel/start", "pick/amount", "budget/edit"]);
function clearOfSides({ route, options, children }: { route: { name: string }; options: { presentation?: string; sheetAllowedDetents?: unknown }; children: ReactElement }): ReactElement {
  if (!options.presentation || options.presentation === "card" || OWN_SIDES.has(route.name)) return children;
  return <ClearOfSides style={options.sheetAllowedDetents === "fitToContents" ? undefined : { flex: 1 }}>{children}</ClearOfSides>;
}

export default function RootLayout() {
  markRootLayoutRender();
  const scheme = useColorScheme();
  const navRef = useNavigationContainerRef();
  registerNavigationRef(navRef);
  const windowInsets = useSafeAreaInsets();
  const pushed = { contentStyle: contentStyleFor(windowInsets) };
  const lang = useLanguage();
  const theme = useTheme();
  const tree = NAMED_COLORS ? lang : `${lang}:${theme}`;
  const [shown, setShown] = useState(tree);
  const parked = shown !== tree;
  const remounted = useRef(false);
  useEffect(() => {
    if (!parked) return;
    remounted.current = true;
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
    const appState = AppState.addEventListener("change", (s) => { if (s === "active") { notifyChange(); void notifications.runAutoPosting(); void notifications.syncBadge(); void notifications.dismissSettledPaymentNotices(); } });
    const off = onAfterWrite(() => { writeWidgetSnapshot(); void notifications.rescheduleRecurringNotifications(); void notifications.syncBadge(); void notifications.dismissSettledPaymentNotices(); });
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
          <Stack.Screen name="whats-new" options={medium} />
          <Stack.Screen name="accounts/[id]" options={{ ...pushed, title: "", headerBackTitle: t("common.back") }} />
          <Stack.Screen name="deposit/[id]" options={{ ...pushed, title: "", headerBackTitle: t("common.back") }} />
          <Stack.Screen name="search" options={{ ...pushed, title: t("transactions.searchTitle"), headerBackTitle: t("common.back") }} />
          <Stack.Screen name="pending" options={{ ...pushed, title: t("layout.pending"), headerBackTitle: t("common.back") }} />
          <Stack.Screen name="person/[id]" options={{ ...pushed, title: "", headerBackTitle: t("common.back") }} />
          <Stack.Screen name="tosplit" options={{ ...pushed, title: t("people.toSplit.title"), headerBackTitle: t("common.back") }} />
          <Stack.Screen name="transaction/[id]" options={fit} />
          <Stack.Screen name="receipt/[id]" options={fit} />
          <Stack.Screen name="transaction/split" options={modal} />
          <Stack.Screen name="shares/[id]" options={modal} />
          <Stack.Screen name="share/bill" options={modal} />
          <Stack.Screen name="debts/statement" options={modal} />
          <Stack.Screen name="transaction/bulk" options={modal} />
          <Stack.Screen name="transfer/[id]" options={fit} />
          <Stack.Screen name="account/edit" options={fit} />
          <Stack.Screen name="category/edit" options={modal} />
          <Stack.Screen name="category/importance" options={modal} />
          <Stack.Screen name="category/types" options={modal} />
          <Stack.Screen name="category/names" options={modal} />
          <Stack.Screen name="category/presets" options={picker} />
          <Stack.Screen name="category/reorder" options={{ ...modal, gestureEnabled: false }} />
          <Stack.Screen name="tag/edit" options={modal} />
          <Stack.Screen name="budget/edit" options={fit} />
          <Stack.Screen name="budget/reorder" options={{ ...modal, gestureEnabled: false }} />
          <Stack.Screen name="budget/planned" options={modal} />
          <Stack.Screen name="debt/edit" options={fit} />
          <Stack.Screen name="travel/start" options={fit} />
          <Stack.Screen name="travel/dates" options={fit} />
          <Stack.Screen name="travel/backfill" options={modal} />
          <Stack.Screen name="travel/outside" options={modal} />
          <Stack.Screen name="photo/view" options={{ presentation: "fullScreenModal", headerShown: false }} />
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
          <Stack.Screen name="pick/values" options={picker} />
          <Stack.Screen name="pick/categories" options={picker} />
          <Stack.Screen name="pick/types" options={picker} />
          <Stack.Screen name="pick/transaction" options={picker} />
          <Stack.Screen name="pick/location" options={modal} />
          <Stack.Screen name="insight/edit" options={modal} />
          <Stack.Screen name="insight/build" options={modal} />
          <Stack.Screen name="insight/reorder" options={{ ...modal, gestureEnabled: false }} />
          <Stack.Screen name="filter" options={modal} />
        </Stack>
        <UndoToast />
        <DialogHost />
      </View>}
    </ThemeProvider>
    </WindowInsets.Provider>
  );
}

export const links = {
  newTransaction: (p: { account?: string; category?: string; amount?: string; kind?: "expense" | "income" } = {}) =>
    router.push({ pathname: "/transaction/[id]", params: { id: "new", ...p } }),
};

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
