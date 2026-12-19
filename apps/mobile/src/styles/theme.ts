import { createContext, useContext } from "react";
import { StyleSheet, type TextInputProps } from "react-native";
import { DEFAULT_APPEARANCE_SETTINGS, resolveTheme, type AppearanceSettings } from "@gaurav-pos/shared";

import { paletteFor, type Palette } from "./app-style-tokens";

export type AppTheme = Readonly<{
  /** The restaurant-wide choice from Hub (or the phone's cached copy of it). */
  settings: AppearanceSettings;
  palette: Palette;
  /** Shows a new choice at once and keeps it on the phone for the next start. */
  applySettings: (settings: AppearanceSettings) => void;
}>;

const defaultTheme: AppTheme = {
  settings: DEFAULT_APPEARANCE_SETTINGS,
  palette: paletteFor(resolveTheme(DEFAULT_APPEARANCE_SETTINGS, null)),
  applySettings: () => {},
};

/** Without a ThemeProvider (tests, previews) screens get the default light Petrol palette. */
export const ThemeContext = createContext<AppTheme>(defaultTheme);

export function useAppTheme(): AppTheme {
  return useContext(ThemeContext);
}

export function usePalette(): Palette {
  return useContext(ThemeContext).palette;
}

/**
 * Turns a style factory into a hook. Styles are built once per palette (one per theme and
 * light/dark), not on every render.
 */
export function createThemedStyles<T extends StyleSheet.NamedStyles<T>>(factory: (palette: Palette) => T): () => T {
  const cache = new WeakMap<Palette, T>();
  return function useThemedStyles() {
    const palette = usePalette();
    let styles = cache.get(palette);
    if (!styles) {
      styles = StyleSheet.create(factory(palette));
      cache.set(palette, styles);
    }
    return styles;
  };
}

/** Placeholder, cursor and keyboard colours for raw TextInputs (Field already applies them). */
export function useInputColors(): Pick<TextInputProps, "placeholderTextColor" | "selectionColor" | "cursorColor" | "keyboardAppearance"> {
  const palette = usePalette();
  return {
    placeholderTextColor: palette.muted,
    selectionColor: palette.tealInk,
    cursorColor: palette.tealInk,
    keyboardAppearance: palette.appearance,
  };
}
