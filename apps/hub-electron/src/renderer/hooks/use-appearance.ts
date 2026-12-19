import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { hubApi } from "../hub-api.js";
import { applyAppearance, cacheAppearance, DARK_SCHEME_QUERY, readCachedAppearance } from "../lib/appearance.js";

// A locked Hub answers 401; the cached appearance stays on screen until it unlocks.
export const appearanceQuery = { queryKey: ["appearance"], queryFn: hubApi.appearance, retry: false } as const;

/** Keeps the page on the Hub's saved appearance, including edits from other devices and device light/dark changes. */
export function useAppearance(): void {
  const saved = useQuery(appearanceQuery).data?.appearance;
  useEffect(() => {
    const settings = saved ?? readCachedAppearance();
    if (saved) cacheAppearance(saved);
    applyAppearance(settings);
    if (settings.mode !== "system" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(DARK_SCHEME_QUERY);
    const follow = () => applyAppearance(settings);
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, [saved]);
}
