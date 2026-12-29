import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Animated, ScrollView, Text, TextInput, View } from "react-native";
import { Pressable } from "./pressable";

import { formatRupees, isValidAmountInput, normaliseHubUrl } from "../lib/mobile-format";
import type { ConnectionState, ViewMode } from "../lib/mobile-types";
import { useAppStyles, useInputColors, usePalette } from "../styles/app-styles";
import { useReducedMotion } from "../hooks/use-reduced-motion";
import {
  ArrowRight, ChevronDown, ChevronUp, History, Monitor, PartyPopper, QrCode, ReceiptText, ScanLine,
  Settings2, ShoppingBag, Smartphone, Table2, Utensils, Wifi, WifiOff, X
} from "lucide-react-native";
import type { RestaurantBranding } from "@gaurav-pos/shared";
import { BrandMark, brandDisplayName } from "./brand-mark";
import { BottomTabs, Button, Field, Section } from "./ui-primitives";

function AppHeader({
  connection,
  title,
  onSetupPress,
  onPaymentQrPress,
  onBackPress,
  setupVisible = false,
  branding,
}: {
  branding: RestaurantBranding | null;
  connection: ConnectionState;
  title: string;
  onSetupPress: () => void;
  onPaymentQrPress?: () => void;
  onBackPress?: () => void;
  setupVisible?: boolean;
}) {
  const styles = useAppStyles();
  const palette = usePalette();
  return (
    <View style={styles.header}>
      <BrandMark branding={branding} size={36} />
      <View style={styles.headerText}>
        <Text accessibilityRole="header" style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>{title}</Text>
        <View style={styles.headerBrandRow}>
          <ConnectionStatus connection={connection} />
          <Text style={styles.headerBrandName} numberOfLines={1}>{brandDisplayName(branding)}</Text>
        </View>
      </View>
      <View style={styles.headerActions}>
        {onPaymentQrPress ? (
          <Pressable accessibilityLabel="Show payment QR" style={[styles.headerButton, styles.paymentHeaderButton]} onPress={onPaymentQrPress}>
            <QrCode size={23} color={palette.tealInk} strokeWidth={2} />
          </Pressable>
        ) : null}
        {setupVisible ? onBackPress ? (
          <Pressable accessibilityLabel="Return to service" style={styles.headerButton} onPress={onBackPress}>
            <X size={22} color={palette.chromeText} />
          </Pressable>
        ) : null : (
          <Pressable accessibilityLabel="Connection settings" style={styles.headerButton} onPress={onSetupPress}>
            <Settings2 size={21} color={palette.chromeText} strokeWidth={1.9} />
          </Pressable>
        )}
      </View>
    </View>
  );
}

function ConnectionStatus({ connection }: { connection: ConnectionState }) {
  const styles = useAppStyles();
  const palette = usePalette();
  const color = connection === "online" ? palette.headerOnline : connection === "offline" ? palette.headerWarning : palette.chromeMuted;
  const Icon = connection === "offline" ? WifiOff : Wifi;
  return (
    <View style={styles.statusPill}>
      {connection === "checking" ? <ActivityIndicator size="small" color={color} /> : <Icon size={14} color={color} />}
      <Text style={[styles.statusText, { color }]}>{connection === "online" ? "Online" : connection === "offline" ? "Offline" : "Checking"}</Text>
    </View>
  );
}

