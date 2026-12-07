import { StyleSheet, useColorScheme } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { THEMES } from "@kopiyka/core";
import { useTheme } from "@/lib/theme";

function usePalette() {
  const theme = useTheme();
  return THEMES[theme][useColorScheme() === "dark" ? "dark" : "light"];
}

export function usePageColour(): string { return usePalette().bg; }

export function useCardColour(): string { return usePalette().card; }

export function PageFade() {
  const page = usePageColour();
  return <LinearGradient colors={[page + "00", page + "E6", page]} locations={[0, 0.5, 1]} style={StyleSheet.absoluteFill} />;
}
