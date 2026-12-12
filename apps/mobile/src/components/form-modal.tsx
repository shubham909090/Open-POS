import { KeyboardAvoidingView, Modal, Platform, StyleSheet, type ModalProps } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { useReducedMotion } from "../hooks/use-reduced-motion";

/** Native dialogs have their own window and insets, including the nested transfer picker. */
export function FormModal({ children, animationType = "fade", visible = true, ...props }: ModalProps) {
  const reducedMotion = useReducedMotion();
  if (!visible) return null;
  return (
    <Modal {...props} visible animationType={reducedMotion ? "none" : animationType} statusBarTranslucent>
      <SafeAreaProvider style={props.transparent && modal.scrim}>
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
  scrim: { backgroundColor: "rgba(9,31,35,0.56)" },
});