function OnboardingScreen({
  connection, hubUrl, savedHubUrl, deviceToken, pairingCode, pairingPayload, hasSavedToken, deviceName,
  deviceRole, loading, message, eventEntry, extraSections, pairingAction, onHubUrlChange, onDeviceTokenChange,
  onPairingCodeChange, onPairingPayloadChange, onRetry, onSaveConnection, onScan, onPair
}: {
  connection: ConnectionState;
  hubUrl: string;
  savedHubUrl: string;
  deviceToken: string;
  pairingCode: string;
  pairingPayload: string;
  hasSavedToken: boolean;
  deviceName: string;
  deviceRole: string;
  loading: boolean;
  message: string;
  eventEntry?: ReactNode;
  pairingAction?: "save" | "pair" | null;
  extraSections?: ReactNode;
  onHubUrlChange: (value: string) => void;
  onDeviceTokenChange: (value: string) => void;
  onPairingCodeChange: (value: string) => void;
  onPairingPayloadChange: (value: string) => void;
  onRetry: () => void;
  onSaveConnection: () => void;
  onScan: () => void;
  onPair: () => void;
}) {
  const styles = useAppStyles();
  const palette = usePalette();
  const [manualOpen, setManualOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const busy = Boolean(pairingAction);
  const saving = pairingAction === "save";
  const pairing = pairingAction === "pair";
  const isReady = connection === "online" && hasSavedToken;
  const addressChanged = normaliseHubUrl(hubUrl) !== normaliseHubUrl(savedHubUrl);
  const showConnection = !isReady || editing;
  const scan = (
    <Section title={hasSavedToken ? "Pair again" : "Pair phone"} icon={QrCode}>
      <Text style={styles.pairingHelp}>
        Join the hub’s Wi-Fi. On the PC, open Settings › Staff devices and create a pairing QR.
      </Text>
      <Button label="Scan pairing QR" onPress={onScan} disabled={busy} icon={<ScanLine size={21} color={palette.inverseText} />} style={styles.pairingAction} />
    </Section>
  );
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.onboardingContent} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
      {isReady ? (
        <View style={styles.connectionSummary}>
          <View style={styles.cardHeader}>
            <View style={styles.connectionIcon}><Smartphone color={palette.tealInk} size={22} /></View>
            <View style={styles.flexText}>
              <Text style={styles.sectionTitle}>{deviceName || "This phone"}</Text>
              <Text style={styles.muted}>{roleLabel(deviceRole)}</Text>
            </View>
            <Button label={editing ? "Done" : "Edit"} disabled={busy} tone="secondary" onPress={() => setEditing(!editing)} accessibilityLabel={editing ? "Close hub and pairing" : "Change hub or re-pair"} />
          </View>
          <View style={styles.connectionAddress}>
            <Monitor size={17} color={palette.muted} />
            <Text style={styles.addressText} selectable>{savedHubUrl}</Text>
          </View>
        </View>
      ) : null}

      {!hasSavedToken ? scan : null}
      {!hasSavedToken || isReady ? eventEntry : null}
      {showConnection ? (
        <Section title={hasSavedToken ? "Hub connection" : "Pair with a code"} icon={Monitor}>
          {connection === "offline" && message ? (
            <View style={styles.connectionWarning} accessibilityLiveRegion="polite">
              <Text style={styles.connectionWarningText}>{message}</Text>
            </View>
          ) : null}
          <Text style={styles.pairingHelp}>
            {hasSavedToken
              ? "If the PC address changed, enter its new address here to keep this phone paired."
              : "Enter the hub address and six-digit code shown on the PC."}
          </Text>
          <Field
            label="Hub address"
            value={hubUrl}
            editable={!busy}
            onChangeText={(value) => { onHubUrlChange(value); onPairingPayloadChange(""); }}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            returnKeyType="done"
            placeholder="http://192.168.1.202:3737"
          />
          {hasSavedToken ? (
            <Button
              label={loading || saving ? "Connecting…" : addressChanged ? "Connect" : "Retry connection"}
              onPress={addressChanged ? onSaveConnection : onRetry}
              busy={loading || saving}
              disabled={busy || !hubUrl.trim()}
            />
          ) : null}
          <View style={styles.pairCodeRow}>
            <View style={styles.flexText}>
              <Field
                label="Pairing code"
                value={pairingCode}
                editable={!busy}
                onChangeText={(code) => { onPairingPayloadChange(""); onPairingCodeChange(code); }}
                keyboardType="number-pad"
                maxLength={6}
                returnKeyType="done"
                placeholder="000000"
                style={styles.pairCodeInput}
              />
            </View>
            <Button
              label={pairing ? "Pairing…" : "Pair"}
              busy={pairing && !manualOpen}
              tone={hasSavedToken ? "secondary" : "primary"}
              onPress={onPair}
              disabled={busy || pairingCode.length !== 6 || !hubUrl.trim()}
              style={styles.pairCodeButton}
            />
          </View>
          {!hasSavedToken ? (
            <Button label={addressChanged ? "Connect" : "Retry connection"} tone="quiet" onPress={addressChanged ? onSaveConnection : onRetry} busy={loading || saving} disabled={busy || !hubUrl.trim()} />
          ) : null}
        </Section>
      ) : null}

      {hasSavedToken && showConnection ? scan : null}
      {hasSavedToken && !isReady ? eventEntry : null}
      {showConnection ? (
        <View style={styles.onboardingCardClip}>
          <CollapsibleSection title="Manual connection" expanded={manualOpen} onToggle={() => setManualOpen(!manualOpen)}>
            <Field
              label="Pairing QR text" editable={!busy} value={pairingPayload}
              onChangeText={(value) => { onPairingPayloadChange(value); onPairingCodeChange(""); }}
              autoCapitalize="none" autoCorrect={false} multiline textAlignVertical="top"
              style={styles.multilineInput} placeholder="Paste from the hub"
            />
            <Field label="Device password" editable={!busy} value={deviceToken} onChangeText={onDeviceTokenChange} autoCapitalize="none" autoCorrect={false} secureTextEntry />
            <Button
              label={pairingPayload.trim() ? "Pair" : "Save connection"}
              tone="secondary"
              onPress={pairingPayload.trim() ? onPair : onSaveConnection}
              busy={pairingPayload.trim() ? pairing : saving}
              disabled={busy || loading || (!pairingPayload.trim() && !hubUrl.trim())}
            />
          </CollapsibleSection>
        </View>
      ) : null}
      {extraSections}
    </ScrollView>
  );
}

