// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Alert } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useDevicePairing } from "../hooks/use-device-pairing";

vi.mock("react-native", () => ({ Alert: { alert: vi.fn() } }));
vi.mock("expo-camera", () => ({ useCameraPermissions: () => [{ granted: true }, vi.fn()] }));
vi.mock("@react-native-async-storage/async-storage", () => ({ default: { multiSet: vi.fn() } }));

const savedUrl = "http://192.168.1.10:3737";
const newUrl = "http://192.168.1.20:3737";
const paired = { deviceId: "phone", deviceName: "Floor", role: "captain", token: "new-token" };
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function setup(token = "saved-token") {
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  const callbacks = {
    setHubUrlState: vi.fn(), setDeviceTokenState: vi.fn(), setDeviceRoleState: vi.fn(),
    setDeviceNameState: vi.fn(), setMessage: vi.fn(), onDevicePaired: vi.fn(),
  };
  const { result } = renderHook(() => useDevicePairing(callbacks));
  act(() => result.current.hydrateDrafts(savedUrl, token));
  return { result, callbacks, fetch };
}

afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

it("supports offline first-time setup and writes both connection keys together", async () => {
  const { result, fetch } = setup("");
  act(() => {
    result.current.setHubUrlDraft(" 192.168.1.20:3737/// ");
    result.current.setDeviceTokenDraft(" manual-token ");
  });
  await act(() => result.current.saveHubConnection());
  expect(fetch).not.toHaveBeenCalled();
  expect(AsyncStorage.multiSet).toHaveBeenCalledWith([
    ["gaurav-pos:hub-url", newUrl], ["gaurav-pos:device-token", "manual-token"],
  ]);
});

it("protects an existing pairing from blank or invalid fields and unusable QR data", async () => {
  const { result, fetch } = setup();
  act(() => result.current.handleScannedPayload(JSON.stringify({ kind: "gaurav-pos-pairing", hubUrl: {}, code: 123456 })));
  expect(Alert.alert).toHaveBeenCalledWith("Unsupported QR", expect.any(String));
  expect(result.current.hubUrlDraft).toBe(savedUrl);
  for (const address of ["", "localhost:3737", "http:///invalid", "192.168.1.300:3737"]) {
    act(() => result.current.setHubUrlDraft(address));
    await act(() => result.current.saveHubConnection());
  }
  act(() => {
    result.current.setHubUrlDraft(newUrl);
    result.current.setDeviceTokenDraft(" ");
  });
  await act(() => result.current.saveHubConnection());
  expect(fetch).not.toHaveBeenCalled();
  expect(AsyncStorage.multiSet).not.toHaveBeenCalled();
});

it("verifies both the hub and saved phone before committing a changed IP", async () => {
  const { result, callbacks, fetch } = setup();
  act(() => result.current.setHubUrlDraft(newUrl));
  fetch.mockResolvedValueOnce(response({ unrelated: true }));
  await act(() => result.current.saveHubConnection());
  expect(fetch).toHaveBeenCalledOnce();
  fetch.mockResolvedValueOnce(response({ ok: true })).mockResolvedValueOnce(response({ error: "Unknown device" }, 401));
  await act(() => result.current.saveHubConnection());
  expect(AsyncStorage.multiSet).not.toHaveBeenCalled();
  expect(callbacks.setHubUrlState).not.toHaveBeenCalled();
  fetch.mockResolvedValueOnce(response({ ok: true })).mockResolvedValueOnce(response({ id: "one", name: "Phone", role: "waiter" }));
  await act(() => result.current.saveHubConnection());
  expect(callbacks.setHubUrlState).toHaveBeenCalledWith(newUrl);
  expect(callbacks.setDeviceTokenState).toHaveBeenCalledWith("saved-token");
  expect(callbacks.setDeviceRoleState).toHaveBeenCalledWith("waiter");
  expect(callbacks.setDeviceNameState).toHaveBeenCalledWith("Phone");
  expect(AsyncStorage.multiSet).toHaveBeenCalledOnce();
});

it("serializes manual and QR actions and never sends the old password during public exchange", async () => {
  const { result, callbacks, fetch } = setup();
  act(() => result.current.setPairingPayload(JSON.stringify({ kind: "gaurav-pos-pairing", version: 1, hubUrl: newUrl, code: "123456" })));
  fetch.mockResolvedValueOnce(response(paired));
  await act(async () => {
    await Promise.all([result.current.pairDevice(), result.current.pairDevice(), result.current.saveHubConnection()]);
  });
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch.mock.calls[0]?.[0]).toBe(`${newUrl}/devices/pair/exchange`);
  expect(fetch.mock.calls[0]?.[1]?.headers).not.toMatchObject({ "x-device-token": "saved-token" });
  expect(callbacks.onDevicePaired).toHaveBeenCalledOnce();
  expect(callbacks.setDeviceTokenState).toHaveBeenCalledWith("new-token");
  expect(result.current.pairingAction).toBeNull();
});

it("reports a storage failure separately and leaves the original connection active", async () => {
  const { result, callbacks, fetch } = setup();
  act(() => result.current.setPairingCode("123456"));
  fetch.mockResolvedValueOnce(response(paired));
  vi.mocked(AsyncStorage.multiSet).mockRejectedValueOnce(new Error("Storage full"));
  await act(() => result.current.pairDevice());
  expect(Alert.alert).toHaveBeenCalledWith("Couldn’t save connection", expect.stringContaining("new pairing code"));
  expect(callbacks.onDevicePaired).not.toHaveBeenCalled();
  expect(callbacks.setHubUrlState).not.toHaveBeenCalled();
  expect(result.current.deviceTokenDraft).toBe("saved-token");
  expect(result.current.pairingAction).toBeNull();
});
