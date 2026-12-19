import AsyncStorage from "@react-native-async-storage/async-storage";
import { parseAppearanceSettings, type AppearanceSettings } from "@gaurav-pos/shared";

const APPEARANCE_CACHE_KEY = "gaurav-pos:appearance";

/** The last theme Hub sent, so the phone opens in it even while the hub (or event mode) is offline. */
export async function readAppearanceCache(): Promise<AppearanceSettings | null> {
  const stored = await AsyncStorage.getItem(APPEARANCE_CACHE_KEY);
  if (!stored) return null;
  try {
    return parseAppearanceSettings(JSON.parse(stored));
  } catch {
    return null;
  }
}

export async function writeAppearanceCache(settings: AppearanceSettings): Promise<void> {
  await AsyncStorage.setItem(APPEARANCE_CACHE_KEY, JSON.stringify(settings));
}
