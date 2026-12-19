import { useState, type ReactNode, type Ref } from "react";
import { ActivityIndicator, Text, TextInput, View, type TextInputProps, type ViewStyle } from "react-native";
import type { LucideIcon } from "lucide-react-native";
import { Pressable } from "./pressable";
import { tabularFigures, type Palette } from "../styles/app-style-tokens";
import { createThemedStyles, useInputColors, usePalette } from "../styles/theme";

export function Button({ label, onPress, tone = "primary", disabled, busy, icon, style, accessibilityLabel }: {
  label: string; onPress: () => void; tone?: "primary" | "kitchen" | "money" | "secondary" | "quiet" | "danger";
  disabled?: boolean; busy?: boolean; icon?: ReactNode; style?: ViewStyle; accessibilityLabel?: string;
}) {
  const palette = usePalette();
  const ui = useUi();
  const filled = tone === "primary" || tone === "kitchen" || tone === "money";
  const inactive = disabled || busy;
  const labelColor = inactive ? palette.muted : filled ? palette.inverseText : tone === "danger" ? palette.redInk : tone === "quiet" ? palette.tealInk : palette.ink;
  // Android dropped the caption after a disabled/background transition; remount the native control.
  return (
    <Pressable
      key={inactive ? "disabled" : tone}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ busy }}
      disabled={inactive}
      onPress={onPress}
      style={[ui.button, ui[tone], style, inactive && ui.disabled]}
    >
      {busy ? <ActivityIndicator size="small" color={palette.tealInk} /> : disabled ? null : icon}
      <Text style={[ui.buttonLabel, { color: labelColor }]}>{label}</Text>
    </Pressable>
  );
}

export function Field({ label, error, ...input }: TextInputProps & { label: string; error?: string; ref?: Ref<TextInput> }) {
  const [focused, setFocused] = useState(false);
  const ui = useUi();
  const inputColors = useInputColors();
  return (
    <View style={ui.field}>
      <Text style={ui.label}>{label}</Text>
      <TextInput
        {...input}
        accessibilityLabel={input.accessibilityLabel ?? label}
        {...inputColors}
        onFocus={(event) => { setFocused(true); input.onFocus?.(event); }}
        onBlur={(event) => { setFocused(false); input.onBlur?.(event); }}
        style={[ui.input, input.style, focused && ui.focused, Boolean(error) && ui.invalid]}
      />
      {error ? <Text accessibilityLiveRegion="polite" style={ui.dangerLabel}>{error}</Text> : null}
    </View>
  );
}

export function Section({ title, icon: Icon, trailing, children }: { title?: string; icon?: LucideIcon; trailing?: ReactNode; children: ReactNode }) {
  const palette = usePalette();
  const ui = useUi();
  return (
    <View style={ui.section}>
      {title || trailing ? (
        <View style={ui.sectionHeader}>
          {Icon ? <Icon size={20} color={palette.tealInk} strokeWidth={1.9} /> : null}
          {title ? <Text accessibilityRole="header" style={ui.sectionTitle}>{title}</Text> : null}
          {trailing}
        </View>
      ) : null}
      {children}
    </View>
  );
}

export function BottomTabs<T extends string>({ tabs, active, onChange }: {
  tabs: Array<{ id: T; label: string; icon: LucideIcon; count?: number; countLabel?: string }>;
  active: T;
  onChange: (tab: T) => void;
}) {
  const palette = usePalette();
  const ui = useUi();
  return (
    <View style={ui.tabs} accessibilityRole="tablist">
      {tabs.map(({ id, label, icon: Icon, count = 0, countLabel }) => {
        const selected = id === active;
        const showBadge = count > 0 && !selected;
        return (
          <Pressable
            key={id}
            accessibilityRole="tab"
            accessibilityLabel={showBadge ? `${label}, ${countLabel ?? `${count} items`}` : label}
            accessibilityState={{ selected }}
            onPress={() => onChange(id)}
            style={[ui.tab, selected && ui.selectedTab]}
          >
            <View>
              <Icon size={21} strokeWidth={selected ? 2.2 : 1.8} color={selected ? palette.tealInk : palette.muted} />
              {showBadge ? (
                <View style={ui.tabBadge}>
                  <Text style={ui.tabBadgeText}>{count > 99 ? "99+" : count}</Text>
                </View>
              ) : null}
            </View>
            <Text numberOfLines={1} adjustsFontSizeToFit style={[ui.tabText, selected && ui.selectedTabText]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Shared control styles; event mode reuses `section` for its cards. */
export const uiStyles = (palette: Palette) => ({
  button: { minHeight: 48, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 10, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center" },
  disabled: { backgroundColor: palette.wash, borderWidth: 1, borderColor: palette.line },
  primary: { backgroundColor: palette.primary },
  kitchen: { backgroundColor: palette.green },
  /** Settles money: the only green action. */
  money: { backgroundColor: palette.success },
  secondary: { backgroundColor: palette.paper, borderWidth: 1, borderColor: palette.lineStrong },
  quiet: { backgroundColor: "transparent" },
  danger: { backgroundColor: palette.redSoft, borderWidth: 1, borderColor: palette.redLine },
  // Android measures weight "600" with the regular face but draws it heavier, clipping the last word
  // ("Scan pairing QR" rendered as "Scan pairing"). "700" measures and draws with the same face.
  buttonLabel: { flexShrink: 1, textAlign: "center", color: palette.ink, fontSize: 14, lineHeight: 20, fontWeight: "700" },
  dangerLabel: { color: palette.redInk, fontSize: 13, lineHeight: 20 },
  field: { gap: 6 },
  label: { color: palette.inkSoft, fontSize: 13, lineHeight: 18, fontWeight: "600" },
  input: { minHeight: 48, borderWidth: 1, borderColor: palette.lineStrong, borderRadius: 10, backgroundColor: palette.paper, color: palette.ink, fontSize: 16, paddingHorizontal: 12, paddingVertical: 10 },
  focused: { borderColor: palette.teal, backgroundColor: palette.softWash },
  invalid: { borderColor: palette.red },
  section: { gap: 12, padding: 16, borderRadius: 14, backgroundColor: palette.paper, borderWidth: 1, borderColor: palette.line },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 9 },
  sectionTitle: { flex: 1, color: palette.ink, fontSize: 17, lineHeight: 23, letterSpacing: -0.3, fontWeight: "700" },
  amount: { fontVariant: tabularFigures, textAlign: "right" },
  tabs: { flexDirection: "row", borderTopWidth: 1, borderColor: palette.line, backgroundColor: palette.paper, paddingHorizontal: 8, paddingVertical: 5, gap: 4 },
  tab: { flex: 1, minHeight: 52, gap: 2, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  selectedTab: { backgroundColor: palette.tealSoft },
  tabText: { color: palette.muted, fontWeight: "500", fontSize: 12, lineHeight: 17, textAlign: "center" },
  selectedTabText: { color: palette.tealInk, fontWeight: "700" },
  tabBadge: { position: "absolute", top: -5, left: 15, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: palette.green, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  tabBadgeText: { color: palette.inverseText, fontSize: 10, fontWeight: "700", fontVariant: tabularFigures },
} as const);

const useUi = createThemedStyles(uiStyles);
