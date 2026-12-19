import { useState } from "react";
import { CameraView } from "expo-camera";
import { Modal, StyleSheet, Text, View } from "react-native";
import { Flashlight, FlashlightOff, X } from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useReducedMotion } from "../hooks/use-reduced-motion";
import { useAppStyles, usePalette } from "../styles/app-styles";
import { Pressable } from "./pressable";
import { Button } from "./ui-primitives";

export function PairingScannerModal({ visible, onClose, onScannedPayload }: {
  visible: boolean;
  onClose: () => void;
  onScannedPayload: (data: string) => void;
}) {
  const reducedMotion = useReducedMotion();
  const styles = useAppStyles();
  const palette = usePalette();
  if (!visible) return null;
  return (
    <Modal visible={visible} animationType={reducedMotion ? "none" : "slide"} onRequestClose={onClose}>
      <SafeAreaView style={styles.scannerShell}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.headerTitle} accessibilityRole="header">Scan pairing QR</Text>
            <Text style={styles.headerBrandName}>Hub PC › Settings › Staff devices</Text>
          </View>
          <Pressable accessibilityLabel="Close pairing scanner" style={styles.headerButton} onPress={onClose}>
            <X size={22} color={palette.chromeText} />
          </Pressable>
        </View>
        <Scanner onClose={onClose} onScannedPayload={onScannedPayload} />
      </SafeAreaView>
    </Modal>
  );
}

// Mount only while the camera is visible so every session starts with the light off.
function Scanner({ onClose, onScannedPayload }: { onClose: () => void; onScannedPayload: (data: string) => void }) {
  const styles = useAppStyles();
  const palette = usePalette();
  const [light, setLight] = useState(false);
  const [failed, setFailed] = useState(false);
  const LightIcon = light ? FlashlightOff : Flashlight;
  return (
    <View style={styles.camera}>
      {!failed ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          onBarcodeScanned={({ data }) => onScannedPayload(data)}
          enableTorch={light}
          onMountError={() => setFailed(true)}
        />
      ) : null}
      <View style={styles.scannerGuide}>
        {failed ? (
          <>
            <Text style={styles.scannerHint} accessibilityLiveRegion="polite">Couldn’t open the camera. Enter the six-digit code from the hub instead.</Text>
            <Button tone="secondary" label="Use pairing code" onPress={onClose} />
          </>
        ) : (
          <>
            <View style={[styles.scannerFrame, { maxHeight: "55%" }]} />
            <Text style={styles.scannerHint}>Fit the full QR code inside the frame.</Text>
            <Button tone="secondary" label={light ? "Light off" : "Light on"} onPress={() => setLight(!light)} icon={<LightIcon color={palette.tealInk} size={18} />} />
          </>
        )}
      </View>
    </View>
  );
}
