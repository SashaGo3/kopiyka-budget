export interface ThemeSide {
  bg: string;
  card: string;
  text: string;
  muted: string;
  accent: string;
  fill?: string;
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

export const THEME_IDS = ["graphite", "siri", "tadeusz", "catppuccin", "santa"] as const;
export type ThemeId = (typeof THEME_IDS)[number];
export const DEFAULT_THEME: ThemeId = "graphite";
export const SEASON_THEME: ThemeId = "santa";

export const THEMES: Record<ThemeId, Theme> = {
  graphite: {
    id: "graphite",
    light: { bg: "#EFF1F4", card: "#FFFFFF", text: "#12171E", muted: "#4A5462", accent: "#35658F", onAccent: "#FFFFFF", border: "#D7DBE1", red: "#FF3B30", green: "#34C759", orange: "#FF9500" },
    dark: { bg: "#0F1217", card: "#1A1F26", text: "#F0F3F7", muted: "#AAB4C1", accent: "#9DC4E8", onAccent: "#0F1217", border: "#2A313B", red: "#FF453A", green: "#30D158", orange: "#FF9F0A" },
  },
  siri: {
    id: "siri",
    light: { bg: "#ECE7E0", card: "#FBF9F6", text: "#211B16", muted: "#574B41", accent: "#6F6417", onAccent: "#FFFFFF", border: "#DAD2C8", red: "#D23A2B", green: "#2E8F47", orange: "#C9621C",
      hues: { pink: "#C25A74", blue: "#476F9C", purple: "#7A5C9B", yellow: "#AE8714", teal: "#2B817B" } },
    dark: { bg: "#181512", card: "#24201C", text: "#F4EEE6", muted: "#B8AC9F", accent: "#D8C75A", onAccent: "#181512", border: "#38322C", red: "#FF5D4F", green: "#4CD472", orange: "#FF9A45",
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
    light: { bg: "#EEEDEF", card: "#FCFBFB", text: "#1D1820", muted: "#534E58", accent: "#0D737B", onAccent: "#FFFFFF", border: "#D9D6DC", red: "#D0213A", green: "#2F8F3E", orange: "#D06A16",
      hues: { pink: "#B8235A", yellow: "#C08A14", teal: "#0D737B", blue: "#2660BE", purple: "#6B3D8F" } },
    dark: { bg: "#15121A", card: "#211C27", text: "#F5EFED", muted: "#B6AEB8", accent: "#5ED1CF", onAccent: "#15121A", border: "#352E3B", red: "#FF5C6E", green: "#5BD27A", orange: "#FFA34A",
      hues: { pink: "#FF7AA2", yellow: "#F2C14E", teal: "#5ED1CF", blue: "#86AEFF", purple: "#C49BEA" } },
  },
  santa: {
    id: "santa",
    light: { bg: "#EFE2C8", card: "#EEF3E6", text: "#21160C", muted: "#4E5A44", accent: "#A60311", onAccent: "#FFFFFF", border: "#D3DDC6", red: "#A8104A", green: "#1E7A4C", orange: "#B8650A",
      hues: { pink: "#B8235A", yellow: "#B27F49", teal: "#1E7A6E", blue: "#2F5E9E", purple: "#6B3D8F" } },
    dark: { bg: "#0F1A15", card: "#1A2821", text: "#F6F0EA", muted: "#B5C2BA", accent: "#FF6F6A", fill: "#A60311", onAccent: "#FFFFFF", border: "#2C3B33", red: "#FF7BA0", green: "#5BD27A", orange: "#FFA34A",
      hues: { pink: "#FF86A6", yellow: "#F2C49B", teal: "#5ACFC0", blue: "#8AB4F8", purple: "#C29BEA" } },
  },
};

export const FESTIVE = {
  bulbs: ["#FF3346", "#FFD21F", "#2BF06E", "#38BDFF"],
  wire: ["#3E5647", "#7C9886"],
  shine: "#FFFFFFE6",
  core: "#FFFFFF59",
  star: "#F2C14E",
  cap: ["#B27F49", "#F2C49B"],
  pine: ["#28604C", "#3E8A66"],
  trunk: ["#7A5233", "#9C6B45"],
  baubles: ["#E8434A", "#F2C14E", "#F6F0EA", "#8AB4F8"],
  santa: { suit: "#D42A2F", fur: "#FFFFFF", skin: "#F4C7A1", cheek: "#E88A8A", dark: "#2A1A14", gold: "#F2C14E", canopy: "#C8102E", gore: "#F6F0EA" },
} as const;

const RENAMED: Record<string, ThemeId> = { kopiyka: "graphite" };

export function themeOf(id: string | null | undefined): Theme {
  const key = RENAMED[id ?? ""] ?? id ?? "";
  return THEMES[(THEME_IDS as readonly string[]).includes(key) ? (key as ThemeId) : DEFAULT_THEME];
}
