// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { THEME_IDS, THEMES } from "@gaurav-pos/shared";
import { AppearancePanel } from "../renderer/components/setup/appearance-panel.js";
import { hubApi } from "../renderer/hub-api.js";
import { applyAppearance, themeCssVariables } from "../renderer/lib/appearance.js";

vi.mock("../renderer/hub-api.js", () => ({ hubApi: { appearance: vi.fn(), updateAppearance: vi.fn() } }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("writes every theme token to a CSS variable that tokens.css also declares as the light fallback", () => {
  const fallback = readFileSync(path.join(__dirname, "../renderer/styles/tokens.css"), "utf8");
  for (const id of THEME_IDS) {
    for (const appearance of ["light", "dark"] as const) {
      const variables = themeCssVariables(THEMES[id][appearance], appearance);
      expect(Object.keys(variables)).toHaveLength(Object.keys(THEMES[id][appearance]).length + 3);
      for (const name of Object.keys(variables)) expect(fallback).toContain(`${name}:`);
    }
  }
  expect(themeCssVariables(THEMES.petrol.light, "light")).toMatchObject({ "--ink-2": "#344e54", "--focus-ring": "#116760", "--on-fill": "#ffffff" });

  applyAppearance({ mode: "dark", themeId: "ocean" });
  const root = document.documentElement;
  expect(root.dataset.appearance).toBe("dark");
  expect(root.style.colorScheme).toBe("dark");
  expect(root.style.getPropertyValue("--paper")).toBe(THEMES.ocean.dark.paper);
});

it("switches the theme on click and puts the previous one back when the Hub refuses", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["appearance"], { appearance: { mode: "light", themeId: "petrol" } });
  const setNotice = vi.fn();
  let refuse: (error: Error) => void = () => undefined;
  vi.mocked(hubApi.updateAppearance).mockReturnValue(new Promise((_resolve, reject) => { refuse = reject; }));
  render(<QueryClientProvider client={client}><AppearancePanel setNotice={setNotice} /></QueryClientProvider>);

  const dark = screen.getByRole("radio", { name: "Dark" });
  expect(screen.getByRole("radio", { name: "Light" }).getAttribute("aria-checked")).toBe("true");
  fireEvent.click(dark);
  await waitFor(() => expect(dark.getAttribute("aria-checked")).toBe("true"));
  expect(hubApi.updateAppearance).toHaveBeenCalledWith({ mode: "dark", themeId: "petrol" });

  refuse(new Error("Only captains can change the theme"));
  await waitFor(() => expect(screen.getByRole("radio", { name: "Light" }).getAttribute("aria-checked")).toBe("true"));
  expect(setNotice).toHaveBeenCalledWith({ tone: "bad", text: "Only captains can change the theme" });

  vi.mocked(hubApi.updateAppearance).mockImplementation(async (appearance) => ({ appearance }));
  fireEvent.keyDown(screen.getByRole("radio", { name: /Petrol/ }), { key: "ArrowRight" });
  await waitFor(() => expect(screen.getByRole("radio", { name: /Graphite/ }).getAttribute("aria-checked")).toBe("true"));
  expect(hubApi.updateAppearance).toHaveBeenLastCalledWith({ mode: "light", themeId: "graphite" });
  expect(document.activeElement).toBe(screen.getByRole("radio", { name: /Graphite/ }));
});
