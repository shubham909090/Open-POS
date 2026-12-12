/**
 * Canonical design tokens for Gaurav POS.
 *
 * Hub reads these through CSS custom properties (tokens.css + tailwind.config).
 * Mobile reads them directly as TypeScript imports.
 *
 * Keep this minimal — only values used by both apps belong here.
 * Petrol and teal identify navigation. Order and payment states keep distinct colors.
 */

export const colors = {
  ink: "#142b30",
  ink2: "#344e54",
  focusRing: "#116760",
  muted: "#52676d",
  faint: "#617479",
  paper: "#eef3f4",
  panel: "#ffffff",
  wash: "#f6f9f9",
  sunken: "#e1e9ea",
  line: "#dce5e6",
  lineStrong: "#bacbcc",
  chrome: "#102e33",
  chromeRaised: "#1d4045",
  chromeText: "#f4fbfa",
  chromeMuted: "#b1c9cc",
  chromeLine: "#34565c",
  teal: "#116760",
  tealSoft: "#e0f3ee",
  tealLine: "#a8d9cf",
  /** Saffron: kitchen and running table. */
  accent: "#bc430e",
  accentDark: "#91330d",
  accentBright: "#ff884e",
  accentSoft: "#fff1e7",
  accentLine: "#f6c6a4",
  /** Green: settlement or successful action. */
  success: "#137342",
  successSoft: "#e7f6ec",
  successLine: "#acdebd",
  warning: "#8c5507",
  warningSoft: "#fff5dc",
  warningLine: "#ecd18c",
  danger: "#b42328",
  dangerSoft: "#fff0ef",
  dangerLine: "#f4bfbe",
  /** Indigo: bill printed, waiting for money. */
  blue: "#384fb3",
  blueSoft: "#edf1ff",
  blueLine: "#c4cdf9",
  sidebar: "#102e33",
} as const;

export const radius = {
  sm: 6,
  md: 8,
  lg: 12,
  xl: 16,
  full: 9999,
} as const;

export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  "2xl": 24,
  "3xl": 32,
} as const;

export const fontSize = {
  xs: 11,
  sm: 12,
  base: 14,
  md: 15,
  lg: 18,
  xl: 21,
  "2xl": 25,
} as const;

export const controlHeight = { desktop: 34, touch: 44 } as const;
export const feedbackTiming = { successNoticeMs: 4000 } as const;

export type ColorToken = keyof typeof colors;
