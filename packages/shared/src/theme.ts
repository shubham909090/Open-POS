import { z } from "zod";

import { colors } from "./design-tokens.js";

/**
 * Restaurant-wide appearance: a colour theme plus light, dark or follow-the-device.
 *
 * Hub stores one AppearanceSettings value and pushes it to every paired device, so a change on
 * any screen reaches all of them. "system" lets each device follow its own light/dark setting.
 *
 * Every theme keeps the same meaning for order colours: saffron sends to the kitchen, indigo marks
 * a printed bill, green confirms money, red warns. Themes only change the neutral surfaces, the
 * navigation colour and the app chrome.
 */
export const THEME_IDS = ["petrol", "graphite", "ocean", "plum"] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export const THEME_MODES = ["system", "light", "dark"] as const;
export type ThemeMode = (typeof THEME_MODES)[number];
export type ThemeAppearance = "light" | "dark";

export const appearanceSettingsSchema = z.object({
  mode: z.enum(THEME_MODES),
  themeId: z.enum(THEME_IDS)
});
export type AppearanceSettings = z.infer<typeof appearanceSettingsSchema>;

/** Light petrol is how the app looked before themes existed, so updating changes nothing on screen. */
export const DEFAULT_APPEARANCE_SETTINGS: AppearanceSettings = { mode: "light", themeId: "petrol" };

/** Reads a stored or received value, keeping whichever half is valid. Never throws. */
export function parseAppearanceSettings(value: unknown): AppearanceSettings {
  const record = typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
  const mode = THEME_MODES.find((candidate) => candidate === record.mode) ?? DEFAULT_APPEARANCE_SETTINGS.mode;
  const themeId = THEME_IDS.find((candidate) => candidate === record.themeId) ?? DEFAULT_APPEARANCE_SETTINGS.themeId;
  return { mode, themeId };
}

/** Same keys as `colors`, plus the few roles that differ between light and dark. */
export type ThemeTokens = Record<keyof typeof colors, string> & {
  /** Elevated surface: menus, popovers, sheets above a panel. */
  raised: string;
  /** Filled primary action (Save, Continue). */
  primary: string;
  /** Text and icons on any filled colour: primary, teal, accent, success, danger, warning, blue. */
  onFill: string;
  /** Modal backdrop. */
  scrim: string;
  /** Base colour for shadows; apply your own opacity. */
  shadowBase: string;
  /**
   * Text and icons in a state colour, on panels and on the matching *Soft tint. Equal to the fill
   * in light mode; a lighter shade in dark mode, where the mid-tone fills are too dim to read.
   * Saffron text uses `accentDark`.
   */
  tealInk: string;
  successInk: string;
  dangerInk: string;
  warningInk: string;
  blueInk: string;
};

type NeutralTokens = Pick<
  ThemeTokens,
  | "ink" | "ink2" | "muted" | "faint" | "paper" | "panel" | "wash" | "sunken" | "raised" | "line" | "lineStrong"
  | "chrome" | "chromeRaised" | "chromeLine" | "chromeText" | "chromeMuted" | "sidebar"
  | "teal" | "tealSoft" | "tealLine" | "tealInk" | "focusRing" | "primary" | "scrim" | "shadowBase"
>;
type StateTokens = Omit<ThemeTokens, keyof NeutralTokens>;

const lightStates: StateTokens = {
  accent: colors.accent,
  accentDark: colors.accentDark,
  accentBright: colors.accentBright,
  accentSoft: colors.accentSoft,
  accentLine: colors.accentLine,
  success: colors.success,
  successSoft: colors.successSoft,
  successLine: colors.successLine,
  warning: colors.warning,
  warningSoft: colors.warningSoft,
  warningLine: colors.warningLine,
  danger: colors.danger,
  dangerSoft: colors.dangerSoft,
  dangerLine: colors.dangerLine,
  blue: colors.blue,
  blueSoft: colors.blueSoft,
  blueLine: colors.blueLine,
  onFill: "#ffffff",
  successInk: colors.success,
  dangerInk: colors.danger,
  warningInk: colors.warning,
  blueInk: colors.blue
};

// Mid-tone fills hold white text; the *Dark keys are the strong ink used on *Soft tints,
// so in dark mode they turn light.
const darkStates: StateTokens = {
  accent: "#c24f19",
  accentDark: "#ffb48c",
  accentBright: "#ff8a52",
  accentSoft: "#3b1f11",
  accentLine: "#6e3719",
  success: "#1d8650",
  successSoft: "#0f2a1c",
  successLine: "#1f5a3a",
  warning: "#a86b12",
  warningSoft: "#2e2209",
  warningLine: "#5f4614",
  danger: "#d03c3a",
  dangerSoft: "#341514",
  dangerLine: "#6d2725",
  blue: "#5368d6",
  blueSoft: "#191f40",
  blueLine: "#34408a",
  onFill: "#ffffff",
  successInk: "#5fcb8f",
  dangerInk: "#f2817d",
  warningInk: "#e5ad4f",
  blueInk: "#a2aff6"
};

