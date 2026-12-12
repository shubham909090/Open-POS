import type { ConnectionState } from "./mobile-types";

export const MOBILE_REFRESH_INTERVAL_MS = 12_000;
export const MOBILE_REALTIME_REFRESH_DEBOUNCE_MS = 500;
export const MOBILE_HEALTH_TIMEOUT_MS = 6_000;
export const MOBILE_DELIVERY_ACTION_TIMEOUT_MS = 15_000;
export const MOBILE_DELIVERY_BADGE_REFRESH_MS = 30_000;

export async function withHubTimeout<T>(request: (signal: AbortSignal) => Promise<T>, timeoutMs = MOBILE_HEALTH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await request(controller.signal);
  } catch (error) {
    if (controller.signal.aborted) throw new Error("The hub didn’t respond. Check Wi-Fi and the hub address.");
    controller.abort();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export function nextConnectionAfterRefresh(input: {
  success: boolean;
  previous: ConnectionState;
  failures: number;
  hasBootstrap: boolean;
  showSpinner: boolean;
}): {
  connection: ConnectionState;
  failures: number;
  shouldShowOfflineMessage: boolean;
} {
  if (input.success)
    return {
      connection: "online",
      failures: 0,
      shouldShowOfflineMessage: false,
    };

  const failures = input.failures + 1;
  const shouldKeepLastKnownOnline =
    input.hasBootstrap && failures < 2 && !input.showSpinner;
  if (shouldKeepLastKnownOnline) {
    return {
      connection: input.previous === "checking" ? "online" : input.previous,
      failures,
      shouldShowOfflineMessage: false,
    };
  }

  return { connection: "offline", failures, shouldShowOfflineMessage: true };
}

export function nextConnectionAfterDevicePairing(): {
  connection: ConnectionState;
  failures: number;
} {
  return { connection: "checking", failures: 0 };
}

export function shouldShowMobileOnboarding(input: {
  setupOpen: boolean;
  deviceToken: string;
  connection: ConnectionState;
}): boolean {
  return (
    input.setupOpen || !input.deviceToken || input.connection === "offline"
  );
}
