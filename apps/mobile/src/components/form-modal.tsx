import { KeyboardAvoidingView, Modal, Platform, StyleSheet, type ModalProps } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { useReducedMotion } from "../hooks/use-reduced-motion";
import { usePalette } from "../styles/theme";

/** Native dialogs have their own window and insets, including the nested transfer picker. */
export function FormModal({ children, animationType = "fade", visible = true, ...props }: ModalProps) {
  const reducedMotion = useReducedMotion();
  const palette = usePalette();
  if (!visible) return null;
  return (
    <Modal {...props} visible animationType={reducedMotion ? "none" : animationType} statusBarTranslucent>
      <SafeAreaProvider style={props.transparent && { backgroundColor: palette.scrim }}>
        <SafeAreaView style={modal.fill} accessibilityViewIsModal>
          <KeyboardAvoidingView style={modal.fill} behavior={Platform.OS === "ios" ? "padding" : "height"}>
            {children}
          </KeyboardAvoidingView>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

const modal = StyleSheet.create({
  fill: { flex: 1 },
});
