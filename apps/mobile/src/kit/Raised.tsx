import { memo, useCallback, type ReactNode } from "react";
import { Pressable, StyleSheet, View, type ColorValue, type GestureResponderEvent, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import Reanimated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import * as Haptics from "expo-haptics";
import { C, R } from "@/constants/theme";
import { FLAT_PRESSED_OPACITY, PRESS_IN_MS, PRESS_OUT_MS, REDUCED_PRESS_OPACITY, pressTravel, raisedRoles, splitPlacement, EXTRUDE, type ExtrudeSize, type RaisedTone } from "./press";

const ease = Easing.out(Easing.quad);

/** A role name as the colour it is in the current theme. */
const colour = (role: "tint" | "card" | "red" | "deep" | "edge" | "onTint" | "label"): ColorValue => C[role];

export type Haptic = "light" | "selection" | "none";

export type RaisedProps = Omit<PressableProps, "style" | "children"> & {
  children?: ReactNode;
  /** Placement keys (margins, flex, size) go on the wrapper; everything else draws the face. */
  style?: StyleProp<ViewStyle>;
  size?: ExtrudeSize;
  tone?: RaisedTone;
  /** The face's colour when it is not the tone's own (the user's category colour, a chip's wash). */
  face?: ColorValue;
  /** The extrusion's colour when it is not the tone's own. */
  under?: ColorValue;
  radius?: number;
  /** A small tick when pressed. Keys and chips use `selection`, buttons `light`. */
  haptic?: Haptic;
  /**
   * No extrusion: a flat face that dims while pressed. Most things you press are flat (chips, pills,
   * cards you open, round buttons); only the few that commit something stand out raised — the main
   * button, a sheet's Save, the keypad, a dialog's buttons (DESIGN.md rule 11). Flat is also the
   * cheap path: a plain Pressable, with no animation state per instance.
   */
  flat?: boolean;
};

/**
 * The kit's one pressable shape (DESIGN.md rule 11): a face over a solid extrusion, offset down and
 * to the right like the app icon's К. Pressed, the face slides into the extrusion on the UI thread
 * — a transform, so nothing in React re-renders and nothing re-lays out. Under Reduce Motion it does
 * not travel; it dims briefly instead.
 *
 * The extrusion is a plain View, not an iOS shadow: a blurred shadow is drawn offscreen on every
 * frame it moves, a solid layer is one more rectangle.
 */
export const Raised = memo(function Raised(props: RaisedProps) {
  return props.flat ? <FlatPress {...props} /> : <Extruded {...props} />;
});

function haptics(haptic: Haptic) {
  if (haptic === "light") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  else if (haptic === "selection") void Haptics.selectionAsync();
}

/** The flat face: dims to `FLAT_PRESSED_OPACITY` while pressed, nothing travels. */
function FlatPress({ children, style, tone = "plain", face, radius = R.md, haptic = "none", disabled, onPressIn, flat: _flat, size: _size, under: _under, ...rest }: RaisedProps) {
  const roles = raisedRoles(tone);
  return (
    <Pressable {...rest} disabled={disabled}
      onPressIn={(e) => { haptics(haptic); onPressIn?.(e); }}
      accessibilityState={{ disabled: !!disabled, ...rest.accessibilityState }}
      style={({ pressed }) => [{ borderRadius: radius, backgroundColor: face ?? colour(roles.face) }, style, pressed && styles.pressed, disabled && styles.disabled]}>
      {children}
    </Pressable>
  );
}

const Extruded = memo(function Extruded({ children, style, size = "control", tone = "plain", face, under, radius = R.md, haptic = "none", disabled, onPressIn, onPressOut, flat: _flat, ...rest }: RaisedProps) {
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
      <View pointerEvents="none" style={[styles.under, { left: off.x, top: off.y, right: -off.x, bottom: -off.y, borderRadius: radius, backgroundColor: under ?? colour(roles.under) }]} />
      <Reanimated.View style={[{ borderRadius: radius, backgroundColor: face ?? colour(roles.face) }, faceStyle, faceMotion]}>
        {children}
      </Reanimated.View>
    </Pressable>
  );
});

/** The text colour that goes on a tone's face. */
export function raisedText(tone: RaisedTone): ColorValue { return colour(raisedRoles(tone).text); }

const styles = StyleSheet.create({
  under: { position: "absolute" },
  // DESIGN.md rule 6: disabled keeps its place, drawn at 0.4, never moves.
  disabled: { opacity: 0.4 },
  pressed: { opacity: FLAT_PRESSED_OPACITY },
});
