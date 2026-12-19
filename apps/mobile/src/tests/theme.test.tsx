// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { THEME_IDS, THEMES, colors, resolveTheme, type AppearanceSettings, type ThemeAppearance } from "@gaurav-pos/shared";

import { ThemeProvider } from "../components/theme-provider";
import { useHubAppearance } from "../hooks/use-hub-appearance";
import { createPalette } from "../styles/app-style-tokens";
import { usePalette } from "../styles/theme";

vi.mock("react-native", () => ({
  Appearance: { setColorScheme: vi.fn() },
  Platform: { OS: "android" },
  StatusBar: Object.assign(() => null, { currentHeight: 0 }),
  StyleSheet: { create: (value: unknown) => value },
  useColorScheme: () => "light",
}));
vi.mock("expo-system-ui", () => ({ setBackgroundColorAsync: vi.fn(async () => {}) }));
const storage = vi.hoisted(() => new Map<string, string>());
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: vi.fn(async (key: string) => storage.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => { storage.set(key, value); }),
  },
}));
afterEach(() => { cleanup(); storage.clear(); });

// The static palette the app shipped before themes; light Petrol must still match it.
const legacyPalette = {
  ink: colors.ink, inkSoft: colors.ink2, muted: colors.muted, faint: colors.faint, paper: colors.panel, wash: colors.paper,
  sunken: colors.sunken, softWash: colors.wash, line: colors.line, lineSoft: colors.line, lineStrong: colors.lineStrong,
  lineSubtle: "rgba(16,46,51,0.08)", chrome: colors.chrome, chromeRaised: colors.chromeRaised, chromeText: colors.chromeText,
  chromeMuted: colors.chromeMuted, teal: colors.teal, tealSoft: colors.tealSoft, tealLine: colors.tealLine, green: colors.accent,
  greenSoft: colors.accentSoft, greenBold: colors.accentDark, greenLine: colors.accentLine, accentBright: colors.accentBright,
  success: colors.success, successSoft: colors.successSoft, successLine: colors.successLine, amber: colors.warning,
  amberSoft: colors.warningSoft, amberBold: colors.warning, amberLine: colors.warningLine, red: colors.danger, redSoft: colors.dangerSoft,
  redLine: colors.dangerLine, surfaceElevated: "#ffffff", inverseText: "#ffffff", inverseMuted: colors.chromeMuted,
  shadow: "rgba(16,46,51,0.08)", shadowMedium: "rgba(16,46,51,0.16)", shadowStrong: "rgba(16,46,51,0.30)", blueBill: colors.blue,
  blueBillSoft: colors.blueSoft, blueBillLine: colors.blueLine, scanner: "#111827",
};
const sameColour = (value: string) => value.replace(/\s/g, "").replace(/0\.30\)$/, "0.3)");

it("keeps light Petrol identical to the old look and gives every theme a full palette", () => {
  const petrol = createPalette(resolveTheme({ mode: "light", themeId: "petrol" }, null));
  for (const [key, value] of Object.entries(legacyPalette)) {
    expect(sameColour(petrol[key as keyof typeof petrol] as string), key).toBe(sameColour(value));
  }
  // Text roles equal their fills in light mode, so nothing changes until dark mode is chosen.
  expect([petrol.tealInk, petrol.redInk, petrol.successInk, petrol.blueBillInk, petrol.primary])
    .toEqual([colors.teal, colors.danger, colors.success, colors.blue, colors.chrome]);

  for (const themeId of THEME_IDS) {
    for (const appearance of ["light", "dark"] as ThemeAppearance[]) {
      const palette = createPalette(resolveTheme({ mode: appearance, themeId }, null));
      for (const [key, value] of Object.entries(palette)) {
        if (key === "appearance" || key === "themeKey") continue;
        expect(value, `${themeId} ${appearance} ${key}`).toMatch(/^(#[0-9a-f]{6}|rgba\(\d+, \d+, \d+, [\d.]+\))$/i);
      }
      expect(Object.keys(palette)).toEqual(expect.arrayContaining(Object.keys(legacyPalette)));
      // Paper stays white with light-mode print so receipts and the payment QR read the same in dark mode.
      expect([palette.paperWhite, palette.paperInk]).toEqual(["#ffffff", THEMES[themeId].light.ink]);
    }
  }
  const dark = createPalette(resolveTheme({ mode: "dark", themeId: "petrol" }, null));
  expect(dark.tealInk).toBe(THEMES.petrol.dark.focusRing);
  expect(dark.redInk).not.toBe(dark.red);
});

it("opens in the cached theme, follows Hub, and rolls back a refused change", async () => {
  storage.set("gaurav-pos:appearance", JSON.stringify({ mode: "dark", themeId: "plum" }));
  let pushAppearance!: (event: { type: string; result?: unknown }) => void;
  const hubValue: AppearanceSettings = { mode: "light", themeId: "ocean" };
  const client = {
    appearance: vi.fn(async () => ({ appearance: hubValue })),
    updateAppearance: vi.fn(async () => { throw new Error("Only a captain or admin can change the theme."); }),
    subscribeRealtime: vi.fn((listener: typeof pushAppearance) => { pushAppearance = listener; return () => {}; }),
  };
  const wrapper = ({ children }: { children: ReactNode }) => createElement(ThemeProvider, null, children);

  const offline = renderHook(() => ({ hub: useHubAppearance({ client: client as never, online: false }), palette: usePalette() }), { wrapper });
  await waitFor(() => expect(offline.result.current?.hub.settings).toEqual({ mode: "dark", themeId: "plum" }));
  expect(offline.result.current.palette.paper).toBe(THEMES.plum.dark.panel);
  expect(client.appearance).not.toHaveBeenCalled();
  offline.unmount();

  const { result } = renderHook(() => ({ hub: useHubAppearance({ client: client as never, online: true }), palette: usePalette() }), { wrapper });
  await waitFor(() => expect(result.current?.hub.settings).toEqual(hubValue));
  expect(result.current.palette.paper).toBe(THEMES.ocean.light.panel);
  await waitFor(() => expect(JSON.parse(storage.get("gaurav-pos:appearance") ?? "null")).toEqual(hubValue));

  act(() => pushAppearance({ type: "appearance.updated", result: { appearance: { mode: "dark", themeId: "graphite" } } }));
  expect(result.current.hub.settings).toEqual({ mode: "dark", themeId: "graphite" });

  await act(async () => { await result.current.hub.save({ mode: "light", themeId: "graphite" }); });
  expect(client.updateAppearance).toHaveBeenCalledWith({ mode: "light", themeId: "graphite" });
  expect(result.current.hub.settings).toEqual({ mode: "dark", themeId: "graphite" });
  expect(result.current.hub.error).toBe("Only a captain or admin can change the theme.");
});
