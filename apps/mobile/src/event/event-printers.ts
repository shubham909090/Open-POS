import type { PairedBluetoothDevice } from "../../modules/bluetooth-printer";

const PRINTER_NAME_PATTERN = /print|pos|mtp|pt-?\d|rpp|thermal|bt-?58|srt|-58\b|58mm|80mm|zj|goojprt|xprinter|hoin|mpt|inner|receipt/i;

/** Printers first: Android's imaging class, then printer-like names, then the rest. */
export function rankPrinters(devices: PairedBluetoothDevice[]): Array<PairedBluetoothDevice & { likely: boolean }> {
  return devices
    .filter((device) => device.classic)
    .map((device) => ({ ...device, likely: device.imaging || PRINTER_NAME_PATTERN.test(device.name) }))
    .sort((a, b) => Number(b.likely) - Number(a.likely) || a.name.localeCompare(b.name));
}
