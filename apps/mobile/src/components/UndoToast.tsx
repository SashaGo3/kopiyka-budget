import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import Animated, { FadeInDown, FadeOutDown, useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { onUndoOffer, settleUndo, takeUndo, type UndoOffer } from "@/lib/undo";
import { toastBottom, useClearances } from "@/lib/floatClear";
import { SymbolView } from "expo-symbols";
import { ButtonText } from "@/components/ui";
import { Raised } from "@/kit/Raised";
import { Surface } from "@/kit/Surface";
import { C, R, S, themed, Fonts } from "@/constants/theme";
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
          <Surface raised size="card" radius={R.pill} style={styles.toast}>
            <Text style={styles.label}>{offer.label}</Text>
            <Raised onPress={() => { void Haptics.selectionAsync(); takeUndo(id); }} hitSlop={8} size="control" tone="accent" radius={R.pill} style={styles.button}
              accessibilityRole="button" accessibilityLabel={t("misc.undo")}>
              <SymbolView name="arrow.uturn.backward" size={14} weight="semibold" tintColor={C.onTint} />
              <ButtonText style={styles.buttonText}>{t("misc.undo")}</ButtonText>
            </Raised>
          </Surface>
        </Animated.View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { justifyContent: "flex-end", alignItems: "center", paddingHorizontal: S.lg },
  root: { maxWidth: 520, width: "100%" },
  shadow: { borderRadius: R.pill, paddingRight: 4, paddingBottom: 5 },
  toast: { flexDirection: "row", alignItems: "center", gap: S.md, paddingLeft: S.lg, paddingRight: S.sm, paddingVertical: S.sm, minHeight: 60, borderWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  label: { fontFamily: Fonts.rounded, flex: 1, fontSize: 15, fontWeight: "600", color: C.label },
  button: { flexDirection: "row", gap: S.xs, minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: S.lg },
  buttonText: { fontFamily: Fonts.rounded, fontSize: 15, fontWeight: "700", color: C.onTint },
}));
