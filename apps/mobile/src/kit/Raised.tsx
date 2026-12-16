import { memo, useCallback, type ReactNode } from "react";
import { Pressable, StyleSheet, type ColorValue, type GestureResponderEvent, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import Reanimated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import * as Haptics from "expo-haptics";
import { C, R } from "@/constants/theme";
import { FLAT_PRESSED_OPACITY, PRESS_IN_MS, PRESS_OUT_MS, REDUCED_PRESS_OPACITY, pressTravel, raisedRoles, splitPlacement, EXTRUDE, type ExtrudeSize, type RaisedTone } from "./press";

const ease = Easing.out(Easing.quad);

const colour = (role: "tint" | "tintFill" | "card" | "red" | "deep" | "edge" | "onTint" | "label"): ColorValue => C[role];

export type Haptic = "light" | "selection" | "none";

export type RaisedProps = Omit<PressableProps, "style" | "children"> & {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  size?: ExtrudeSize;
  tone?: RaisedTone;
  face?: ColorValue;
  under?: ColorValue;
  radius?: number;
  haptic?: Haptic;
  flat?: boolean;
  underMotion?: ReturnType<typeof useAnimatedStyle<ViewStyle>>;
};

export const Raised = memo(function Raised(props: RaisedProps) {
  return props.flat ? <FlatPress {...props} /> : <Extruded {...props} />;
});

function haptics(haptic: Haptic) {
  if (haptic === "light") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  else if (haptic === "selection") void Haptics.selectionAsync();
}

const AnimatedPressable = Reanimated.createAnimatedComponent(Pressable);
function FlatPress({ children, style, tone = "plain", face, radius = R.md, haptic = "none", disabled, onPressIn, onPressOut, flat: _flat, size: _size, under: _under, underMotion: _underMotion, ...rest }: RaisedProps) {
  const roles = raisedRoles(tone);
  const reduced = useReducedMotion();
  const down = useSharedValue(0);
  const off = !!disabled;
  const motion = useAnimatedStyle(() => ({
    opacity: off ? 0.4 : 1 - (1 - FLAT_PRESSED_OPACITY) * down.value,
    transform: reduced ? [] : [{ scale: 1 - 0.03 * down.value }],
  }), [reduced, off]);
  return (
    <AnimatedPressable {...rest} disabled={disabled}
      onPressIn={(e) => { down.set(withTiming(1, { duration: PRESS_IN_MS, easing: ease })); haptics(haptic); onPressIn?.(e); }}
      onPressOut={(e) => { down.set(withTiming(0, { duration: PRESS_OUT_MS, easing: ease })); onPressOut?.(e); }}
      accessibilityState={{ disabled: !!disabled, ...rest.accessibilityState }}
      style={[{ borderRadius: radius, backgroundColor: face ?? colour(roles.face) }, style, motion]}>
      {children}
    </AnimatedPressable>
  );
}

const Extruded = memo(function Extruded({ children, style, size = "control", tone = "plain", face, under, underMotion, radius = R.md, haptic = "none", disabled, onPressIn, onPressOut, flat: _flat, ...rest }: RaisedProps) {
  const reduced = useReducedMotion();
  const travel = pressTravel(size, reduced);
  const down = useSharedValue(0);
  const faceMotion = useAnimatedStyle(() => reduced
    ? { opacity: 1 - (1 - REDUCED_PRESS_OPACITY) * down.value }
    : { transform: [{ translateX: travel.x * down.value }, { translateY: travel.y * down.value }] }, [reduced, travel.x, travel.y]);

  const pressIn = useCallback((e: GestureResponderEvent) => {
    down.set(withTiming(1, { duration: PRESS_IN_MS, easing: ease }));
    haptics(haptic);
    onPressIn?.(e);
  }, [down, haptic, onPressIn]);
  const pressOut = useCallback((e: GestureResponderEvent) => {
    down.set(withTiming(0, { duration: PRESS_OUT_MS, easing: ease }));
    onPressOut?.(e);
  }, [down, onPressOut]);

  const roles = raisedRoles(tone);
  const { outer, face: faceStyle } = splitPlacement(StyleSheet.flatten(style));
  const off = EXTRUDE[size];
  return (
    <Pressable {...rest} disabled={disabled} onPressIn={pressIn} onPressOut={pressOut}
      accessibilityState={{ disabled: !!disabled, ...rest.accessibilityState }}
      style={[outer, disabled && styles.disabled]}>
      <Reanimated.View pointerEvents="none" style={[styles.under, { left: off.x, top: off.y, right: -off.x, bottom: -off.y, borderRadius: radius, backgroundColor: under ?? colour(roles.under) }, underMotion]} />
      <Reanimated.View style={[{ borderRadius: radius, backgroundColor: face ?? colour(roles.face) }, faceStyle, faceMotion]}>
        {children}
      </Reanimated.View>
    </Pressable>
  );
});

export function raisedText(tone: RaisedTone): ColorValue { return colour(raisedRoles(tone).text); }

const styles = StyleSheet.create({
  under: { position: "absolute" },
  disabled: { opacity: 0.4 },
});
