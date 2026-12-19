import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { Button, Field } from "./ui-primitives";
import { Pressable } from "./pressable";
import { SafeAreaView } from "react-native-safe-area-context";

import { usePaymentQr } from "../hooks/use-payment-qr";
import type { HubClient } from "../lib/hub-client";
import { usePalette } from "../styles/theme";
import { usePaymentQrStyles } from "../styles/payment-qr-styles";
import { Download, ImagePlus, QrCode, Settings2, Share2, X } from "lucide-react-native";
import { useReducedMotion } from "../hooks/use-reduced-motion";

export function PaymentQrModal({
  client,
  online,
  canManage,
  deviceName,
  onClose,
}: {
  client: HubClient;
  online: boolean;
  canManage: boolean;
  deviceName: string;
  onClose: () => void;
}) {
  const s = usePaymentQrStyles();
  const palette = usePalette();
  const { width, fontScale } = useWindowDimensions();
  const stackActions = width / fontScale < 320;
  const reducedMotion = useReducedMotion();
  const imageSize = Math.max(150, Math.min(320, width - 64));
  const { qr, loading, busy, error, notice, change, setChange, retry, pickImage, saveChange, exportImage } = usePaymentQr({
    client,
    online,
    deviceName,
  });
  const scrollRef = useRef<ScrollView>(null);
  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [Boolean(change)]);
  const [pin, setPin] = useState("");
  const [manageOpen, setManageOpen] = useState(false);
  const [unreadable, setUnreadable] = useState<string | null>(null);
  const previewFailed = change?.kind === "upload" && unreadable === change.imageDataUrl;
  const qrFailed = Boolean(qr && qr.imageDataUrl === unreadable);
  const canSubmit = !busy && online && canManage && !previewFailed && pin.trim().length >= 4;
  // The management actions open below a full-size QR: bring them into view so the tap visibly does something.
  useEffect(() => {
    if (!manageOpen) return;
    const timer = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: !reducedMotion }), 60);
    return () => clearTimeout(timer);
  }, [manageOpen, reducedMotion]);
  const close = () => {
    if (busy) return;
    setPin("");
    setChange(null);
    onClose();
  };
  const cancelChange = () => {
    setPin("");
    setChange(null);
  };
  const submit = () => {
    if (!canSubmit) return;
    const submittedPin = pin.trim();
    setPin("");
    void saveChange(submittedPin);
  };

  return (
    <Modal visible animationType={reducedMotion ? "none" : "slide"} onRequestClose={close}>
      <SafeAreaView style={s.shell}>
        <View style={s.header}>
          <QrCode size={23} color={palette.chromeText} />
          <Text accessibilityRole="header" style={s.headerTitle}>Payment QR</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close payment QR" disabled={busy} style={[s.close, busy && s.disabled]} onPress={close}>
            <X size={20} color={palette.chromeText} strokeWidth={1.7} />
          </Pressable>
        </View>
        <KeyboardAvoidingView style={s.body} behavior={Platform.OS === "ios" ? "padding" : "height"}>
          <ScrollView ref={scrollRef} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
            <View style={s.column}>
              {change ? (
                <View style={s.form}>
                  <Text accessibilityRole="header" style={s.formTitle}>
                    {change.kind === "remove" ? "Remove payment QR?" : qr ? "Replace payment QR" : "Add payment QR"}
                  </Text>
                  <Text style={s.formCopy}>
                    {change.kind === "remove" ? "Removes the QR from new bills and staff devices." : "Applies to bills and staff devices."}
                  </Text>
                  {previewFailed ? (
                    <Text accessibilityRole="alert" style={s.errorText}>This image won’t open. Cancel and choose a different PNG or JPEG.</Text>
                  ) : change.kind === "upload" ? (
                    <Image
                      source={{ uri: change.imageDataUrl }}
                      style={s.selectedImage}
                      resizeMode="contain"
                      onError={() => setUnreadable(change.imageDataUrl)}
                      accessibilityLabel="Selected payment QR image"
                    />
                  ) : null}
                  <Field
                    label="Master PIN"
                    value={pin}
                    onChangeText={setPin}
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="off"
                    textContentType="none"
                    maxLength={32}
                    editable={!busy && !previewFailed}
                    placeholder="Enter master PIN"
                    returnKeyType="done"
                    onSubmitEditing={submit}
                  />
                  {error ? (
                    <View style={s.alert}>
                      <Text accessibilityRole="alert" style={s.errorText}>
                        {error}
                      </Text>
                    </View>
                  ) : null}
                  <Button
                    label={change.kind === "remove" ? "Remove QR" : "Save QR"}
                    tone={change.kind === "remove" ? "danger" : "primary"}
                    busy={busy}
                    disabled={!canSubmit}
                    onPress={submit}
                  />
                  <Button label="Cancel" tone="secondary" disabled={busy} onPress={cancelChange} />
                </View>
              ) : (
                <>
                  {notice ? (
                    <View style={[s.alert, s.success]}>
                      <Text accessibilityLiveRegion="polite" style={s.successText}>
                        {notice}
                      </Text>
                    </View>
                  ) : null}
                  {error ? (
                    <View style={s.alert}>
                      <Text accessibilityRole="alert" style={s.errorText}>
                        {error}
                      </Text>
                      <Pressable accessibilityRole="button" style={s.textButton} onPress={() => void retry()}>
                        <Text style={s.dangerText}>Try again</Text>
                      </Pressable>
                    </View>
                  ) : null}
                  {loading ? (
                    <View style={s.empty}>
                      <ActivityIndicator size="large" color={palette.tealInk} />
                      <Text style={s.subtitle} accessibilityLiveRegion="polite">Loading payment QR…</Text>
                    </View>
                  ) : qrFailed ? (
                    <View style={s.alert}>
                      <Text accessibilityRole="alert" style={s.errorText}>The payment QR image couldn’t be opened.</Text>
                      <Button label="Reload QR" tone="secondary" onPress={() => { setUnreadable(null); void retry(); }} />
                    </View>
                  ) : qr ? (
                    <>
                      <View style={s.qrCard}>
                        <View style={s.recipient}>
                          <Text style={s.payee}>{qr.payeeName || "UPI payment"}</Text>
                          <Text style={s.upiId} selectable>
                            {qr.upiId}
                          </Text>
                        </View>
                        <Image
                          source={{ uri: qr.imageDataUrl }}
                          style={[s.image, { width: imageSize, height: imageSize }]}
                          resizeMode="contain"
                          accessibilityLabel={`Payment QR for ${qr.payeeName || qr.upiId}`}
                          onError={() => setUnreadable(qr.imageDataUrl)}
                        />
                        <Text style={s.scanLabel}>Scan with any UPI app</Text>
                      </View>
                      <Text style={s.note}>Confirm payment in your UPI app.</Text>
                      <View style={[s.toolbar, stackActions && s.toolbarStack]}>
                        {Platform.OS === "android" ? (
                          <Pressable
                            accessibilityRole="button"
                            disabled={busy || !online}
                            style={[s.action, !stackActions && s.toolbarAction, (busy || !online) && s.disabled]}
                            onPress={() => void exportImage(true)}
                          >
                            <Download size={17} color={palette.ink} strokeWidth={1.7} />
                            <Text style={s.actionText}>Download</Text>
                          </Pressable>
                        ) : null}
                        <Pressable
                          accessibilityRole="button"
                          disabled={busy || !online}
                          style={[s.action, !stackActions && s.toolbarAction, (busy || !online) && s.disabled]}
                          onPress={() => void exportImage()}
                        >
                          <Share2 size={17} color={palette.ink} strokeWidth={1.7} />
                          <Text style={s.actionText}>Share</Text>
                        </Pressable>
                      </View>
                    </>
                  ) : !error ? (
                    <View style={s.empty}>
                      <View style={s.emptyIcon}>
                        <QrCode size={30} color={palette.muted} strokeWidth={1.5} />
                      </View>
                      <Text style={s.emptyTitle}>No payment QR yet</Text>
                      <Text style={s.subtitle}>{canManage ? "Upload your UPI QR below." : "Ask your captain to add a QR."}</Text>
                    </View>
                  ) : null}
                  {busy ? <ActivityIndicator accessibilityLabel="Preparing payment QR" color={palette.tealInk} /> : null}
                  {canManage && !loading ? (
                    <View style={s.management}>
                      {qr ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityState={{ expanded: manageOpen }}
                          style={s.textButton}
                          onPress={() => setManageOpen((value) => !value)}
                        >
                          <Settings2 size={17} color={palette.tealInk} />
                          <Text style={s.textButtonText}>{manageOpen ? "Close settings" : "Manage QR"}</Text>
                        </Pressable>
                      ) : null}
                      {manageOpen || !qr ? (
                        <>
                          <Pressable
                            accessibilityRole="button"
                            style={[s.action, !qr && s.primary, (!online || busy) && s.disabled]}
                            disabled={!online || busy}
                            onPress={() => {
                              setPin("");
                              void pickImage();
                            }}
                          >
                            <ImagePlus size={18} color={qr ? palette.ink : palette.inverseText} />
                            <Text style={[s.actionText, !qr && s.primaryText]}>{qr ? "Replace QR image" : "Upload QR image"}</Text>
                          </Pressable>
                          {qr ? (
                            <Pressable
                              accessibilityRole="button"
                              disabled={!online || busy}
                              style={[s.action, s.danger, (!online || busy) && s.disabled]}
                              onPress={() => {
                                setPin("");
                                setChange({ kind: "remove", expectedUpdatedAt: qr.updatedAt });
                              }}
                            >
                              <Text style={[s.actionText, s.dangerText]}>Remove QR</Text>
                            </Pressable>
                          ) : null}
                          <Text style={s.note}>
                            Master PIN required · PNG or JPEG up to 2 MB. Change printed size in Printers &amp; receipts on the hub.
                          </Text>
                        </>
                      ) : null}
                    </View>
                  ) : null}
                </>
              )}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
