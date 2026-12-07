import { useEffect } from "react";
import { StyleSheet } from "react-native";
import { SymbolView } from "expo-symbols";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { C, R, themed } from "@/constants/theme";
import { Raised, raisedText } from "./Raised";

const SIZE = 30;

export function ExpandButton({ open, onPress, label }: { open: boolean; onPress: () => void; label: string }) {
  const turn = useSharedValue(open ? 1 : 0);
  useEffect(() => { turn.value = withTiming(open ? 1 : 0, { duration: 240, easing: Easing.out(Easing.cubic) }); }, [open, turn]);
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 180}deg` }] }));
  return (
    <Raised size="control" onPress={onPress} tone="plain" radius={R.pill} haptic="light" hitSlop={8}
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open }} style={styles.face}>
      <Animated.View style={[styles.center, spin]}>
        <SymbolView name="chevron.down" size={13} weight="bold" tintColor={raisedText("plain")} />
      </Animated.View>
    </Raised>
  );
}

const styles = themed(() => StyleSheet.create({
  face: { width: SIZE, height: SIZE, borderWidth: StyleSheet.hairlineWidth, borderColor: C.line, alignItems: "center", justifyContent: "center" },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
}));
