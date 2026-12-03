import { StyleSheet, useColorScheme } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { THEMES } from "@kopiyka/core";
import { useTheme } from "@/lib/theme";

/** The theme's page colour as a plain string (a gradient takes plain colours); re-renders on a switch. */
export function usePageColour(): string {
  const theme = useTheme();
  return THEMES[theme][useColorScheme() === "dark" ? "dark" : "light"].bg;
}

/**
 * The page's own colour, solid at the foot and gone at the top: what rows slide under at the
 * bottom of the screen, so they are not read (or tapped) between the floating controls. A plain
 * gradient, never a blur, which would be drawn again on every frame the list scrolls (DESIGN.md
 * rule 11). Fills its parent.
 */
export function PageFade() {
  const page = usePageColour();
  return <LinearGradient colors={[page + "00", page + "E6", page]} locations={[0, 0.5, 1]} style={StyleSheet.absoluteFill} />;
}
