import { useEffect, useState } from "react";
import { Alert, ScrollView, Text, View } from "react-native";
import { FileText, History, LogOut } from "lucide-react-native";
import { FormModal } from "../components/form-modal";
import { Button, Field, Section } from "../components/ui-primitives";
import { EventPrinterPanel } from "./event-printer-panel";
import { usePalette } from "../styles/theme";
import { formatEventAmount } from "./event-format";
import { buildTestReceipt, receiptPreviewText } from "./event-receipt";
import { useEventStyles } from "./event-styles";
import { formatBillCode, normalizePhoneCode, type EventBill, type EventSettings } from "./event-types";

export function EventSetupScreen({
  settings,
  bills,
  nextNumber,
  notice,
  exporting,
  testing,
  onSave,
  onTestPrint,
  onSizeTest,
  onExport,
  onDeleteAll,
  onExit,
  onDirtyChange,
  printing,
}: {
  settings: EventSettings;
  bills: EventBill[];
  nextNumber: number;
  notice: React.ReactNode;
  exporting: boolean;
  testing: boolean;
  onSave: (patch: Partial<EventSettings>) => Promise<void>;
  onTestPrint: () => void;
  onSizeTest: () => void;
  onExport: () => void;
  onDeleteAll: () => Promise<void>;
  onExit: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  printing?: boolean;
}) {
  const ev = useEventStyles();
  const palette = usePalette();
  const [eventName, setEventName] = useState(settings.eventName);
  const [headerLine, setHeaderLine] = useState(settings.headerLine);
  const [footerLine, setFooterLine] = useState(settings.footerLine);
  const [phoneCode, setPhoneCode] = useState(settings.phoneCode);
  const [savedNote, setSavedNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const dirty = eventName !== settings.eventName || headerLine !== settings.headerLine || footerLine !== settings.footerLine || normalizePhoneCode(phoneCode) !== settings.phoneCode;
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  const totalPaise = bills.reduce((sum, bill) => sum + bill.totalPaise, 0);

  useEffect(() => {
    if (!savedNote) return;
    const timer = setTimeout(() => setSavedNote(""), 2500);
    return () => clearTimeout(timer);
  }, [savedNote]);

  const saveDetails = async () => {
    const details = { eventName: eventName.trim(), headerLine: headerLine.trim(), footerLine: footerLine.trim(), phoneCode: normalizePhoneCode(phoneCode) || "A" };
    setSaving(true);
    setError("");
    try {
      await onSave(details);
      setEventName(details.eventName);
      setHeaderLine(details.headerLine);
      setFooterLine(details.footerLine);
      setPhoneCode(details.phoneCode);
      setSavedNote("Details saved.");
    } catch {
      setError("Couldn’t save bill details. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView style={ev.screen} contentContainerStyle={ev.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
      {notice}
      <EventPrinterPanel settings={settings} testing={testing} onSave={onSave} onTestPrint={onTestPrint} onSizeTest={onSizeTest} />
      <Section title="Bill details" icon={FileText}>
        <Field editable={!saving} label="Event name (top of the bill)" value={eventName} onChangeText={setEventName} placeholder="e.g. Diwali Mela 2026" maxLength={40} autoCapitalize="words" />
        <Field editable={!saving} label="Second line (optional)" value={headerLine} onChangeText={setHeaderLine} placeholder="Venue or phone number" maxLength={64} />
        <Field editable={!saving} label="Last line (optional)" value={footerLine} onChangeText={setFooterLine} placeholder="Thank you!" maxLength={64} />
        <Field editable={!saving} label="Phone code" value={phoneCode} onChangeText={(value) => setPhoneCode(normalizePhoneCode(value))} autoCapitalize="characters" maxLength={2} placeholder="A" />
        <Text style={ev.small}>Use a different code on each phone. Next bill {formatBillCode(normalizePhoneCode(phoneCode) || "A", nextNumber)}</Text>
        <View style={ev.row}>
          {savedNote && !dirty ? <Text style={[ev.small, ev.flex, { color: palette.successInk }]}>{savedNote}</Text> : <View style={ev.flex} />}
          <Button label="Save details" busy={saving} onPress={() => void saveDetails()} disabled={!dirty} style={{ paddingHorizontal: 20 }} />
        </View>
        {error ? <Text style={[ev.small, { color: palette.redInk }]} accessibilityLiveRegion="polite">{error}</Text> : null}
        <Text style={ev.sectionLabel}>Bill preview · {settings.paperWidth} mm</Text>
        <ScrollView horizontal contentContainerStyle={ev.receiptWrap}>
          <View style={ev.receipt}>
            <Text style={ev.receiptText}>{receiptPreviewText({ ...buildTestReceipt({ ...settings, eventName: eventName.trim() || "Your event name" }), code: formatBillCode(normalizePhoneCode(phoneCode) || "A", nextNumber), customerName: "Customer" }, { headerLine, footerLine, paperWidth: settings.paperWidth })}</Text>
          </View>
        </ScrollView>
      </Section>

      <Section title="Saved bills" icon={History}>
        <Text style={ev.muted}>{bills.length} bill{bills.length === 1 ? "" : "s"} · ₹{formatEventAmount(totalPaise)} stored on this phone.</Text>
        <Button label="Share all bills (CSV)" tone="secondary" onPress={onExport} busy={exporting} disabled={bills.length === 0} />
        <Text style={ev.small}>Share each phone’s CSV before clearing its bills.</Text>
        <Button
          label="Delete all bills"
          tone="danger"
          disabled={bills.length === 0 || exporting || printing}
          onPress={() => Alert.alert(
            `Delete ${bills.length === 1 ? "the saved bill" : `all ${bills.length} bills`}?`,
            "Every saved bill on this phone will be erased. Bill numbers keep counting up so they never repeat. Share the CSV first if you need the records.",
            [{ text: "Cancel", style: "cancel" }, { text: "Continue", style: "destructive", onPress: () => setConfirmOpen(true) }],
          )}
        />
      </Section>

      <Section title="Back to restaurant hub">
        <Text style={ev.muted}>Event bills and menu stay on this phone when you return to the hub.</Text>
        <Button label="Exit event mode" tone="secondary" onPress={onExit} icon={<LogOut size={16} color={palette.ink} />} />
      </Section>

      <DeleteAllModal
        visible={confirmOpen}
        count={bills.length}
        totalPaise={totalPaise}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={async () => { await onDeleteAll(); setConfirmOpen(false); }}
      />
    </ScrollView>
  );
}

function DeleteAllModal({ visible, count, totalPaise, onCancel, onConfirm }: {
  visible: boolean;
  count: number;
  totalPaise: number;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}) {
  const ev = useEventStyles();
  const palette = usePalette();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { if (!visible) { setTyped(""); setError(""); setBusy(false); } }, [visible]);
  const armed = count > 0 && typed.trim().toUpperCase() === "DELETE";
  const remove = async () => {
    if (!armed || busy) return;
    setBusy(true);
    setError("");
    try {
      await onConfirm();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn’t delete bills. Try again.");
      setBusy(false);
    }
  };
  return (
    <FormModal visible={visible} transparent onRequestClose={() => { if (!busy) onCancel(); }}>
      <View style={ev.modalBackdrop}>
        <ScrollView style={ev.modalCard} contentContainerStyle={ev.modalContent} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          <View style={{ gap: 6 }}>
            <Text accessibilityRole="header" style={ev.modalTitle}>Erase {count} bill{count === 1 ? "" : "s"}?</Text>
            <Text style={ev.muted}>This permanently removes ₹{formatEventAmount(totalPaise)} in saved bills from this phone. The menu and bill numbering stay.</Text>
          </View>
          <Field
            label="Type DELETE to confirm"
            value={typed}
            editable={!busy}
            onChangeText={setTyped}
            autoCapitalize="characters"
            autoCorrect={false}
            autoFocus
            placeholder="DELETE"
            error={error}
            style={armed ? { borderColor: palette.red } : undefined}
          />
          <View style={ev.row}>
            <Button label="Cancel" tone="secondary" onPress={onCancel} disabled={busy} style={ev.half} />
            <Button label="Erase all" tone="danger" disabled={!armed} busy={busy} style={ev.half} onPress={() => void remove()} />
          </View>
        </ScrollView>
      </View>
    </FormModal>
  );
}
