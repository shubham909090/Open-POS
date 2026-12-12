// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useMobileUpdate } from "../hooks/use-mobile-update";

const mocks = vi.hoisted(() => ({
  store: new Map<string, string>(),
  current: { versionCode: 14, versionName: "0.1.14" },
  check: vi.fn(),
  download: vi.fn(),
  cached: vi.fn(),
  install: vi.fn(),
  settings: vi.fn()
}));

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (key: string) => mocks.store.get(key) ?? null,
    setItem: async (key: string, value: string) => { mocks.store.set(key, value); },
    removeItem: async (key: string) => { mocks.store.delete(key); }
  }
}));
vi.mock("../lib/mobile-update-service", () => ({
  installedMobileVersion: mocks.current,
  mobileUpdatesSupported: true,
  checkMobileUpdate: mocks.check,
  downloadMobileApk: mocks.download,
  cachedMobileApkUri: mocks.cached,
  openMobileInstaller: mocks.install,
  openMobileInstallPermission: mocks.settings
}));

const update = { versionCode: 15, versionName: "0.1.15", sha256: "ab".repeat(32) };
const uri = "file:///cache/mobile-update/update.apk";
beforeEach(() => {
  vi.resetAllMocks();
  mocks.store.clear();
  Object.assign(mocks.current, { versionCode: 14, versionName: "0.1.14" });
  mocks.check.mockResolvedValue(update);
  mocks.download.mockResolvedValue(uri);
  mocks.cached.mockReturnValue(uri);
  mocks.install.mockImplementation(async (_update, _uri, _signal, verified) => {
    await verified();
    return "cancelled";
  });
});
afterEach(cleanup);

async function start() {
  const hook = renderHook(useMobileUpdate);
  await act(async () => {});
  return hook;
}

async function attemptUpdate() {
  const hook = await start();
  await act(() => hook.result.current.check());
  await act(() => hook.result.current.downloadAndInstall());
  return hook;
}

it("reports an unconfirmed install and keeps the verified file through permission settings", async () => {
  const { result } = await attemptUpdate();
  expect(result.current).toMatchObject({ status: "error", hasVerifiedDownload: true });
  expect(result.current.error).toContain("0.1.14");
  mocks.settings.mockRejectedValueOnce(new Error("Settings unavailable"));
  await act(() => result.current.openInstallPermission());
  expect(result.current).toMatchObject({ status: "error", error: "Settings unavailable" });
  await act(() => result.current.openInstallPermission());
  expect(result.current).toMatchObject({ status: "ready", error: "" });
  await act(() => result.current.retryInstall());
  expect(mocks.download).toHaveBeenCalledOnce();
  expect(mocks.install).toHaveBeenCalledTimes(2);
});

it("recovers a lost Android activity after restart without automatically opening the installer", async () => {
  (await attemptUpdate()).unmount();
  expect([...mocks.store.values()].map(value => JSON.parse(value))).toEqual([{ versionCode: update.versionCode, sha256: update.sha256, notified: false }]);
  const { result } = await start();
  expect(result.current).toMatchObject({ status: "interrupted", available: null });
  expect(result.current.launchNotice).toContain("0.1.14");
  expect(mocks.check).toHaveBeenCalledOnce();
  expect(mocks.install).toHaveBeenCalledOnce();
  await act(() => result.current.check());
  expect(result.current.launchNotice).toBe("");
  expect(result.current.status).toBe("ready");
  mocks.install.mockRejectedValueOnce(new Error("File is damaged"));
  await act(() => result.current.retryInstall());
  expect(mocks.download).toHaveBeenCalledOnce();
  expect(result.current).toMatchObject({ status: "error", hasVerifiedDownload: false });
  await act(() => result.current.retryInstall());
  expect(mocks.download).toHaveBeenCalledTimes(2);
});

it("only shows one launch notice per interruption and leaves recovery available in settings", async () => {
  (await attemptUpdate()).unmount();
  const interrupted = await start();
  expect(interrupted.result.current.launchNotice).toContain("App update");
  act(() => interrupted.result.current.dismissLaunchNotice());
  expect(interrupted.result.current.launchNotice).toBe("");
  interrupted.unmount();
  const next = await start();
  expect(next.result.current).toMatchObject({ status: "interrupted", launchNotice: "" });
  await act(() => next.result.current.check());
  expect(next.result.current.status).toBe("ready");
});

it("requires a fresh download when an interrupted update has been replaced", async () => {
  (await attemptUpdate()).unmount();
  const { result } = await start();
  mocks.check.mockResolvedValue({ ...update, sha256: "cd".repeat(32) });
  await act(() => result.current.check());
  expect(result.current.status).toBe("available");
  await act(() => result.current.downloadAndInstall());
  expect(mocks.download).toHaveBeenCalledTimes(2);
});

it("only confirms installation after a restart on the requested build or newer", async () => {
  mocks.install.mockImplementation(async (_update, _uri, _signal, verified) => {
    await verified();
    return "accepted";
  });
  const hook = await attemptUpdate();
  expect(hook.result.current.status).toBe("pending_restart");
  hook.unmount();
  Object.assign(mocks.current, { versionCode: 15, versionName: "0.1.15" });
  const updated = await start();
  expect(updated.result.current).toMatchObject({ status: "installed", currentVersion: "0.1.15" });
  expect(updated.result.current.launchNotice).toContain("0.1.15");
  expect(mocks.store.size).toBe(0);
});
