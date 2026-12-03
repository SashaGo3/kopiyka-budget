export interface ThemeSide {
  bg: string;
  card: string;
  text: string;
  muted: string;
  accent: string;
  onAccent: string;
  border: string;
  red: string;
  green: string;
  orange: string;
  hues?: Partial<Record<ExtraHue, string>>;
}

export type ExtraHue = "pink" | "yellow" | "teal" | "blue" | "purple";

export interface Theme {
  id: ThemeId;
  light: ThemeSide;
  dark: ThemeSide;
}

export const THEME_IDS = ["graphite", "siri", "tadeusz", "catppuccin"] as const;
export type ThemeId = (typeof THEME_IDS)[number];
export const DEFAULT_THEME: ThemeId = "graphite";

export const THEMES: Record<ThemeId, Theme> = {
  graphite: {
    id: "graphite",
    light: { bg: "#EEEDE8", card: "#F8F7F3", text: "#141413", muted: "#6B6B6E", accent: "#2B2B2E", onAccent: "#F3F2EC", border: "#D8D6CF", red: "#FF3B30", green: "#34C759", orange: "#FF9500" },
    dark: { bg: "#141413", card: "#1F1F1E", text: "#E9E7E0", muted: "#A0A09C", accent: "#E6E3DA", onAccent: "#141413", border: "#2E2E2C", red: "#FF453A", green: "#30D158", orange: "#FF9F0A" },
  },
  siri: {
    id: "siri",
    light: { bg: "#EEEAE5", card: "#FAF8F5", text: "#2A2420", muted: "#6B6159", accent: "#A9573F", onAccent: "#FFFFFF", border: "#DCD5CD", red: "#D93A2B", green: "#2E9A4C", orange: "#D9731A",
      hues: { pink: "#D2607A", blue: "#4F78A8", purple: "#8462A6", yellow: "#C49516", teal: "#2F8C86" } },
    dark: { bg: "#1A1715", card: "#26221F", text: "#F2ECE6", muted: "#ABA096", accent: "#E8A089", onAccent: "#1A1715", border: "#3A3430", red: "#FF5A4E", green: "#3ED16A", orange: "#FFA040",
      hues: { pink: "#F38CA3", blue: "#86A8DA", purple: "#B69CDB", yellow: "#EBC45A", teal: "#5EC6BB" } },
  },
  tadeusz: {
    id: "tadeusz",
    light: { bg: "#FAEFE2", card: "#FFF9F1", text: "#2E1A0E", muted: "#765843", accent: "#B84A08", onAccent: "#FFFFFF", border: "#EBD6BF", red: "#D3261E", green: "#2C8F43", orange: "#E07A0A",
      hues: { pink: "#D8577A", blue: "#3A72BE", purple: "#8657BD", yellow: "#D69A12", teal: "#24897F" } },
    dark: { bg: "#1C120B", card: "#2A1C12", text: "#FBEBDC", muted: "#C2A189", accent: "#FF8A3D", onAccent: "#1C120B", border: "#3E2B1D", red: "#FF5A4A", green: "#45C963", orange: "#FFB13B",
      hues: { pink: "#FF8FA8", blue: "#7FB0FF", purple: "#C29BFF", yellow: "#FFD15C", teal: "#4FD1C0" } },
  },
  catppuccin: {
    id: "catppuccin",
    light: { bg: "#E6E9EF", card: "#EFF1F5", text: "#4C4F69", muted: "#64677E", accent: "#8839EF", onAccent: "#FFFFFF", border: "#CCD0DA", red: "#D20F39", green: "#40A02B", orange: "#FE640B",
      hues: { blue: "#1E66F5", purple: "#7287FD", pink: "#EA76CB", yellow: "#DF8E1D", teal: "#179299" } },
    dark: { bg: "#1E1E2E", card: "#313244", text: "#CDD6F4", muted: "#A6ADC8", accent: "#CBA6F7", onAccent: "#1E1E2E", border: "#45475A", red: "#F38BA8", green: "#A6E3A1", orange: "#FAB387",
      hues: { blue: "#89B4FA", purple: "#B4BEFE", pink: "#F5C2E7", yellow: "#F9E2AF", teal: "#94E2D5" } },
  },
};

const RENAMED: Record<string, ThemeId> = { kopiyka: "graphite" };

export function themeOf(id: string | null | undefined): Theme {
  const key = RENAMED[id ?? ""] ?? id ?? "";
  return THEMES[(THEME_IDS as readonly string[]).includes(key) ? (key as ThemeId) : DEFAULT_THEME];
}
