import { useState } from "react";
import { Alert, Text, View } from "react-native";
import * as IntentLauncher from "expo-intent-launcher";
import { Bluetooth, Check, Printer, Ruler } from "lucide-react-native";
import { getPairedBluetoothDevices, isBluetoothPrintingSupported } from "../../modules/bluetooth-printer";
import { Pressable } from "../components/pressable";
import { Button, Section } from "../components/ui-primitives";
import { usePalette } from "../styles/theme";
import { rankPrinters } from "./event-printers";
import { useEventStyles } from "./event-styles";
import { EVENT_PAPER_OPTIONS, type EventSettings } from "./event-types";

export function EventPrinterPanel({ settings, testing, onSave, onTestPrint, onSizeTest }: {
  settings: EventSettings;
  testing: boolean;
  onSave: (patch: Partial<EventSettings>) => Promise<void>;
  onTestPrint: () => void;
  onSizeTest: () => void;
}) {
  const ev = useEventStyles();
  const palette = usePalette();
  const [devices, setDevices] = useState<ReturnType<typeof rankPrinters> | null>(null);
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [widthError, setWidthError] = useState("");
  const supported = isBluetoothPrintingSupported();
  const { printerAddress, printerName } = settings;
  const missing = printerAddress && devices && !devices.some((device) => device.address === printerAddress);
  const likelyCount = devices?.filter((device) => device.likely).length ?? 0;
  const canTest = supported && Boolean(printerAddress) && !missing && !saving && !scanning;

  const findPrinters = async () => {
    setScanning(true);
    setError("");
    try {
      setDevices(rankPrinters(await getPairedBluetoothDevices()));
    } catch (failure) {
      setDevices(null);
      setError(failure instanceof Error ? failure.message : "Could not read Bluetooth devices.");
    } finally {
      setScanning(false);
    }
  };

  const save = async (patch: Partial<EventSettings>) => {
    const showError = patch.paperWidth ? setWidthError : setError;
    setSaving(true);
    showError("");
    try {
      await onSave(patch);
    } catch {
      showError("Couldn’t save printer settings on this phone. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const openBluetoothSettings = () => {
    void IntentLauncher.startActivityAsync("android.settings.BLUETOOTH_SETTINGS")
      .then(findPrinters)
      .catch(() => setError("Open Bluetooth from the phone’s Settings app."));
  };

  return (
    <>
      <Section title="Bluetooth printer" icon={Printer}>
        {printerAddress ? (
          <View style={ev.row}>
            <View style={ev.flex}>
              <Text style={ev.itemName}>{printerName || "Saved printer"}</Text>
              <Text style={ev.small} selectable>{printerAddress} · {settings.paperWidth} mm</Text>
            </View>
            <Button
              tone="quiet"
              label="Forget"
              disabled={testing || saving || scanning}
              onPress={() => Alert.alert("Forget this printer?", "This clears the event printer choice on this phone. It stays paired in Android.", [
                { text: "Cancel", style: "cancel" },
                { text: "Forget", style: "destructive", onPress: () => void save({ printerAddress: null, printerName: null }) },
              ])}
            />
          </View>
        ) : (
          <Text style={ev.muted}>Pair the printer in Android Bluetooth settings, then choose it here.</Text>
        )}
        {!supported ? <Text style={ev.noPrinterText}>Bluetooth printing is unavailable on this device or app build.</Text> : null}
        {missing ? <Text style={ev.noPrinterText} accessibilityLiveRegion="polite">Saved printer missing from the paired list. Pair it again or choose another printer.</Text> : null}
        <View style={ev.row}>
          <Button label={devices ? "Refresh list" : "Find printers"} tone={printerAddress ? "secondary" : "primary"} onPress={() => void findPrinters()} busy={scanning} disabled={!supported || saving || testing} style={ev.half} />
          <Button label="Test print" tone={printerAddress ? "primary" : "secondary"} onPress={onTestPrint} busy={testing} disabled={!canTest} style={ev.half} />
        </View>
        {error ? <Text style={[ev.small, { color: palette.redInk }]} accessibilityLiveRegion="polite">{error}</Text> : null}
        {devices ? (
          <>
            <View style={ev.rowWrap} accessibilityLiveRegion="polite">
              <Text style={ev.sectionLabel}>{likelyCount} likely printer{likelyCount === 1 ? "" : "s"}</Text>
              <Text style={ev.small}>{devices.length} paired Classic device{devices.length === 1 ? "" : "s"}</Text>
            </View>
            {devices.length > 0 ? (
              <View style={ev.list} accessibilityRole="radiogroup">
                {devices.map((device, index) => {
                  const selected = device.address === printerAddress;
                  const Icon = device.likely ? Printer : Bluetooth;
                  return (
                    <Pressable
                      key={device.address}
                      accessibilityRole="radio"
                      accessibilityLabel={`Use ${device.name || "unnamed device"}, ${device.address}`}
                      accessibilityState={{ checked: selected }}
                      disabled={saving || testing || scanning || selected}
                      onPress={() => void save({ printerAddress: device.address, printerName: device.name || device.address })}
                      style={[ev.listRow, index === 0 && ev.listRowFirst, selected && ev.listRowActive]}
                    >
                      <Icon color={device.likely ? palette.tealInk : palette.muted} size={18} />
                      <View style={ev.flex}>
                        <Text style={ev.itemName}>{device.name || "Unnamed device"}</Text>
                        <Text style={ev.small}>{device.address}</Text>
                        {!device.likely ? <Text style={ev.small}>Other Bluetooth device</Text> : null}
                      </View>
                      {selected ? <Check color={palette.tealInk} size={20} /> : null}
                    </Pressable>
                  );
                })}
              </View>
            ) : <Text style={ev.small}>No paired Bluetooth Classic devices. Pair your printer before refreshing.</Text>}
          </>
        ) : null}
        {supported ? (
          <Button label="Bluetooth settings" icon={<Bluetooth size={18} color={palette.tealInk} />} tone="quiet" onPress={openBluetoothSettings} disabled={scanning || saving || testing} />
        ) : null}
      </Section>

      <Section title="Paper roll width" icon={Ruler}>
        <View style={ev.segment} accessibilityRole="radiogroup">
          {EVENT_PAPER_OPTIONS.map((option) => {
            const active = settings.paperWidth === option.width;
            return (
              <Pressable
                key={option.width}
                accessibilityRole="radio"
                accessibilityLabel={`${option.label} paper`}
                accessibilityState={{ checked: active }}
                disabled={saving || testing || active}
                onPress={() => void save({ paperWidth: option.width })}
                style={[ev.segmentOption, active && ev.segmentOptionActive]}
              >
                <Text style={[ev.segmentText, active && ev.segmentTextActive]}>{option.label}</Text>
              </Pressable>
            );
          })}
        </View>
        {widthError ? <Text style={ev.error} accessibilityLiveRegion="polite">{widthError}</Text> : null}
        <Text style={ev.small}>For narrow rolls, run a size test. Choose the widest line with both | edges on the paper.</Text>
        <Button label="Size test" tone="secondary" onPress={onSizeTest} busy={testing} disabled={!canTest} />
      </Section>
    </>
  );
}