const petrolLight: NeutralTokens = {
  ink: colors.ink,
  ink2: colors.ink2,
  muted: colors.muted,
  faint: colors.faint,
  paper: colors.paper,
  panel: colors.panel,
  wash: colors.wash,
  sunken: colors.sunken,
  raised: "#ffffff",
  line: colors.line,
  lineStrong: colors.lineStrong,
  chrome: colors.chrome,
  chromeRaised: colors.chromeRaised,
  chromeLine: colors.chromeLine,
  chromeText: colors.chromeText,
  chromeMuted: colors.chromeMuted,
  sidebar: colors.sidebar,
  teal: colors.teal,
  tealSoft: colors.tealSoft,
  tealLine: colors.tealLine,
  tealInk: colors.teal,
  focusRing: colors.focusRing,
  primary: colors.chrome,
  scrim: "rgba(9, 31, 35, 0.56)",
  shadowBase: "#102e33"
};

const petrolDark: NeutralTokens = {
  ink: "#e4eeef",
  ink2: "#c2d2d5",
  muted: "#93a9ad",
  faint: "#7f959a",
  paper: "#0c181b",
  panel: "#122226",
  wash: "#162a2e",
  sunken: "#091315",
  raised: "#1a2f34",
  line: "#233a3f",
  lineStrong: "#36535a",
  chrome: "#081417",
  chromeRaised: "#14292d",
  chromeLine: "#24393e",
  chromeText: "#e8f2f2",
  chromeMuted: "#8ea8ac",
  sidebar: "#081417",
  teal: "#1a8076",
  tealSoft: "#0b2522",
  tealLine: "#1f5a53",
  tealInk: "#46c2b2",
  focusRing: "#46c2b2",
  primary: "#1a8076",
  scrim: "rgba(0, 0, 0, 0.62)",
  shadowBase: "#000000"
};

const graphiteLight: NeutralTokens = {
  ink: "#18181b",
  ink2: "#3f3f46",
  muted: "#52525b",
  faint: "#63636b",
  paper: "#f4f4f5",
  panel: "#ffffff",
  wash: "#fafafa",
  sunken: "#e4e4e7",
  raised: "#ffffff",
  line: "#e4e4e7",
  lineStrong: "#c4c4cc",
  chrome: "#18181b",
  chromeRaised: "#27272a",
  chromeLine: "#3f3f46",
  chromeText: "#fafafa",
  chromeMuted: "#a1a1aa",
  sidebar: "#18181b",
  teal: "#3f3f46",
  tealSoft: "#ececef",
  tealLine: "#d4d4d8",
  tealInk: "#3f3f46",
  focusRing: "#3f3f46",
  primary: "#18181b",
  scrim: "rgba(9, 9, 11, 0.56)",
  shadowBase: "#18181b"
};

const graphiteDark: NeutralTokens = {
  ink: "#f4f4f5",
  ink2: "#d4d4d8",
  muted: "#a1a1aa",
  faint: "#8b8b94",
  paper: "#0f0f11",
  panel: "#18181b",
  wash: "#1c1c20",
  sunken: "#0a0a0b",
  raised: "#222226",
  line: "#2a2a2f",
  lineStrong: "#43434b",
  chrome: "#09090b",
  chromeRaised: "#1f1f23",
  chromeLine: "#2a2a2f",
  chromeText: "#f4f4f5",
  chromeMuted: "#a1a1aa",
  sidebar: "#09090b",
  teal: "#6b6b75",
  tealSoft: "#1f1f22",
  tealLine: "#3f3f46",
  tealInk: "#d4d4d8",
  focusRing: "#d4d4d8",
  primary: "#5a5a63",
  scrim: "rgba(0, 0, 0, 0.62)",
  shadowBase: "#000000"
};

const oceanLight: NeutralTokens = {
  ink: "#0f2433",
  ink2: "#2c4558",
  muted: "#4b6375",
  faint: "#5a7182",
  paper: "#edf3f8",
  panel: "#ffffff",
  wash: "#f5f9fc",
  sunken: "#dde7ef",
  raised: "#ffffff",
  line: "#d8e3ec",
  lineStrong: "#b4c7d6",
  chrome: "#0c2a3f",
  chromeRaised: "#173b54",
  chromeLine: "#2d5370",
  chromeText: "#f2f8fc",
  chromeMuted: "#a9c2d4",
  sidebar: "#0c2a3f",
  teal: "#0b6a9e",
  tealSoft: "#e0f0fa",
  tealLine: "#a6d1ea",
  tealInk: "#0b6a9e",
  focusRing: "#0b6a9e",
  primary: "#0c2a3f",
  scrim: "rgba(7, 26, 40, 0.56)",
  shadowBase: "#0c2a3f"
};

