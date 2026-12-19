import { useCallback, useEffect, useRef, useState } from "react";
import { parseAppearanceSettings, type AppearanceSettings } from "@gaurav-pos/shared";

import type { HubClient } from "../lib/hub-client";
import { isHubHttpError } from "../lib/hub-client-helpers";
import { useAppTheme } from "../styles/theme";

/**
 * Keeps this phone on the restaurant-wide theme: fetches it whenever the hub comes online,
 * follows `appearance.updated` pushes, and lets captains and admins change it.
 * Changes show at once and roll back if the hub refuses them.
 */
export function useHubAppearance({ client, online }: { client: HubClient; online: boolean }) {
  const { settings, applySettings } = useAppTheme();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const mounted = useRef(true);
  const currentClient = useRef(client);
  currentClient.current = client;
  // Last value the hub confirmed; a failed save returns to it.
  const confirmed = useRef(settings);
  const refreshGeneration = useRef(0);
  const saveGeneration = useRef(0);
  const pendingSaves = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const receive = useCallback((value: unknown) => {
    const next = parseAppearanceSettings(value);
    confirmed.current = next;
    // While a save is in flight its result decides what is shown.
    if (pendingSaves.current === 0) applySettings(next);
  }, [applySettings]);

  const refresh = useCallback(async () => {
    const generation = ++refreshGeneration.current;
    try {
      const result = await client.appearance();
      if (mounted.current && currentClient.current === client && generation === refreshGeneration.current) receive(result.appearance);
    } catch {
      // Older hubs have no theme setting; the phone keeps its cached one.
    }
  }, [client, receive]);

  useEffect(() => {
    if (!online) return;
    void refresh();
    return client.subscribeRealtime((event) => {
      if (event.type !== "appearance.updated") return;
      const appearance = (event.result as { appearance?: unknown } | undefined)?.appearance;
      if (appearance) {
        refreshGeneration.current++;
        receive(appearance);
      } else {
        void refresh();
      }
    });
  }, [client, online, receive, refresh]);

  async function save(next: AppearanceSettings): Promise<void> {
    if (!online) {
      setError("Connect to the hub to change the theme.");
      return;
    }
    const generation = ++saveGeneration.current;
    refreshGeneration.current++;
    pendingSaves.current++;
    setError("");
    setSaving(true);
    applySettings(next);
    try {
      const result = await client.updateAppearance(next);
      confirmed.current = parseAppearanceSettings(result.appearance);
    } catch (failure) {
      if (mounted.current && currentClient.current === client && generation === saveGeneration.current) {
        setError(isHubHttpError(failure) && failure.status === 404
          ? "Update Hub to change the theme from a phone."
          : failure instanceof Error ? failure.message : "Could not change the theme.");
      }
    } finally {
      pendingSaves.current--;
      if (mounted.current && pendingSaves.current === 0) {
        // Success shows the hub's value; failure goes back to the last one it confirmed.
        applySettings(confirmed.current);
        setSaving(false);
      }
    }
  }

  return { settings, saving, error, save };
}
