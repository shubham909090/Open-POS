import { describe, expect, it, vi } from "vitest";

vi.mock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.mock("react-native", () => ({ Platform: { OS: "android", Version: 34 }, PermissionsAndroid: {} }));

const { cleanPrinterError } = await import("../../modules/bluetooth-printer");

describe("printer error messages", () => {
  it("keeps only the human reason from Expo's wrapped native error", () => {
    const wrapped = new Error("Call to function 'BluetoothPrinter.getPairedDevices' has been rejected.\n→ Caused by: Bluetooth is off. Turn it on and try again.");
    expect(cleanPrinterError(wrapped).message).toBe("Bluetooth is off. Turn it on and try again.");
  });

  it("falls back to plain guidance when there is no reason", () => {
    expect(cleanPrinterError(new Error("Call to function 'BluetoothPrinter.print' has been rejected.")).message).toMatch(/Printer not reachable/);
    expect(cleanPrinterError(new Error("Printing stopped part way.")).message).toBe("Printing stopped part way.");
  });
});
