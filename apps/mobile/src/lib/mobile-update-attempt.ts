import AsyncStorage from "@react-native-async-storage/async-storage";
import type { MobileUpdate } from "./mobile-update-release";

const key = "gaurav-pos:pending-mobile-update";
type Attempt = Pick<MobileUpdate, "versionCode" | "sha256">;

// An Android package replacement can stop the whole process before Expo gets
// its result. Keep only enough to compare builds and identify the cached file.
// Never take an APK location or release metadata from local storage.
export async function rememberMobileUpdate({ versionCode, sha256 }: Attempt, notified = false) {
  await AsyncStorage.setItem(key, JSON.stringify({ versionCode, sha256, notified })).catch(() => {});
}

export async function forgetMobileUpdate() {
  await AsyncStorage.removeItem(key).catch(() => {});
}

export async function pendingMobileUpdate(): Promise<(Attempt & { notified: boolean }) | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (Number.isSafeInteger(value?.versionCode) && value.versionCode > 0
      && typeof value.sha256 === "string" && /^[a-f\d]{64}$/i.test(value.sha256)) {
      return { versionCode: value.versionCode, sha256: value.sha256, notified: value.notified === true };
    }
  } catch {
    // If storage is unavailable, manual checks and installation still work.
  }
  return null;
}
