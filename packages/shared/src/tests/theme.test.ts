import { describe, expect, it } from "vitest";

import { colors } from "../design-tokens.js";
import { DEFAULT_APPEARANCE_SETTINGS, THEME_IDS, THEMES, parseAppearanceSettings, resolveTheme, type ThemeTokens } from "../theme.js";

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

// [foreground, background, minimum ratio]. Body text needs 4.5; bold button labels and state
// colours used as short labels need 3.
const pairs: Array<[keyof ThemeTokens, keyof ThemeTokens, number]> = [
  ["ink", "panel", 7], ["ink", "paper", 7], ["ink2", "panel", 4.5], ["muted", "panel", 4.5], ["muted", "wash", 4.5], ["faint", "panel", 3.5],
  ["chromeText", "chrome", 7], ["chromeMuted", "chrome", 4.5], ["chromeText", "sidebar", 7],
  ...(["primary", "teal", "accent", "success", "danger", "warning", "blue"] as const).map((fill): [keyof ThemeTokens, keyof ThemeTokens, number] => ["onFill", fill, 3]),
  ...(["teal", "accent", "success", "danger", "warning", "blue"] as const).map((ink): [keyof ThemeTokens, keyof ThemeTokens, number] => [ink, "panel", 3]),
  ...(["tealInk", "successInk", "dangerInk", "warningInk", "blueInk", "accentDark"] as const).map((ink): [keyof ThemeTokens, keyof ThemeTokens, number] => [ink, "panel", 4.5]),
  ["tealInk", "tealSoft", 4.5], ["successInk", "successSoft", 4.5], ["dangerInk", "dangerSoft", 4.5], ["warningInk", "warningSoft", 4.5], ["blueInk", "blueSoft", 4.5],
  ["accentDark", "accentSoft", 4.5], ["success", "successSoft", 3], ["danger", "dangerSoft", 3], ["warning", "warningSoft", 3], ["blue", "blueSoft", 3], ["teal", "tealSoft", 3]
];

describe("themes", () => {
  it("keeps light petrol identical to the original palette so updating changes nothing", () => {
    const light = THEMES.petrol.light;
    for (const [key, value] of Object.entries(colors)) expect(light[key as keyof typeof colors], key).toBe(value);
    expect(resolveTheme(DEFAULT_APPEARANCE_SETTINGS, "dark").tokens).toBe(light);
  });

  it.each(THEME_IDS.flatMap((id) => (["light", "dark"] as const).map((appearance) => [id, appearance] as const)))("%s %s stays readable", (id, appearance) => {
    const tokens = THEMES[id][appearance];
    const failures = pairs
      .filter(([foreground, background]) => !tokens[foreground].startsWith("rgba") && !tokens[background].startsWith("rgba"))
      .map(([foreground, background, minimum]) => ({ pair: `${foreground} on ${background}`, ratio: Number(contrast(tokens[foreground], tokens[background]).toFixed(2)), minimum }))
      .filter(({ ratio, minimum }) => ratio < minimum);
    expect(failures).toEqual([]);
  });

  it("follows the device only in system mode and repairs bad stored values", () => {
    expect(resolveTheme({ mode: "system", themeId: "ocean" }, "dark").appearance).toBe("dark");
    expect(resolveTheme({ mode: "system", themeId: "ocean" }, null).appearance).toBe("light");
    expect(resolveTheme({ mode: "light", themeId: "ocean" }, "dark").appearance).toBe("light");
    expect(parseAppearanceSettings({ mode: "dark", themeId: "removed-theme" })).toEqual({ mode: "dark", themeId: "petrol" });
    expect(parseAppearanceSettings("garbage")).toEqual(DEFAULT_APPEARANCE_SETTINGS);
  });
});