function roleLabel(role: string): string {
  if (role === "admin") return "Admin";
  if (role === "captain") return "Captain";
  if (role === "kitchen") return "Kitchen";
  if (role === "waiter") return "Waiter";
  return role ? role.charAt(0).toUpperCase() + role.slice(1) : "Paired";
}

function ConnectionBanner({ message, savingDraft, onDismiss }: { message: string; savingDraft: boolean; onDismiss?: () => void }) {
  const styles = useAppStyles();
  const palette = usePalette();
  if (!message && !savingDraft) return null;
  return (
    <View style={styles.banner}>
      <View style={styles.flexText} accessibilityLiveRegion="polite">
        {message ? <Text style={styles.bannerText}>{message}</Text> : null}
        {savingDraft ? <Text style={styles.bannerMeta}>Saving draft...</Text> : null}
      </View>
      {message && onDismiss ? <Pressable accessibilityLabel="Dismiss message" style={styles.searchClear} onPress={onDismiss}><X size={16} color={palette.chromeMuted} /></Pressable> : null}
    </View>
  );
}

/** Shown while the Hub runs an event, so staff know why the menu is different. */
function EventMenuStrip({ name }: { name: string }) {
  const styles = useAppStyles();
  const palette = usePalette();
  return (
    <View style={styles.eventMenuStrip} accessible accessibilityLiveRegion="polite" accessibilityLabel={`Event menu: ${name}`}>
      <PartyPopper size={15} color={palette.amberBold} />
      <Text style={styles.eventMenuText} numberOfLines={1}>Event menu: {name}</Text>
    </View>
  );
}

function ModeTabs({
  mode,
  onModeChange,
  newItemCount,
  deliveryAttention = 0,
  showHistory = false
}: {
  mode: ViewMode;
  onModeChange: (mode: ViewMode) => void;
  newItemCount: number;
  deliveryAttention?: number;
  showHistory?: boolean;
}) {
  return (
    <BottomTabs<ViewMode>
      active={mode}
      onChange={onModeChange}
      tabs={[
        { id: "tables", label: "Tables", icon: Table2 },
        { id: "menu", label: "Menu", icon: Utensils },
        { id: "ticket", label: "Check", icon: ReceiptText, count: newItemCount },
        ...(showHistory ? [
          { id: "delivery" as const, label: "Delivery", icon: ShoppingBag, count: deliveryAttention,
            countLabel: deliveryAttention === 1 ? "1 order needs attention" : `${deliveryAttention} orders need attention` },
          { id: "history" as const, label: "History", icon: History },
        ] : []),
      ]}
    />
  );
}

