import { createContext, useContext, useMemo } from "react";
import { Platform, useWindowDimensions, type ViewStyle } from "react-native";
import type { EdgeInsets } from "react-native-safe-area-context";

export const isPad = Platform.OS === "ios" && Platform.isPad;

export const CONTENT_MAX_WIDTH = 780;

export const screenContentStyle: ViewStyle = { width: "100%", maxWidth: CONTENT_MAX_WIDTH, alignSelf: "center" };

export const WindowInsets = createContext<EdgeInsets>({ top: 0, right: 0, bottom: 0, left: 0 });
export function useWindowInsets(): EdgeInsets {
  return useContext(WindowInsets);
}

export const SHEET_GAP = 12;

export function useSheetRoom(): number {
  const { height } = useWindowDimensions();
  return height - useWindowInsets().top - SHEET_GAP;
}

export function useScreenContentStyle(): ViewStyle {
  const { left, right } = useWindowInsets();
  return useMemo(() => contentStyleFor({ left, right }), [left, right]);
}

export function contentStyleFor({ left, right }: { left: number; right: number }): ViewStyle {
  return left || right ? { ...screenContentStyle, paddingLeft: sidePad(left), paddingRight: sidePad(right) } : screenContentStyle;
}

export function sidePad(inset: number): number {
  return Math.max(0, inset - 16);
}

export function contentWidth(windowWidth: number): number {
  return Math.min(windowWidth, CONTENT_MAX_WIDTH);
}

export function columnOverhang(windowWidth: number): number {
  return Math.max(0, (windowWidth - CONTENT_MAX_WIDTH) / 2);
}

export const PAD_BUTTON_WIDTH = 200;

const ROUNDED_FAMILY = Platform.select({ ios: "ui-rounded", default: undefined });
export const headerTitleFonts = {
  headerLargeTitleStyle: { fontFamily: ROUNDED_FAMILY, fontWeight: "800" as const },
  headerTitleStyle: { fontFamily: ROUNDED_FAMILY, fontWeight: "700" as const },
};
