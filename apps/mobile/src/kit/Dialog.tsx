import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, Platform, Pressable, StyleSheet, Text, View, findNodeHandle, type ActionSheetIOSOptions } from "react-native";
import Reanimated, { Easing, FadeIn, FadeOut, Keyframe, SlideInDown, SlideOutDown } from "react-native-reanimated";
import { FullWindowOverlay } from "react-native-screens";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { C, Fonts, R, S, Type, themed } from "@/constants/theme";
import { t } from "@/i18n";
import { ButtonText } from "./ButtonText";
import { Raised, raisedText } from "./Raised";
import { Surface } from "./Surface";
import { alertLayout, createQueue, scrimAction, sheetRows, type DialogButton, type DialogRequest } from "./dialogModel";

const queue = createQueue();

/**
 * The kit's alert, with React Native's own signature: `Alert.alert(title, message?, buttons?)`. Drawn
 * by `DialogHost` (mounted once in app/_layout.tsx) in the app's look rather than UIKit's.
 */
export const Alert = {
  alert(title: string, message?: string, buttons?: DialogButton[], _options?: unknown): void {
    const list = buttons?.length ? buttons : [{ text: t("common.close"), style: "cancel" as const }];
    if (list.some((b) => b.style === "destructive")) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    queue.push({ kind: "alert", title, message, buttons: list });
  },
};

/** The kit's action sheet, with `ActionSheetIOS`'s signature, drawn by `DialogHost`. */
export const ActionSheetIOS = {
  showActionSheetWithOptions(options: ActionSheetIOSOptions, onPick: (index: number) => void): void {
    const d = options.destructiveButtonIndex;
    queue.push({
      kind: "sheet", title: options.title ?? undefined, message: options.message ?? undefined, options: options.options,
      cancelIndex: options.cancelButtonIndex ?? undefined,
      destructive: d == null ? [] : Array.isArray(d) ? d : [d],
      disabled: options.disabledButtonIndices ?? [],
      onPick,
    });
  },
};

const subscribe = (fn: () => void) => queue.subscribe(fn);
const top = () => queue.top();

/**
 * Where every dialog is drawn: above the whole window, sheets included (FullWindowOverlay on iOS),
 * so an alert raised from a form sheet is not hidden behind it.
 */
export function DialogHost() {
  const req = useSyncExternalStore(subscribe, top, top);
  if (!req) return null;
  const body = <DialogLayer key={req.id} req={req} />;
  return Platform.OS === "ios" ? <FullWindowOverlay>{body}</FullWindowOverlay> : body;
}

const pop = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.94 }] },
  100: { opacity: 1, transform: [{ scale: 1 }], easing: Easing.out(Easing.cubic) },
}).duration(220);

function DialogLayer({ req }: { req: DialogRequest }) {
  const insets = useSafeAreaInsets();
  // Close first, act after: the action may raise the next dialog, which must not land on this one.
  const finish = (act?: () => void) => { queue.close(req.id); if (act) setTimeout(act, 0); };
  const outside = scrimAction(req);
  return (
    // The backdrop is a touch target only: VoiceOver gets the escape gesture (two-finger scrub) instead
    // of a second "Cancel" that would sit, unseen, under the dialog's own.
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal onAccessibilityEscape={outside ? () => finish(outside) : undefined}>
      <Reanimated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(140)} style={[StyleSheet.absoluteFill, styles.scrim]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={outside ? () => finish(outside) : undefined} accessible={false} importantForAccessibility="no" />
      </Reanimated.View>
      {req.kind === "alert" ? (
        <View style={styles.center} pointerEvents="box-none">
          <Reanimated.View entering={pop} exiting={FadeOut.duration(120)} style={styles.alertWrap}>
            <AlertBody req={req} finish={finish} />
          </Reanimated.View>
        </View>
      ) : (
        <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, S.lg) }]} pointerEvents="box-none">
          <Reanimated.View entering={SlideInDown.duration(260).easing(Easing.out(Easing.cubic))} exiting={SlideOutDown.duration(180)}>
            <SheetBody req={req} finish={finish} />
          </Reanimated.View>
        </View>
      )}
    </View>
  );
}

/** VoiceOver starts on the title, as it does on a system alert. */
function useFocusTitle() {
  const ref = useRef<Text>(null);
  useEffect(() => {
    const id = setTimeout(() => { const n = ref.current && findNodeHandle(ref.current); if (n) AccessibilityInfo.setAccessibilityFocus(n); }, 250);
    return () => clearTimeout(id);
  }, []);
  return ref;
}

