import { useRef, useState } from "react";
import { Alert } from "react-native";
import { useCameraPermissions } from "expo-camera";
import { createPairingCodeSchema } from "@gaurav-pos/shared";
import { withHubTimeout } from "../lib/connection-health";
import { getLocalOnlyHubUrlMessage, getPairingFailureAlert, HubClient, isHubHttpError, type HubDeviceSession } from "../lib/hub-client";
import { saveDeviceConnection } from "../lib/draft-store";
import { parseHubAddress, parsePairingPayload } from "../lib/mobile-format";

function checkedAddress(input: string) {
  const address = parseHubAddress(input);
  if (!address) {
    Alert.alert("Check the hub address", "Enter the address shown on the hub PC, including the port.");
    return null;
  }
  const localOnly = getLocalOnlyHubUrlMessage(address);
  if (localOnly) {
    Alert.alert("Use the hub PC’s address", localOnly);
    return null;
  }
  return address;
}

export function useDevicePairing({
  setHubUrlState,
  setDeviceTokenState,
  setDeviceRoleState,
  setDeviceNameState,
  setMessage,
  onDevicePaired,
}: {
  setHubUrlState: (value: string) => void;
  setDeviceTokenState: (value: string) => void;
  setDeviceRoleState: (value: string) => void;
  setDeviceNameState: (value: string) => void;
  setMessage: (value: string) => void;
  onDevicePaired?: () => void;
}) {
  const [hubUrlDraft, setHubUrlDraft] = useState("http://192.168.1.10:3737");
  const [deviceTokenDraft, setDeviceTokenDraft] = useState("");
  const [pairingCode, setPairingCode] = useState("");
  const [pairingPayload, setPairingPayload] = useState("");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const scanLockRef = useRef(false);
  const savedToken = useRef("");
  const busy = useRef(false);
  const [pairingAction, setPairingAction] = useState<"save" | "pair" | null>(null);

  function hydrateDrafts(savedHubUrl: string, token: string) {
    savedToken.current = token;
    setHubUrlDraft(savedHubUrl);
    setDeviceTokenDraft(token);
    setPairingCode("");
    setPairingPayload("");
  }

  function openSetup(hubUrl: string, deviceToken: string) {
    hydrateDrafts(hubUrl, deviceToken);
    setSetupOpen(true);
  }

  // The ref closes the double-tap window before React disables the controls.
  async function runExclusive(action: "save" | "pair", task: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setPairingAction(action);
    try {
      await task();
    } finally {
      busy.current = false;
      setPairingAction(null);
    }
  }

  async function persist(hubUrl: string, token: string, exchanged: boolean) {
    try {
      await saveDeviceConnection(hubUrl, token);
    } catch {
      Alert.alert("Couldn’t save connection", exchanged
        ? "Check this phone’s storage and create a new pairing code. The previous connection is unchanged."
        : "Check this phone’s storage, then try again. The previous connection is unchanged.");
      return false;
    }
    hydrateDrafts(hubUrl, token);
    setHubUrlState(hubUrl);
    setDeviceTokenState(token);
    return true;
  }

  async function saveHubConnection() {
    const address = checkedAddress(hubUrlDraft);
    if (!address) return;
    const token = deviceTokenDraft.trim();
    if (savedToken.current && !token) {
      Alert.alert("Device password needed", "Keep this phone’s password or pair again with a new code.");
      return;
    }
    await runExclusive("save", async () => {
      let session: HubDeviceSession | undefined;
      // First-time manual setup can be stored offline. Protect an existing pairing from typos.
      if (savedToken.current) {
        const client = new HubClient(address, token);
        try {
          if (!await client.health()) throw new Error("Hub unavailable");
          session = await withHubTimeout((signal) => client.me(signal));
          if (!session?.id || !session.name || !createPairingCodeSchema.shape.role.safeParse(session.role).success) {
            throw new Error("Unexpected hub response");
          }
        } catch (error) {
          Alert.alert("Connection unchanged", isHubHttpError(error)
            ? "This hub didn’t accept the device password. Check the address or pair again."
            : "Couldn’t verify this hub. Check the PC address and Wi-Fi, then try again.");
          return;
        }
      }
      if (!await persist(address, token, false)) return;
      // Never carry a previous device's captain controls into a new waiter session.
      if (session) {
        setDeviceRoleState(session.role);
        setDeviceNameState(session.name);
      }
      setMessage("");
    });
  }

  async function pairDevice() {
    const payload = parsePairingPayload(pairingPayload);
    if (pairingPayload.trim() && !payload) {
      Alert.alert("Invalid pairing text", "Paste the full pairing text from the hub, or enter the six-digit code instead.");
      return;
    }
    const code = payload?.code ?? pairingCode.trim();
    if (!/^\d{6}$/.test(code)) {
      Alert.alert("Pairing code needed", "Scan the hub QR, paste the QR payload, or type the six-digit code.");
      return;
    }
    const address = checkedAddress(payload?.hubUrl ?? hubUrlDraft);
    if (address) await exchangePairingCode(address, code, payload?.deviceName ?? "POS phone");
  }

  async function openScanner() {
    if (busy.current) return;
    try {
      const permission = cameraPermission?.granted ? cameraPermission : await requestCameraPermission();
      if (!permission.granted) {
        Alert.alert("Camera permission needed", "Use the pairing code if camera access is unavailable.");
        return;
      }
      scanLockRef.current = false;
      setScannerOpen(true);
    } catch {
      Alert.alert("Couldn’t open the camera", "Enter the six-digit pairing code shown on the hub.");
    }
  }

  function handleScannedPayload(data: string) {
    if (scanLockRef.current || busy.current) return;
    scanLockRef.current = true;
    setScannerOpen(false);
    const payload = parsePairingPayload(data);
    if (!payload) {
      Alert.alert("Unsupported QR", "Scan a pairing QR from Staff devices on the hub.");
      return;
    }
    if (!checkedAddress(payload.hubUrl)) return;
    setPairingPayload(data);
    setPairingCode(payload.code);
    setHubUrlDraft(payload.hubUrl);
    const name = payload.deviceName ?? "POS phone";
    Alert.alert("Pair this phone?", `${name}${payload.role ? ` as ${payload.role}` : ""}\n${payload.hubUrl}`, [
      { text: "Later", style: "cancel" },
      { text: "Pair Now", onPress: () => void exchangePairingCode(payload.hubUrl, payload.code, name) },
    ]);
  }

  async function exchangePairingCode(address: string, code: string, deviceName: string) {
    await runExclusive("pair", async () => {
      try {
        // The public exchange needs only the code, never the previous hub’s password.
        const client = new HubClient(address, "");
        const result = await withHubTimeout((signal) => client.exchangePairingCode({ code, deviceName }, signal));
        if (typeof result?.token !== "string" || !result.token.trim() ||
            !createPairingCodeSchema.shape.deviceName.safeParse(result.deviceName).success ||
            !createPairingCodeSchema.shape.role.safeParse(result.role).success) {
          Alert.alert("Pairing failed", "The hub returned incomplete device details. Check the address and try again.");
          return;
        }
        if (!await persist(address, result.token.trim(), true)) return;
        setDeviceRoleState(result.role);
        setDeviceNameState(result.deviceName);
        onDevicePaired?.();
        setSetupOpen(false);
        setMessage(`${result.deviceName} is paired and ready.`);
      } catch (error) {
        const alert = getPairingFailureAlert(address, error);
        Alert.alert(alert.title, alert.message);
      }
    });
  }

  return {
    hubUrlDraft,
    setHubUrlDraft,
    deviceTokenDraft,
    setDeviceTokenDraft,
    pairingCode,
    setPairingCode,
    pairingPayload,
    setPairingPayload,
    pairingAction,
    scannerOpen,
    setScannerOpen,
    setupOpen,
    setSetupOpen,
    hydrateDrafts,
    openSetup,
    saveHubConnection,
    pairDevice,
    openScanner,
    handleScannedPayload,
  };
}