function CollapsibleSection({
  title,
  subtitle,
  expanded,
  onToggle,
  children
}: {
  title: string;
  subtitle?: string;
  expanded: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const styles = useAppStyles();
  const palette = usePalette();
  return (
    <View style={styles.collapsibleWrap}>
      <Pressable accessibilityState={{ expanded }} style={[styles.collapsibleHeader, expanded && styles.collapsibleHeaderExpanded]} onPress={onToggle}>
        <View style={styles.flexText}>
          <Text style={styles.collapsibleTitle}>{title}</Text>
        </View>
        {subtitle ? <Text style={styles.muted}>{subtitle}</Text> : null}
        <View importantForAccessibility="no">{expanded ? <ChevronUp size={19} color={palette.tealInk} /> : <ChevronDown size={19} color={palette.muted} />}</View>
      </Pressable>
      {expanded ? <View style={styles.collapsibleBody}>{children}</View> : null}
    </View>
  );
}

function SummaryBox({ label, value }: { label: string; value: string }) {
  const styles = useAppStyles();
  return (
    <View style={styles.summaryBox}>
      <Text style={styles.inputLabel}>{label}</Text>
      <Text style={styles.summaryValue}>{value}</Text>
    </View>
  );
}

function LabeledMoneyInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const styles = useAppStyles();
  const inputColors = useInputColors();
  return (
    <View style={styles.moneyInputWrap}>
      <Text style={styles.inputLabel}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        {...inputColors}
        style={[styles.input, !isValidAmountInput(value) && styles.invalidAmount]}
        value={value}
        onChangeText={onChange}
        keyboardType="decimal-pad"
        returnKeyType="done"
      />
    </View>
  );
}

function DraftBar({ count, total, onReview }: { count: number; total: number; onReview: () => void }) {
  const styles = useAppStyles();
  const palette = usePalette();
  const reducedMotion = useReducedMotion();
  const slideAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reducedMotion) { slideAnim.setValue(0); return; }
    slideAnim.setValue(12);
    const animation = Animated.timing(slideAnim, { toValue: 0, duration: 160, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [reducedMotion, slideAnim]);
  return (
    <Animated.View style={[styles.draftBar, { transform: [{ translateY: slideAnim }] }]}>
      <View style={styles.draftBarMain}>
        <View style={styles.draftBarText}>
          <Text style={styles.draftBarTitle}>{count} new · ₹{formatRupees(total)}</Text>
        </View>
      </View>
      <Pressable style={styles.draftBarButton} onPress={onReview}>
        <Text style={styles.draftBarButtonText}>Review</Text>
        <ArrowRight size={17} color={palette.inverseText} />
      </Pressable>
    </Animated.View>
  );
}

function UncontrolledInput({
  inputKey,
  label,
  defaultValue,
  onChangeText,
  secureTextEntry,
  autoCapitalize,
  autoCorrect,
  keyboardType,
  returnKeyType,
  placeholder,
  multiline
}: {
  inputKey: string;
  label: string;
  defaultValue: string;
  onChangeText: (value: string) => void;
  secureTextEntry?: boolean;
  autoCapitalize?: "none" | "sentences" | "words" | "characters";
  autoCorrect?: boolean;
  keyboardType?: "default" | "number-pad" | "decimal-pad" | "url";
  returnKeyType?: "done" | "next" | "search";
  placeholder?: string;
  multiline?: boolean;
}) {
  const styles = useAppStyles();
  return <Field key={inputKey} label={label} defaultValue={defaultValue} onChangeText={onChangeText} secureTextEntry={secureTextEntry} autoCapitalize={autoCapitalize} autoCorrect={autoCorrect} keyboardType={keyboardType} returnKeyType={returnKeyType} placeholder={placeholder} multiline={multiline} textAlignVertical={multiline ? "top" : "center"} style={multiline ? styles.multilineInput : undefined} />;
}

function EmptyState({ title, text, compact = false }: { title: string; text: string; compact?: boolean }) {
  const styles = useAppStyles();
  return (
    <View style={[styles.empty, compact && styles.emptyCompact]}>
      <Text accessibilityRole="header" style={[styles.emptyTitle, !compact && styles.emptyCentered]}>{title}</Text>
      <Text style={[styles.muted, !compact && styles.emptyCentered]}>{text}</Text>
    </View>
  );
}

export {
  AppHeader,
  CollapsibleSection,
  ConnectionBanner,
  EventMenuStrip,
  DraftBar,
  EmptyState,
  LabeledMoneyInput,
  ModeTabs,
  OnboardingScreen,
  SummaryBox,
  UncontrolledInput
};
