import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { THEME_IDS, THEME_MODE_LABELS, THEME_MODES, THEMES, type AppearanceSettings, type RestaurantBranding } from "@gaurav-pos/shared";

import type { useMobileUpdate } from "../hooks/use-mobile-update";
import type { RestaurantBrandingDraft } from "../hooks/use-restaurant-branding";
import { useAppStyles, usePalette } from "../styles/app-styles";
import { useSettingsStyles } from "../styles/settings-styles";
import { BrandMark, DEFAULT_BRAND_NAME, brandDisplayName } from "./brand-mark";
import { cropRestaurantIcon, isRestaurantIconCropSupported, isRestaurantShortcutSupported, requestRestaurantShortcut } from "../../modules/restaurant-shortcut";
import { Pressable } from "./pressable";
import { Button, Field, Section } from "./ui-primitives";
import { Check, Download, ImagePlus, Smartphone, Store, SunMoon } from "lucide-react-native";

export function BrandingSettings({
  branding,
  online,
  busy,
  error,
  notice,
  onPickLogo,
  onSave
}: {
  branding: RestaurantBranding | null;
  online: boolean;
  busy: boolean;
  error: string;
  notice: string;
  onPickLogo: () => Promise<string | null>;
  onSave: (draft: RestaurantBrandingDraft, pin: string) => Promise<boolean>;
}) {
  const styles = useAppStyles();
  const s = useSettingsStyles();
  const palette = usePalette();
  const savedName = branding?.restaurantName ?? "";
  const savedLogo = branding?.logoImageDataUrl ?? null;
  const savedCropKey = JSON.stringify(branding?.iconCrop ?? null);
  const savedUpdatedAt = branding?.updatedAt ?? null;
  const [name, setName] = useState(savedName);
  const [logo, setLogo] = useState<string | null | undefined>(undefined);
  const [pin, setPin] = useState("");
  const [iconCrop, setIconCrop] = useState<RestaurantBrandingDraft["iconCrop"]>(undefined);
  const [iconPreview, setIconPreview] = useState<string | null>(null);
  const [cropping, setCropping] = useState(false);
  const [cropError, setCropError] = useState("");
  const previousSaved = useRef({ name: savedName, logo: savedLogo, crop: savedCropKey, updatedAt: savedUpdatedAt });
  const [remoteChanged, setRemoteChanged] = useState(false);
  // Preserve an unfinished edit if another device changes the shared branding.
  useEffect(() => {
    if (busy) return;
    const previous = previousSaved.current;
    if (savedName === previous.name && savedLogo === previous.logo && savedCropKey === previous.crop && savedUpdatedAt === previous.updatedAt) return;
    if (!cropping && name === previous.name && logo === undefined && iconCrop === undefined) {
      setName(savedName);
      setIconPreview(null);
    } else if (cropping || name !== savedName || (logo !== undefined && logo !== savedLogo) || (iconCrop !== undefined && JSON.stringify(iconCrop) !== savedCropKey)) {
      setRemoteChanged(true);
    }
    previousSaved.current = { name: savedName, logo: savedLogo, crop: savedCropKey, updatedAt: savedUpdatedAt };
  }, [savedName, savedLogo, savedCropKey, savedUpdatedAt, busy, cropping]);

  const previewLogo = logo === undefined ? savedLogo : logo;
  const previewIcon = iconCrop === undefined && logo === undefined ? undefined : iconPreview ?? previewLogo;
  const dirty = name.trim() !== savedName.trim() || logo !== undefined || iconCrop !== undefined || remoteChanged;
  const cropSupported = isRestaurantIconCropSupported();
  const hubCropSupported = Boolean(branding && "iconCrop" in branding);
  const disabled = !online || busy || cropping;
  const reset = () => { setName(savedName); setLogo(undefined); setIconCrop(undefined); setIconPreview(null); setCropError(""); setPin(""); setRemoteChanged(false); };
  const adjustIcon = async () => {
    if (!previewLogo) return;
    setCropping(true);
    setCropError("");
    try {
      const result = await cropRestaurantIcon(previewLogo, iconCrop === undefined ? branding?.iconCrop : iconCrop);
      if (result) {
        setIconCrop(result.crop);
        setIconPreview(result.previewImageDataUrl);
      }
    } catch {
      setCropError("Could not adjust the icon. Try again.");
    } finally {
      setCropping(false);
    }
  };
  const submit = async () => {
    const submittedPin = pin.trim();
    setPin("");
    if (await onSave({ restaurantName: name, imageDataUrl: logo, iconCrop }, submittedPin)) { setLogo(undefined); setIconCrop(undefined); setIconPreview(null); setRemoteChanged(false); }
  };

  return (
    <Section title="Restaurant" icon={Store}>
      <View style={s.brandEditorRow}>
        <BrandMark branding={branding} previewUri={previewLogo} previewName={name} size={56} />
        <View style={s.brandEditorActions}>
          <Pressable accessibilityLabel={previewLogo ? "Replace logo" : "Upload logo"} style={[s.smallButton, s.brandAction, disabled && styles.buttonDisabled]} disabled={disabled} onPress={async () => {
            const picked = await onPickLogo();
            if (picked) { setLogo(picked); setIconCrop(null); setIconPreview(null); setCropError(""); }
          }}>
            {!previewLogo ? <ImagePlus size={17} color={palette.tealInk} /> : null}
            <Text style={s.smallButtonText}>{previewLogo ? "Replace" : "Upload"}</Text>
          </Pressable>
          {previewLogo ? (
            <Pressable accessibilityLabel="Remove logo" style={[s.smallButton, s.brandAction, s.removeLogoButton, disabled && styles.buttonDisabled]} disabled={disabled} onPress={() => { setLogo(null); setIconCrop(null); setIconPreview(null); setCropError(""); }}>
              <Text style={[s.smallButtonText, s.textButtonDanger]}>Remove</Text>
            </Pressable>
          ) : (
            <Text style={[styles.smallMuted, s.brandAction]}>PNG / JPEG · 2 MB max</Text>
          )}
        </View>
      </View>
      {previewLogo ? (
        <View style={s.brandIconRow}>
          <BrandMark branding={branding} previewUri={previewIcon} previewName={name} size={44} />
          <View style={s.brandIconControls}>
            <Text style={styles.inputLabel}>App icon</Text>
            <View style={s.brandIconActions}>
              <Pressable accessibilityLabel="Adjust restaurant icon" style={[s.smallButton, (!cropSupported || !hubCropSupported || disabled) && styles.buttonDisabled]} disabled={!cropSupported || !hubCropSupported || disabled} onPress={() => void adjustIcon()}>
                <Text style={s.smallButtonText}>{cropping ? "Opening…" : "Adjust icon"}</Text>
              </Pressable>
              {(iconCrop === undefined ? branding?.iconCrop : iconCrop) ? (
                <Pressable accessibilityLabel="Reset restaurant icon" style={[s.smallButton, disabled && styles.buttonDisabled]} disabled={disabled} onPress={() => { setIconCrop(null); setIconPreview(null); setCropError(""); }}>
                  <Text style={s.smallButtonText}>Reset</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        </View>
      ) : null}
      {previewLogo && (!cropSupported || !hubCropSupported) ? <Text style={styles.smallMuted}>{!hubCropSupported ? "Update Hub to adjust the icon." : "Update Android app to adjust the icon."}</Text> : null}
      {cropError ? <Text style={styles.dangerText} accessibilityLiveRegion="polite">{cropError}</Text> : null}
      <Field
        label="Restaurant name"
        value={name}
        onChangeText={setName}
        maxLength={160}
        editable={!disabled}
        placeholder={DEFAULT_BRAND_NAME}
        returnKeyType="done"
      />
      {dirty ? (
        <View style={s.approvalBlock}>
          <Field
            label="Master PIN"
            accessibilityLabel="Master PIN for restaurant branding"
            value={pin}
            onChangeText={setPin}
            secureTextEntry
            editable={!disabled && !remoteChanged}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={32}
            placeholder="At least 4 characters"
          />
          <View style={styles.sendButtonRow}>
            <Pressable style={[styles.secondaryButton, styles.sendButton]} onPress={reset} disabled={busy || cropping}>
              <Text style={styles.secondaryButtonText}>Discard</Text>
            </Pressable>
            <Button label={busy ? "Saving…" : logo === null && name.trim() === savedName.trim() ? "Remove logo" : "Save"} style={styles.sendButton} disabled={disabled || pin.trim().length < 4 || remoteChanged} onPress={() => void submit()} />
          </View>
        </View>
      ) : null}
      {!online ? <Text style={styles.smallMuted}>Connect to edit.</Text> : null}
      {remoteChanged ? <Text style={styles.dangerText} accessibilityLiveRegion="polite">Changed on another device. Discard to reload.</Text> : null}
      {error ? <Text style={styles.dangerText} accessibilityLiveRegion="polite">{error}</Text> : null}
      {notice && !dirty ? <Text style={s.successText} accessibilityLiveRegion="polite">{notice}</Text> : null}
    </Section>
  );
}

export function RestaurantShortcutSettings({ branding }: { branding: RestaurantBranding | null }) {
  const styles = useAppStyles();
  const s = useSettingsStyles();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const supported = isRestaurantShortcutSupported();
  async function addShortcut() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await requestRestaurantShortcut({ name: brandDisplayName(branding), logoImageDataUrl: branding?.iconImageDataUrl ?? branding?.logoImageDataUrl ?? null });
      setNotice(result === "updated" ? "Home screen shortcut updated." : result === "requested" ? "Confirm on your home screen to add the shortcut." : "This launcher does not support home screen shortcuts.");
    } catch {
      setError("Could not add the shortcut. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Section title="App icon" icon={Smartphone}>
      <View style={s.brandEditorRow}>
        <BrandMark branding={branding} size={44} />
        <View style={styles.flexText}>
          <Text style={s.shortcutName}>{brandDisplayName(branding)}</Text>
          <Text style={styles.smallMuted}>Open this restaurant from your home screen.</Text>
        </View>
      </View>
      <Button tone="secondary" busy={busy} disabled={!supported} onPress={() => void addShortcut()} label={busy ? "Opening…" : "Add to home screen"} />
      {!supported ? <Text style={styles.smallMuted}>Available in the updated Android app.</Text> : null}
      {notice ? <Text style={styles.smallMuted} accessibilityLiveRegion="polite">{notice}</Text> : null}
      {error ? <Text style={styles.dangerText} accessibilityLiveRegion="polite">{error}</Text> : null}
    </Section>
  );
}

/**
 * One restaurant-wide theme. Captains and admins change it from any phone (saved on Hub);
 * waiters and kitchen phones show the current choice.
 */
export function AppearanceSettingsPanel({ settings, canChange, online, saving, error, onChange }: {
  settings: AppearanceSettings;
  canChange: boolean;
  online: boolean;
  saving: boolean;
  error: string;
  onChange: (next: AppearanceSettings) => void;
}) {
  const styles = useAppStyles();
  const s = useSettingsStyles();
  const palette = usePalette();
  const locked = !canChange || !online;
  const choose = (next: AppearanceSettings) => {
    if (!locked && (next.mode !== settings.mode || next.themeId !== settings.themeId)) onChange(next);
  };
  return (
    <Section title="Appearance" icon={SunMoon}>
      <Text style={styles.smallMuted}>Applies to Hub and every paired phone. Device follows each phone’s own light or dark setting.</Text>
      <View style={s.appearanceGroup}>
        <Text style={styles.inputLabel}>Mode</Text>
        <View style={styles.segmentedRow} accessibilityRole="radiogroup" accessibilityLabel="Light or dark mode">
          {THEME_MODES.map((mode) => {
            const selected = settings.mode === mode;
            return (
              <Pressable
                key={mode}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                disabled={locked}
                style={[styles.segmentButton, selected && styles.segmentButtonActive]}
                onPress={() => choose({ ...settings, mode })}
              >
                <Text style={[styles.segmentText, selected && styles.segmentTextActive]}>{THEME_MODE_LABELS[mode]}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      <View style={s.appearanceGroup}>
        <Text style={styles.inputLabel}>Theme</Text>
        <View style={s.themeGrid} accessibilityRole="radiogroup" accessibilityLabel="Colour theme">
          {THEME_IDS.map((themeId) => {
            const theme = THEMES[themeId];
            const selected = settings.themeId === themeId;
            return (
              <Pressable
                key={themeId}
                accessibilityRole="radio"
                accessibilityLabel={`${theme.label} theme`}
                accessibilityState={{ selected }}
                disabled={locked}
                style={[s.themeCard, selected && s.themeCardSelected]}
                onPress={() => choose({ ...settings, themeId })}
              >
                <View style={s.themeSwatch} importantForAccessibility="no-hide-descendants">
                  {([theme.light, theme.dark] as const).map((tokens, index) => (
                    <View key={index} style={[s.themeSwatchHalf, { backgroundColor: tokens.paper }]}>
                      <View style={[s.themeSwatchBar, { backgroundColor: tokens.chrome }]} />
                      <View style={[s.themeSwatchDot, { backgroundColor: tokens.teal }]} />
                      <View style={[s.themeSwatchDot, { backgroundColor: tokens.accent }]} />
                    </View>
                  ))}
                </View>
                <View style={s.themeNameRow}>
                  <Text style={[s.themeName, selected && s.themeNameSelected]} numberOfLines={1}>{theme.label}</Text>
                  {selected ? <Check size={18} color={palette.tealInk} strokeWidth={2.4} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>
      {saving ? <Text style={styles.smallMuted} accessibilityLiveRegion="polite">Saving…</Text> : null}
      {error ? <Text style={styles.dangerText} accessibilityLiveRegion="polite">{error}</Text> : null}
      {!canChange ? (
        <Text style={styles.smallMuted}>Set by a captain or manager on any device.</Text>
      ) : !online ? (
        <Text style={styles.smallMuted}>Connect to the hub to change the theme.</Text>
      ) : null}
    </Section>
  );
}

type MobileUpdateState = ReturnType<typeof useMobileUpdate>;

export function MobileUpdatePanel({ update }: { update: MobileUpdateState }) {
  const styles = useAppStyles();
  const s = useSettingsStyles();
  const palette = usePalette();
  const { status, supported, currentVersion, availableVersion, progress, error } = update;
  const working = status === "checking" || status === "downloading" || status === "verifying" || status === "installing" || status === "opening_settings";
  const percent = Math.round(progress * 100);
  const headline = supported ? {
    idle: "",
    checking: "Checking for updates…",
    up_to_date: "You’re up to date.",
    available: `Version ${availableVersion} available`,
    downloading: `Downloading version ${availableVersion} · ${percent}%`,
    verifying: "Verifying the download…",
    ready: `Version ${availableVersion} ready`,
    installing: "Confirm the update in Android.",
    opening_settings: "Opening Android settings…",
    pending_restart: "Reopen the app to confirm the update.",
    installed: `Version ${currentVersion} installed`,
    interrupted: "The last update didn’t finish.",
    error: error || "Update failed."
  }[status] : "Updates are available in the installed Android app.";
  const detail = supported ? updateDetail(update) : null;

  return (
    <Section title="App update" icon={Download} trailing={<Text style={s.version}>Version {currentVersion || "unknown"}</Text>}>
      {headline ? <View style={s.updateStatusRow}>
        {working ? <ActivityIndicator size="small" color={palette.tealInk} /> : null}
        <Text style={[s.updateHeadline, (status === "installed" || status === "up_to_date") && s.successText, status === "error" && styles.dangerText]} accessibilityLiveRegion="polite">{headline}</Text>
      </View> : null}
      {status === "downloading" ? (
        <View style={s.progressTrack} accessibilityRole="progressbar" accessibilityLabel="Update download" accessibilityValue={{ min: 0, max: 100, now: percent }}>
          <View style={[s.progressFill, { width: `${percent}%` }]} />
        </View>
      ) : null}
      {detail ? <Text style={styles.smallMuted}>{detail}</Text> : null}
      {supported ? <UpdateActions update={update} /> : null}
    </Section>
  );
}

function updateDetail({ status, available, hasVerifiedDownload }: MobileUpdateState) {
  if (status === "available" && available) {
    return `${Math.ceil(available.apk.sizeBytes / 1_000_000)} MB · Pairing and saved drafts are kept.`;
  }
  if (status === "ready") return "We’ll verify the saved download before opening the installer.";
  if (status === "interrupted") return "Check the latest release to resume with a matching saved download.";
  if (status === "error" && hasVerifiedDownload) return "If Android blocked the update, allow installs from this app, then try again.";
  return null;
}

function UpdateActions({ update }: { update: MobileUpdateState }) {
  const styles = useAppStyles();
  const { status, availableVersion } = update;
  if (status === "downloading" || status === "verifying") {
    return <Button label={status === "downloading" ? "Cancel download" : "Cancel"} tone="secondary" onPress={update.cancel} />;
  }
  if (status === "checking" || status === "installing" || status === "opening_settings") return null;
  if (status === "interrupted") return <Button label="Check and resume" onPress={() => void update.check()} />;
  if (status === "available") {
    return <Button label="Download and install" onPress={() => void update.downloadAndInstall()} />;
  }
  if (status === "ready") {
    return <Button label="Install update" onPress={() => void update.retryInstall()} />;
  }
  if (status === "error" && availableVersion) {
    return (
      <>
        <View style={styles.sendButtonRow}>
          {update.hasVerifiedDownload ? <Button label="Allow installs" tone="secondary" style={styles.sendButton} onPress={() => void update.openInstallPermission()} /> : null}
          <Button label="Try again" style={styles.sendButton} onPress={() => void update.retryInstall()} />
        </View>
        <Button label="Check again" tone="quiet" onPress={() => void update.check()} />
      </>
    );
  }
  const checkAgain = status === "up_to_date" || status === "error" || status === "pending_restart";
  return <Button tone="secondary" label={checkAgain ? "Check again" : "Check for updates"} onPress={() => void update.check()} />;
}
