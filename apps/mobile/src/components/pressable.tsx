import { Pressable as NativePressable, StyleSheet, type PressableProps } from "react-native";

import { usePalette } from "../styles/theme";

/** Shared native feedback keeps every POS action responsive and accessible. */
export function Pressable({ style, disabled, accessibilityState, android_ripple, ...props }: PressableProps) {
  const palette = usePalette();
  return (
    <NativePressable
      // Android keeps a ripple button's old background when only its colour changes, so a theme
      // switch redraws each button. Buttons hold no state worth keeping.
      key={palette.themeKey}
      {...props}
      disabled={disabled}
      accessibilityRole={props.accessibilityRole ?? "button"}
      accessibilityState={{ ...accessibilityState, disabled: Boolean(disabled) }}
      android_ripple={android_ripple ?? { color: palette.ripple }}
      style={(state) => [
        feedback.control,
        typeof style === "function" ? style(state) : style,
        state.pressed && !disabled && feedback.pressed,
      ]}
    />
  );
}

const feedback = StyleSheet.create({
  control: { minHeight: 48, overflow: "hidden" },
  pressed: { opacity: 0.82 },
});
