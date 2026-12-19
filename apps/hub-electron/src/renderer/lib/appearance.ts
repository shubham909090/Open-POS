import {
  DEFAULT_APPEARANCE_SETTINGS,
  parseAppearanceSettings,
  resolveTheme,
  withAlpha,
  type AppearanceSettings,
  type ThemeAppearance,
  type ThemeTokens,
} from "@gaurav-pos/shared";

const STORAGE_KEY = "hub-appearance";
/** Resolved colours of the last paint; index.html applies them before any script or stylesheet loads. */
export const PAINT_STORAGE_KEY = "hub-appearance-paint";
export const DARK_SCHEME_QUERY = "(prefers-color-scheme: dark)";

/** focusRing → --focus-ring, ink2 → --ink-2: the names styles/tokens.css uses. */
export function cssVariableName(token: string): string {
  return `--${token.replace(/[A-Z0-9]/g, (character) => `-${character.toLowerCase()}`)}`;
}

/** Every theme token as a CSS custom property, plus shadows built from the theme's shadow colour. */
export function themeCssVariables(tokens: ThemeTokens, appearance: ThemeAppearance): Record<string, string> {
  const variables: Record<string, string> = {};
  for (const [token, value] of Object.entries(tokens)) variables[cssVariableName(token)] = value;
  const shade = (alpha: number) => withAlpha(tokens.shadowBase, alpha);
  if (appearance === "dark") {
    // Shadows barely show on dark surfaces, so a hairline in the line colour outlines raised surfaces.
    variables["--shadow"] = `0 1px 2px ${shade(0.4)}, 0 0 0 1px ${tokens.line}`;
    variables["--shadow-md"] = `0 8px 22px -8px ${shade(0.6)}, 0 2px 4px ${shade(0.3)}, 0 0 0 1px ${tokens.line}`;
    variables["--shadow-lg"] = `0 28px 70px -18px ${shade(0.7)}, 0 10px 24px -12px ${shade(0.5)}, 0 0 0 1px ${tokens.lineStrong}`;
  } else {
    variables["--shadow"] = `0 1px 2px ${shade(0.06)}, 0 0 0 1px ${shade(0.07)}`;
    variables["--shadow-md"] = `0 8px 22px -8px ${shade(0.18)}, 0 2px 4px ${shade(0.06)}, 0 0 0 1px ${shade(0.08)}`;
    variables["--shadow-lg"] = `0 28px 70px -18px ${shade(0.4)}, 0 10px 24px -12px ${shade(0.22)}`;
  }
  return variables;
}

export function systemAppearance(): ThemeAppearance {
  return typeof window.matchMedia === "function" && window.matchMedia(DARK_SCHEME_QUERY).matches ? "dark" : "light";
}

/** Paints the page in the chosen theme. "Device" mode reads the screen's current light/dark setting. */
export function applyAppearance(settings: AppearanceSettings, root: HTMLElement = document.documentElement): void {
  const { appearance, themeId, tokens } = resolveTheme(settings, systemAppearance());
  const variables = themeCssVariables(tokens, appearance);
  for (const [name, value] of Object.entries(variables)) root.style.setProperty(name, value);
  root.style.colorScheme = appearance;
  root.dataset.appearance = appearance;
  root.dataset.theme = themeId;
  try {
    window.localStorage.setItem(PAINT_STORAGE_KEY, JSON.stringify({ appearance, variables }));
  } catch {
    // Without storage the next start paints the default first, then this theme.
  }
}

/** The last appearance this screen showed, so the first paint already uses it. */
export function readCachedAppearance(): AppearanceSettings {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored ? parseAppearanceSettings(JSON.parse(stored)) : DEFAULT_APPEARANCE_SETTINGS;
  } catch {
    return DEFAULT_APPEARANCE_SETTINGS;
  }
}

export function cacheAppearance(settings: AppearanceSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Private or full storage only costs the next start a brief default theme.
  }
}
