import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, StatusBar, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { History, LogOut, Printer, ReceiptText, Settings2, Utensils, X } from "lucide-react-native";
import { Pressable } from "../components/pressable";
import { BottomTabs, Button } from "../components/ui-primitives";
import { usePalette } from "../styles/theme";
import { eventBillsToCsv } from "./event-export";
import { eventDayKey } from "./event-format";
import { EventBillBar, EventBillScreen } from "./event-bill-screen";
import { EventHistoryScreen } from "./event-history-screen";
import { EventMenuScreen } from "./event-menu-screen";
import { EventSetupScreen } from "./event-setup-screen";
import { useEventStyles } from "./event-styles";
import type { EventBill, EventCartLine } from "./event-types";
import { NoPrinterError, useEventMode } from "./use-event-mode";

type EventTab = "bill" | "menu" | "history" | "setup";
type NoticeAction = { label: "Setup" } | { label: "Print" | "Retry print"; bill: EventBill };
type Notice = { tone: "success" | "error" | "info"; text: string; action?: NoticeAction };

const TAB_TITLES: Record<EventTab, string> = { bill: "New bill", menu: "Menu", history: "History", setup: "Setup" };

export function EventModeApp({ onExit }: { onExit: () => void }) {
  const ev = useEventStyles();
  const palette = usePalette();
  const state = useEventMode();
  const [tab, setTab] = useState<EventTab>("bill");
  const [cart, setCart] = useState<EventCartLine[]>([]);
  const [customerName, setCustomerName] = useState("");
  const [saving, setSaving] = useState(false);
  const [printingBillIds, setPrintingBillIds] = useState<ReadonlySet<string>>(() => new Set());
  const pendingPrintsRef = useRef(new Set<string>());
  const [testing, setTesting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [setupNudged, setSetupNudged] = useState(false);
  const [unsaved, setUnsaved] = useState(false);

  useEffect(() => {
    if (!notice || notice.tone !== "success") return;
    const timer = setTimeout(() => setNotice((current) => (current === notice ? null : current)), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  // First run: land on Setup so the event name and printer get filled in before the first bill.
  useEffect(() => {
    if (!state.ready || state.loadError || setupNudged) return;
    setSetupNudged(true);
    if (!state.settings.eventName && state.menu.length === 0 && state.bills.length === 0) setTab("setup");
  }, [setupNudged, state.bills.length, state.menu.length, state.ready, state.loadError, state.settings.eventName]);

  const changeTab = (next: EventTab) => {
    if (tab === next || saving) return;
    const navigate = () => {
      setUnsaved(false);
      setTab(next);
      setNotice(null);
    };
    if (!unsaved) return navigate();
    Alert.alert("Discard changes?", tab === "setup" ? "Your bill details haven’t been saved." : "This menu item hasn’t been saved.", [
      { text: "Keep editing", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: navigate },
    ]);
  };

  const print = async (bill: EventBill, context: "new" | "reprint") => {
    // One job per bill at a time: a second tap must not queue a duplicate receipt.
    if (pendingPrintsRef.current.has(bill.id)) return;
    pendingPrintsRef.current.add(bill.id);
    setPrintingBillIds(new Set(pendingPrintsRef.current));
    try {
      const { counterSaved } = await state.printBill(bill);
      if (!counterSaved) {
        setNotice({ tone: "error", text: `Bill ${bill.code} was sent to the printer. The print count couldn’t be saved. Check the receipt before reprinting.` });
      } else {
        setNotice({ tone: "success", text: context === "new" ? `Bill ${bill.code} saved and printed.` : `Bill ${bill.code} printed.` });
      }
    } catch (failure) {
      const reason = failure instanceof Error ? failure.message : "Printing failed.";
      setNotice({
        tone: "error",
        text: `Bill ${bill.code}${context === "new" ? " saved," : ""} not printed. ${reason}`,
        action: failure instanceof NoPrinterError ? { label: "Setup" } : { label: "Retry print", bill },
      });
    } finally {
      pendingPrintsRef.current.delete(bill.id);
      setPrintingBillIds(new Set(pendingPrintsRef.current));
    }
  };

  const save = async (andPrint: boolean) => {
    if (saving) return;
    if (andPrint && !state.settings.printerAddress) {
      Alert.alert("No printer chosen", "Choose the Bluetooth printer in Setup, or save this bill without printing.", [
        { text: "Cancel", style: "cancel" },
        { text: "Save only", onPress: () => void save(false) },
        { text: "Choose printer", onPress: () => changeTab("setup") },
      ]);
      return;
    }
    setSaving(true);
    let bill: EventBill | null = null;
    try {
      bill = await state.saveBill({ customerName, items: cart });
      if (!bill) return;
      setCart([]);
      setCustomerName("");
    } catch (failure) {
      setNotice({ tone: "error", text: failure instanceof Error ? `Bill not saved: ${failure.message}` : "Bill not saved. Try again." });
      return;
    } finally {
      setSaving(false);
    }
    // The bill is safely stored; printing runs in the background so the next sale can start.
    const saved = bill;
    if (andPrint) {
      setNotice({ tone: "info", text: `Bill ${saved.code} saved. Printing…` });
      void print(saved, "new");
    } else {
      setNotice({ tone: "success", text: `Bill ${saved.code} saved.`, action: { label: "Print", bill: saved } });
    }
  };

  const testPrint = async (kind: "bill" | "size") => {
    setTesting(true);
    try {
      if (kind === "size") await state.printPaperSizeTest();
      else await state.printTest();
      setNotice({ tone: "success", text: kind === "size" ? "Size test printed. Pick the widest line with both | edges on the paper." : "Test bill sent to the printer." });
    } catch (failure) {
      setNotice({ tone: "error", text: failure instanceof Error ? failure.message : "Test print failed." });
    } finally {
      setTesting(false);
    }
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing is not available on this phone.");
      const code = state.settings.phoneCode || "A";
      const file = new File(Paths.cache, `event-bills-${code}-${eventDayKey(Date.now())}-${Date.now()}.csv`);
      file.write(eventBillsToCsv(state.bills));
      await Sharing.shareAsync(file.uri, { mimeType: "text/csv", UTI: "public.comma-separated-values-text", dialogTitle: "Share event bills" });
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : "Could not share bills.";
      if (!/cancel/i.test(message)) setNotice({ tone: "error", text: message });
    } finally {
      setExporting(false);
    }
  };

  const deleteBill = async (bill: EventBill) => {
    try {
      await state.removeBill(bill.id);
      setNotice({ tone: "info", text: `Bill ${bill.code} deleted.` });
      return true;
    } catch (failure) {
      setNotice({ tone: "error", text: failure instanceof Error ? failure.message : "Could not delete the bill." });
      return false;
    }
  };

  const exit = () => {
    if (saving) return;
    const leave = () => onExit();
    if (cart.length > 0 || customerName.trim() || unsaved) {
      const changes = [
        cart.length > 0 || customerName.trim() ? "The current bill hasn’t been saved." : "",
        unsaved ? (tab === "setup" ? "Your bill details haven’t been saved." : "This menu item hasn’t been saved.") : "",
      ].filter(Boolean).join(" ");
      Alert.alert("Leave event mode?", changes, [
        { text: "Stay", style: "cancel" },
        { text: "Discard and leave", style: "destructive", onPress: leave },
      ]);
      return;
    }
    leave();
  };

  const noticeView = notice ? (
    <NoticeBanner
      notice={notice}
      onDismiss={() => setNotice(null)}
      onAction={(action) => {
        setNotice(null);
        if (action.label === "Setup") changeTab("setup");
        else void print(action.bill, "reprint");
      }}
    />
  ) : null;
  const cartCount = cart.reduce((sum, line) => sum + line.quantity, 0);

  let body: ReactNode;
  if (!state.ready) {
    body = (
      <View style={[ev.screen, ev.loading]} accessibilityLiveRegion="polite" accessibilityState={{ busy: true }}>
        <ActivityIndicator color={palette.tealInk} size="large" />
        <Text style={ev.muted}>Opening event mode…</Text>
      </View>
    );
  } else if (state.loadError) {
    body = (
      <View style={[ev.screen, ev.content]}>
        <View style={ev.card} accessibilityLiveRegion="polite">
          <Text accessibilityRole="header" style={ev.cardTitle}>Could not open saved event data</Text>
          <Text style={ev.error} selectable>{state.loadError}</Text>
          <Text style={ev.muted}>Nothing was changed. Check your phone’s storage and try again.</Text>
          <Button label="Try again" onPress={() => void state.reload()} />
        </View>
      </View>
    );
  } else if (tab === "bill") {
    body = (
      <>
        <EventBillScreen
          menu={state.menu}
          cart={cart}
          customerName={customerName}
          onCustomerNameChange={setCustomerName}
          locked={saving}
          onCartChange={(next) => { if (!saving) setCart(next); }}
          onOpenMenu={() => changeTab("menu")}
          notice={null}
        />
        <EventBillBar
          cart={cart}
          busy={saving}
          onClear={() => Alert.alert("Clear this bill?", "Removes all items from the bill you are building.", [
            { text: "Keep", style: "cancel" },
            { text: "Clear", style: "destructive", onPress: () => { setCart([]); setCustomerName(""); } },
          ])}
          onSave={() => void save(false)}
          onSaveAndPrint={() => void save(true)}
        />
      </>
    );
  } else if (tab === "menu") {
    body = <EventMenuScreen onDirtyChange={setUnsaved} menu={state.menu} onAdd={state.addMenuItem} onUpdate={state.updateMenuItem} onDelete={state.deleteMenuItem} />;
  } else if (tab === "history") {
    body = (
      <EventHistoryScreen
        bills={state.bills}
        busyBillIds={printingBillIds}
        exporting={exporting}
        notice={null}
        onReprint={(bill) => void print(bill, "reprint")}
        onDelete={deleteBill}
        onExport={() => void exportCsv()}
      />
    );
  } else {
    body = (
      <EventSetupScreen
        settings={state.settings}
        bills={state.bills}
        nextNumber={state.nextNumber}
        notice={null}
        exporting={exporting}
        testing={testing}
        onDirtyChange={setUnsaved}
        printing={printingBillIds.size > 0}
        onSave={state.updateSettings}
        onTestPrint={() => void testPrint("bill")}
        onSizeTest={() => void testPrint("size")}
        onExport={() => void exportCsv()}
        onDeleteAll={async () => { await state.removeAllBills(); setNotice({ tone: "info", text: "All bills deleted. New bills continue the numbering." }); }}
        onExit={exit}
      />
    );
  }

  const printerChosen = Boolean(state.settings.printerAddress);
  const printerLabel = state.settings.printerName || state.settings.printerAddress || "Choose printer";

  return (
    <SafeAreaProvider>
      <SafeAreaView style={ev.safe} edges={["top", "left", "right"]}>
        <StatusBar barStyle="light-content" backgroundColor={palette.chrome} />
        <KeyboardAvoidingView style={ev.flex} behavior={Platform.OS === "ios" ? "padding" : "height"}>
          <View style={ev.header}>
            <View style={ev.headerText}>
              <Text style={ev.headerTitle} accessibilityRole="header" numberOfLines={1}>{TAB_TITLES[tab]}</Text>
              <Text style={ev.headerMeta} numberOfLines={1}>Event mode{state.settings.eventName ? ` · ${state.settings.eventName}` : ""}</Text>
            </View>
            <Pressable
              accessibilityLabel={printerChosen ? `Printer ${printerLabel}, open setup` : "Choose printer"}
              onPress={() => changeTab("setup")}
              style={[ev.printerChip, !printerChosen && ev.noPrinter]}
            >
              <Printer size={18} color={printerChosen ? palette.tealInk : palette.amberBold} />
              <Text style={[ev.printerChipText, !printerChosen && ev.noPrinterText]} numberOfLines={1}>{printerLabel}</Text>
            </Pressable>
            <Pressable accessibilityLabel="Exit event mode" onPress={exit} style={ev.headerButton}>
              <LogOut size={18} color={palette.chromeText} />
              <Text style={ev.headerButtonText}>Hub</Text>
            </Pressable>
          </View>
          {/* Fixed under the header so feedback is visible however far a list is scrolled. */}
          {noticeView ? <View style={{ paddingHorizontal: 12, paddingTop: 8, backgroundColor: palette.wash }}>{noticeView}</View> : null}
          {body}
          {state.ready && !state.loadError ? <BottomTabs<EventTab>
            active={tab}
            onChange={changeTab}
            tabs={[
              { id: "bill", label: "Bill", icon: ReceiptText, count: cartCount },
              { id: "menu", label: TAB_TITLES.menu, icon: Utensils },
              { id: "history", label: TAB_TITLES.history, icon: History },
              { id: "setup", label: TAB_TITLES.setup, icon: Settings2 },
            ]}
          /> : null}
        </KeyboardAvoidingView>
        <SafeAreaView style={ev.bottomInset} edges={["bottom"]} />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function NoticeBanner({ notice, onDismiss, onAction }: { notice: Notice; onDismiss: () => void; onAction: (action: NoticeAction) => void }) {
  const ev = useEventStyles();
  const palette = usePalette();
  const action = notice.action;
  return (
    <View style={[ev.notice, notice.tone === "success" ? ev.noticeSuccess : notice.tone === "error" ? ev.noticeError : ev.noticeInfo]} accessibilityLiveRegion="polite">
      <Text style={ev.noticeText}>{notice.text}</Text>
      {action ? (
        <Pressable onPress={() => onAction(action)} style={ev.noticeAction}>
          <Text style={ev.noticeActionText}>{action.label}</Text>
        </Pressable>
      ) : null}
      <Pressable accessibilityLabel="Dismiss" onPress={onDismiss} style={ev.iconButton}>
        <X size={16} color={palette.muted} />
      </Pressable>
    </View>
  );
}
