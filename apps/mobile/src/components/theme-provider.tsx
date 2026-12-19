import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Appearance, StatusBar, useColorScheme } from "react-native";
import * as SystemUI from "expo-system-ui";
import { DEFAULT_APPEARANCE_SETTINGS, resolveTheme, type AppearanceSettings } from "@gaurav-pos/shared";

import { readAppearanceCache, writeAppearanceCache } from "../lib/appearance-cache";
import { paletteFor } from "../styles/app-style-tokens";
import { ThemeContext, type AppTheme } from "../styles/theme";

function sameSettings(a: AppearanceSettings, b: AppearanceSettings) {
  return a.mode === b.mode && a.themeId === b.themeId;
}

/**
 * Resolves the restaurant's theme and the phone's own light/dark setting into one palette.
 * The cached choice is read before the first screen draws, so the app never flashes the
 * wrong colours; Hub updates arrive later through `applySettings` (see useHubAppearance).
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const systemScheme = useColorScheme();
  const [settings, setSettings] = useState<AppearanceSettings | null>(null);
  const cacheWrite = useRef(Promise.resolve());

  useEffect(() => {
    let active = true;
    void readAppearanceCache()
      .catch(() => null)
      .then((cached) => {
        if (active) setSettings((current) => current ?? cached ?? DEFAULT_APPEARANCE_SETTINGS);
      });
    return () => { active = false; };
  }, []);

  const applySettings = useCallback((next: AppearanceSettings) => {
    setSettings((current) => (current && sameSettings(current, next) ? current : next));
    cacheWrite.current = cacheWrite.current.catch(() => {}).then(() => writeAppearanceCache(next));
    void cacheWrite.current.catch(() => { /* The theme still applies; it is fetched again next start. */ });
  }, []);

  const current = settings ?? DEFAULT_APPEARANCE_SETTINGS;
  const palette = paletteFor(resolveTheme(current, systemScheme === "dark" ? "dark" : "light"));
  const theme = useMemo<AppTheme>(() => ({ settings: current, palette, applySettings }), [current, palette, applySettings]);

  // Native alerts and Android's navigation buttons follow the chosen mode, not only the screens.
  const mode = settings?.mode;
  useEffect(() => {
    if (!mode) return;
    try {
      Appearance.setColorScheme(mode === "system" ? "unspecified" : mode);
    } catch { /* Older native builds keep the device setting for system dialogs. */ }
  }, [mode]);

  // The window behind the app (seen while the keyboard or a modal animates) matches the page.
  const loaded = settings !== null;
  useEffect(() => {
    if (loaded) void SystemUI.setBackgroundColorAsync(palette.wash).catch(() => {});
  }, [loaded, palette]);

  if (!settings) return null;
  return (
    <ThemeContext.Provider value={theme}>
      {/* Screens with the dark header bar set light icons themselves; this covers the rest. */}
      <StatusBar barStyle={palette.appearance === "dark" ? "light-content" : "dark-content"} />
      {children}
    </ThemeContext.Provider>
  );
}