function AlertBody({ req, finish }: { req: Extract<DialogRequest, { kind: "alert" }>; finish: (act?: () => void) => void }) {
  const titleRef = useFocusTitle();
  const longest = Math.max(...req.buttons.map((b) => (b.text ?? "").length));
  const { order, stacked, main } = alertLayout(req.buttons, longest);
  return (
    <Surface raised size="hero" radius={R.xl} style={styles.alert}>
      <Text ref={titleRef} accessibilityRole="header" style={styles.title}>{req.title}</Text>
      {req.message ? <Text style={styles.message}>{req.message}</Text> : null}
      <View style={[styles.buttons, stacked && styles.buttonsStacked]}>
        {order.map((b, i) => {
          const tone = b.style === "destructive" ? "danger" : b === main ? "accent" : "plain";
          return (
            <Raised size="control" key={i} onPress={() => finish(b.onPress ? () => b.onPress!() : undefined)} tone={tone} radius={R.pill} haptic="light"
              accessibilityRole="button" accessibilityLabel={b.text ?? ""} style={[styles.button, !stacked && styles.buttonSide]}>
              <ButtonText style={[styles.buttonText, { color: raisedText(tone) }]}>{b.text ?? ""}</ButtonText>
            </Raised>
          );
        })}
      </View>
    </Surface>
  );
}

function SheetBody({ req, finish }: { req: Extract<DialogRequest, { kind: "sheet" }>; finish: (act?: () => void) => void }) {
  const titleRef = useFocusTitle();
  const [rows] = useState(() => sheetRows(req));
  return (
    <View style={styles.sheet}>
      <Surface raised size="card" radius={R.xl} style={styles.sheetCard}>
        {req.title || req.message ? (
          <View style={styles.sheetHead}>
            {req.title ? <Text ref={titleRef} accessibilityRole="header" style={styles.sheetTitle}>{req.title}</Text> : null}
            {req.message ? <Text style={styles.sheetMessage}>{req.message}</Text> : null}
          </View>
        ) : null}
        {rows.map((r, i) => (
          <Pressable key={r.index} disabled={r.disabled} onPress={() => finish(() => req.onPick(r.index))}
            accessibilityRole="button" accessibilityLabel={r.text} accessibilityState={{ disabled: r.disabled }}
            style={({ pressed }) => [styles.sheetRow, (i > 0 || req.title || req.message) && styles.sheetRowLine, pressed && styles.sheetRowPressed, r.disabled && styles.disabled]}>
            <ButtonText style={[styles.sheetRowText, r.destructive && styles.destructive]}>{r.text}</ButtonText>
          </Pressable>
        ))}
      </Surface>
      {req.cancelIndex != null ? (
        <Raised size="control" onPress={() => finish(() => req.onPick(req.cancelIndex!))} radius={R.pill} haptic="light"
          accessibilityRole="button" accessibilityLabel={req.options[req.cancelIndex] ?? t("common.cancel")} style={styles.sheetCancel}>
          <ButtonText style={styles.sheetCancelText}>{req.options[req.cancelIndex] ?? t("common.cancel")}</ButtonText>
        </Raised>
      ) : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  scrim: { backgroundColor: "rgba(0,0,0,0.38)" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: S.xl },
  alertWrap: { width: "100%", maxWidth: 340 },
  alert: { paddingHorizontal: S.xl, paddingTop: S.xl, paddingBottom: S.lg, gap: S.sm },
  title: { ...Type.title3, fontFamily: Fonts.rounded, fontWeight: "800", color: C.label, textAlign: "center" },
  message: { ...Type.body, fontSize: 15, color: C.secondary, textAlign: "center" },
  buttons: { flexDirection: "row", gap: S.md, marginTop: S.md, paddingRight: 4, paddingBottom: 4 },
  buttonsStacked: { flexDirection: "column" },
  button: { minHeight: 48, paddingHorizontal: S.lg, paddingVertical: S.sm, alignItems: "center", justifyContent: "center" },
  buttonSide: { flex: 1 },
  buttonText: { ...Type.headline, fontFamily: Fonts.rounded, fontWeight: "800" },
  bottom: { flex: 1, justifyContent: "flex-end", paddingHorizontal: S.md },
  sheet: { gap: S.md, paddingRight: 4, paddingBottom: 4, width: "100%", maxWidth: 500, alignSelf: "center" },
  sheetCard: { overflow: "hidden" },
  sheetHead: { paddingHorizontal: S.lg, paddingVertical: S.md, gap: 2, alignItems: "center" },
  sheetTitle: { ...Type.footnote, fontWeight: "700", color: C.secondary, textAlign: "center" },
  sheetMessage: { ...Type.footnote, color: C.secondary, textAlign: "center" },
  sheetRow: { minHeight: 56, paddingHorizontal: S.lg, paddingVertical: S.sm, alignItems: "center", justifyContent: "center" },
  sheetRowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  sheetRowPressed: { backgroundColor: C.fill },
  sheetRowText: { ...Type.body, fontWeight: "600", color: C.tint },
  destructive: { color: C.red },
  disabled: { opacity: 0.4 },
  sheetCancel: { minHeight: 56, alignItems: "center", justifyContent: "center", paddingHorizontal: S.lg },
  sheetCancelText: { ...Type.headline, fontFamily: Fonts.rounded, fontWeight: "800", color: C.label },
}));
