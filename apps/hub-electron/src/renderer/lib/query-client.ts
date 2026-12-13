import { QueryClient } from "@tanstack/react-query";

// Every request goes to this Hub on the same machine or LAN. The OS reporting
// "offline" (no internet) must not pause Print + KOT or other local calls.
export function createHubQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: 3_000, retry: 1, refetchOnWindowFocus: true, networkMode: "always" },
      mutations: { networkMode: "always" },
    },
  });
}
