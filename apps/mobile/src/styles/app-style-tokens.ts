import { Platform, StatusBar, type TextStyle } from "react-native";
import { THEMES, withAlpha, type ResolvedTheme } from "@gaurav-pos/shared";

import { getAndroidStatusBarTopInset } from "../lib/safe-area";

/** Paper stays white in every theme: receipts, QR codes and logos are printed or scanned. */
const PAPER_WHITE = "#ffffff";

/** Blends two "#rrggbb" colours; `amount` 0 keeps `from`, 1 gives `to`. */
function mix(from: string, to: string, amount: number): string {
  const channel = (hex: string, index: number) => parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16);
  const parts = [0, 1, 2].map((index) => Math.round(channel(from, index) * (1 - amount) + channel(to, index) * amount));
  return `#${parts.map((part) => part.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * Mobile palette, mapped from the shared theme tokens.
 * Legacy key names (green*, amber*, blueBill*) are kept so screens stay readable,
 * but "green" is the brand action colour (saffron) and money settled uses `success`.
 *
 * Fill colours (teal, green, success, amber, red, blueBill, primary) carry `inverseText`.
 * Text and icons in those colours use the matching *Ink key (greenBold and amberBold for
 * saffron and amber): the same colour in light mode, a lighter shade in dark mode so it
 * stays readable on dark panels and on the *Soft tints.
 */
export function createPalette({ themeId, appearance, tokens: t }: ResolvedTheme) {
  const dark = appearance === "dark";
  // The shared tokens give dark mode a light teal (focusRing) and saffron (accentDark) ink;
  // the other state colours are lifted toward white until they read at 5:1 or better.
  const lifted = (fill: string) => (dark ? mix(fill, "#ffffff", 0.4) : fill);
  return {
    appearance,
    ink: t.ink,
    inkSoft: t.ink2,
    muted: t.muted,
    faint: t.faint,
    paper: t.panel,
    wash: t.paper,
    sunken: t.sunken,
    softWash: t.wash,
    line: t.line,
    lineSoft: t.line,
    lineStrong: t.lineStrong,
    lineSubtle: withAlpha(t.shadowBase, 0.08),
    chrome: t.chrome,
    chromeRaised: t.chromeRaised,
    chromeLine: t.chromeLine,
    chromeText: t.chromeText,
    chromeMuted: t.chromeMuted,
    /** Filled primary action (Save, Continue). Dark in light mode, the theme colour in dark mode. */
    primary: t.primary,
    teal: t.teal,
    tealSoft: t.tealSoft,
    tealLine: t.tealLine,
    tealInk: dark ? t.focusRing : t.teal,
    green: t.accent,
    greenSoft: t.accentSoft,
    greenBold: t.accentDark,
    /** Saffron text at the brand weight; light mode keeps the fill colour, dark mode its light ink. */
    greenInk: dark ? t.accentDark : t.accent,
    greenLine: t.accentLine,
    accentBright: t.accentBright,
    success: t.success,
    successSoft: t.successSoft,
    successLine: t.successLine,
    successInk: lifted(t.success),
    amber: t.warning,
    amberSoft: t.warningSoft,
    amberBold: lifted(t.warning),
    amberLine: t.warningLine,
    red: t.danger,
    redSoft: t.dangerSoft,
    redLine: t.dangerLine,
    redInk: lifted(t.danger),
    blueBill: t.blue,
    blueBillSoft: t.blueSoft,
    blueBillLine: t.blueLine,
    blueBillInk: lifted(t.blue),
    /** Menus, popovers and inputs that sit above a panel. */
    surfaceElevated: t.raised,
    /** Text and icons on any filled colour. */
    inverseText: t.onFill,
    /** Secondary text on a filled colour or the dark header. */
    inverseMuted: dark ? withAlpha(t.onFill, 0.85) : t.chromeMuted,
    /** Connection status on the dark header bar. */
    headerOnline: dark ? t.focusRing : t.tealLine,
    headerWarning: dark ? lifted(t.warning) : t.warningLine,
    scrim: t.scrim,
    ripple: withAlpha(dark ? t.focusRing : t.teal, 0.14),
    shadow: withAlpha(t.shadowBase, 0.08),
    shadowMedium: withAlpha(t.shadowBase, 0.16),
    shadowStrong: withAlpha(t.shadowBase, 0.3),
    /**
     * Receipt previews, the payment QR card and logo tiles stay on white paper in every theme,
     * so text on them uses the light-mode colours.
     */
    paperWhite: PAPER_WHITE,
    paperInk: THEMES[themeId].light.ink,
    paperMuted: THEMES[themeId].light.muted,
    paperAccent: THEMES[themeId].light.teal,
    /** Thermal receipt print. */
    printInk: "#111111",
    /** Camera viewfinder backdrop. */
    scanner: "#111827",
  };
}

export type Palette = ReturnType<typeof createPalette>;

// One palette object per theme and appearance, so styles built from it can be cached by identity.
const palettes = new WeakMap<object, Palette>();
export function paletteFor(theme: ResolvedTheme): Palette {
  let palette = palettes.get(theme.tokens);
  if (!palette) {
    palette = createPalette(theme);
    palettes.set(theme.tokens, palette);
  }
  return palette;
}

export const androidStatusBarTopInset = getAndroidStatusBarTopInset(Platform.OS, StatusBar.currentHeight);
export const tabularFigures: NonNullable<TextStyle["fontVariant"]> = ["tabular-nums"];
