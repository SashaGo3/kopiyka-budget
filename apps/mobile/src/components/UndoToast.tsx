import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import Animated, { FadeInDown, FadeOutDown, useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { onUndoOffer, settleUndo, takeUndo, type UndoOffer } from "@/lib/undo";
import { toastBottom, useClearances } from "@/lib/floatClear";
import { Tap, ButtonText } from "@/components/ui";
import { C, Elevation, R, S, themed, Fonts } from "@/constants/theme";
import { t } from "@/i18n";

const UNDO_MS = 5000;

export function UndoToast() {
  const insets = useSafeAreaInsets();
  const [offer, setOffer] = useState<(UndoOffer & { id: number }) | null>(null);
  const holds = useClearances();
  useEffect(() => onUndoOffer(setOffer), []);
  useEffect(() => {
    if (!offer) return;
    const id = setTimeout(() => settleUndo(offer.id), UNDO_MS);
    return () => clearTimeout(id);
  }, [offer]);
  if (!offer) return null;
  return (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.wrap, { paddingBottom: toastBottom(insets.bottom + 72, holds) }]}>
      <Toast key={offer.id} offer={offer} />
    </View>
  );
}

function Toast({ offer }: { offer: UndoOffer & { id: number } }) {
  const y = useSharedValue(0);
  const id = offer.id;
  const pan = Gesture.Pan()
    .activeOffsetY([-10, 10])
    .onUpdate((e) => { y.value = e.translationY > 0 ? e.translationY : e.translationY / 4; })
    .onEnd((e) => {
      if (e.translationY > 28 || e.velocityY > 600) {
        y.value = withTiming(160, { duration: 160 });
        scheduleOnRN(settleUndo, id);
      } else y.value = withSpring(0, { damping: 20, stiffness: 260 });
    });
  const moved = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }], opacity: 1 - Math.min(Math.max(y.value, 0) / 160, 1) }));
  return (
    <GestureHandlerRootView style={styles.root}>
      <GestureDetector gesture={pan}>
        <Animated.View entering={FadeInDown.duration(200)} exiting={FadeOutDown.duration(160)} style={[styles.shadow, moved]}
          accessibilityLiveRegion="polite" accessible={false}
          accessibilityActions={[{ name: "escape", label: t("common.close") }]} onAccessibilityAction={() => settleUndo(id)}>
          <View style={[styles.toast, styles.solid]}>
            <Text style={styles.label}>{offer.label}</Text>
            <Tap onPress={() => { void Haptics.selectionAsync(); takeUndo(id); }} hitSlop={10} style={styles.button} accessibilityRole="button" accessibilityLabel={t("misc.undo")}>
              <ButtonText style={styles.buttonText}>{t("misc.undo")}</ButtonText>
            </Tap>
          </View>
        </Animated.View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { justifyContent: "flex-end", alignItems: "center", paddingHorizontal: S.lg },
  root: { maxWidth: 520, width: "100%" },
  shadow: { borderRadius: R.xl },
  toast: { flexDirection: "row", alignItems: "center", gap: S.md, paddingLeft: S.lg, paddingRight: S.sm, minHeight: 52, borderRadius: R.pill },
  solid: { backgroundColor: C.card, borderWidth: StyleSheet.hairlineWidth, borderColor: C.separator, ...Elevation },
  label: { fontFamily: Fonts.rounded, flex: 1, fontSize: 15, color: C.label },
  button: { minHeight: 44, minWidth: 64, alignItems: "center", justifyContent: "center", paddingHorizontal: S.md },
  buttonText: { fontFamily: Fonts.rounded, fontSize: 15, fontWeight: "700", color: C.tint },
}));
