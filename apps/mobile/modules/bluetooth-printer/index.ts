import { requireOptionalNativeModule } from "expo";
import { PermissionsAndroid, Platform } from "react-native";

export type PairedBluetoothDevice = {
  name: string;
  address: string;
  /** Android reports the device as an imaging device (printers usually do). */
  imaging: boolean;
  uncategorized: boolean;
  /** Classic (or dual-mode) Bluetooth: the kind serial ESC/POS printers use. */
  classic: boolean;
};

type BluetoothPrinterModule = {
  isSupported(): boolean;
  isEnabled(): boolean;
  getPairedDevices(): Promise<PairedBluetoothDevice[]>;
  print(address: string, base64: string): Promise<boolean>;
  disconnect(): Promise<boolean>;
};

function nativeModule(): BluetoothPrinterModule | null {
  return Platform.OS === "android" ? requireOptionalNativeModule<BluetoothPrinterModule>("BluetoothPrinter") : null;
}

/** Expo wraps native errors as "Call to function … has been rejected. → Caused by: <reason>". Keep the reason. */
export function cleanPrinterError(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error ?? "");
  const cause = /Caused by:\s*([\s\S]+)$/.exec(message)?.[1];
  const reason = (cause ?? message).replace(/^[\w.$]+Exception:\s*/, "").trim();
  return new Error(reason && !/has been rejected/.test(reason) ? reason : "Printer not reachable. Check it is on, charged and near this phone.");
}

function requireModule(): BluetoothPrinterModule {
  const module = nativeModule();
  if (!module) throw new Error("Bluetooth printing needs the latest Android app.");
  return module;
}

export function isBluetoothPrintingSupported(): boolean {
  try {
    return nativeModule()?.isSupported() ?? false;
  } catch {
    return false;
  }
}

/** Android 12+ asks for "Nearby devices" before apps can talk to paired Bluetooth devices. */
export async function ensureBluetoothPermission(): Promise<boolean> {
  if (Platform.OS !== "android") return false;
  if (typeof Platform.Version === "number" && Platform.Version < 31) return true;
  const permission = PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT;
  if (!permission) return true;
  if (await PermissionsAndroid.check(permission)) return true;
  const result = await PermissionsAndroid.request(permission);
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

export async function getPairedBluetoothDevices(): Promise<PairedBluetoothDevice[]> {
  const module = requireModule();
  if (!(await ensureBluetoothPermission())) throw new Error("Allow Nearby devices permission to see printers.");
  try {
    return await module.getPairedDevices();
  } catch (error) {
    throw cleanPrinterError(error);
  }
}

export async function printToBluetoothPrinter(address: string, base64: string): Promise<void> {
  const module = requireModule();
  if (!(await ensureBluetoothPermission())) throw new Error("Allow Nearby devices permission to print.");
  try {
    await module.print(address, base64);
  } catch (error) {
    throw cleanPrinterError(error);
  }
}

export async function disconnectBluetoothPrinter(): Promise<void> {
  await nativeModule()?.disconnect();
}