const oceanDark: NeutralTokens = {
  ink: "#e3edf4",
  ink2: "#c0d1de",
  muted: "#91a8b9",
  faint: "#7e95a6",
  paper: "#0a1620",
  panel: "#10202c",
  wash: "#142634",
  sunken: "#07111a",
  raised: "#182d3c",
  line: "#20374a",
  lineStrong: "#33526a",
  chrome: "#06111a",
  chromeRaised: "#12263a",
  chromeLine: "#213a50",
  chromeText: "#e6f0f7",
  chromeMuted: "#8ea8bb",
  sidebar: "#06111a",
  teal: "#1a76ad",
  tealSoft: "#0b2131",
  tealLine: "#1d4d6e",
  tealInk: "#4fb0e6",
  focusRing: "#4fb0e6",
  primary: "#1a76ad",
  scrim: "rgba(0, 0, 0, 0.62)",
  shadowBase: "#000000"
};

const plumLight: NeutralTokens = {
  ink: "#2a1730",
  ink2: "#46304d",
  muted: "#63506a",
  faint: "#725f78",
  paper: "#f5f0f6",
  panel: "#ffffff",
  wash: "#faf7fb",
  sunken: "#ebe2ee",
  raised: "#ffffff",
  line: "#e6dcea",
  lineStrong: "#cbbbd1",
  chrome: "#2b1534",
  chromeRaised: "#3e2449",
  chromeLine: "#573a63",
  chromeText: "#faf3fc",
  chromeMuted: "#c8b2d1",
  sidebar: "#2b1534",
  teal: "#8a3a8f",
  tealSoft: "#f6e6f6",
  tealLine: "#ddb6df",
  tealInk: "#8a3a8f",
  focusRing: "#8a3a8f",
  primary: "#2b1534",
  scrim: "rgba(30, 12, 36, 0.56)",
  shadowBase: "#2b1534"
};

const plumDark: NeutralTokens = {
  ink: "#f1e8f3",
  ink2: "#d6c6da",
  muted: "#ab97b1",
  faint: "#97839e",
  paper: "#150e18",
  panel: "#1d1421",
  wash: "#231927",
  sunken: "#0f0a12",
  raised: "#291d2e",
  line: "#33263a",
  lineStrong: "#4e3b56",
  chrome: "#100a13",
  chromeRaised: "#24182a",
  chromeLine: "#35273c",
  chromeText: "#f5edf7",
  chromeMuted: "#ae98b5",
  sidebar: "#100a13",
  teal: "#a04aa5",
  tealSoft: "#28142b",
  tealLine: "#5c2e60",
  tealInk: "#d88adc",
  focusRing: "#d88adc",
  primary: "#a04aa5",
  scrim: "rgba(0, 0, 0, 0.62)",
  shadowBase: "#000000"
};

export type ThemeDefinition = Readonly<{
  id: ThemeId;
  label: string;
  light: ThemeTokens;
  dark: ThemeTokens;
}>;

export const THEMES: Readonly<Record<ThemeId, ThemeDefinition>> = {
  petrol: { id: "petrol", label: "Petrol", light: { ...petrolLight, ...lightStates }, dark: { ...petrolDark, ...darkStates } },
  graphite: { id: "graphite", label: "Graphite", light: { ...graphiteLight, ...lightStates }, dark: { ...graphiteDark, ...darkStates } },
  ocean: { id: "ocean", label: "Ocean", light: { ...oceanLight, ...lightStates }, dark: { ...oceanDark, ...darkStates } },
  plum: { id: "plum", label: "Plum", light: { ...plumLight, ...lightStates }, dark: { ...plumDark, ...darkStates } }
};

export const THEME_MODE_LABELS: Readonly<Record<ThemeMode, string>> = { system: "Device", light: "Light", dark: "Dark" };

export type ResolvedTheme = Readonly<{ themeId: ThemeId; appearance: ThemeAppearance; tokens: ThemeTokens }>;

/** `systemAppearance` is the device's own light/dark setting; it only matters in "system" mode. */
export function resolveTheme(settings: AppearanceSettings, systemAppearance: ThemeAppearance | null | undefined): ResolvedTheme {
  const appearance: ThemeAppearance = settings.mode === "system" ? systemAppearance === "dark" ? "dark" : "light" : settings.mode;
  const theme = THEMES[settings.themeId] ?? THEMES.petrol;
  return { themeId: theme.id, appearance, tokens: theme[appearance] };
}

/** "#rrggbb" plus an alpha in 0..1 → "rgba(r, g, b, a)". */
export function withAlpha(hex: string, alpha: number): string {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) return hex;
  const [r, g, b] = match.slice(1).map((part) => parseInt(part, 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
