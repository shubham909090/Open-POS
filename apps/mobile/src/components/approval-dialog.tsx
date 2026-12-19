import { useRef } from "react";
import { ScrollView, Text, type TextInput, View } from "react-native";
import { useAppStyles } from "../styles/app-styles";
import { FormModal } from "./form-modal";
import { Button, Field } from "./ui-primitives";

/** Keep the protected action and its effect visible while a manager enters the PIN. */
export function ApprovalDialog({
  visible, title, description, confirmLabel, destructive, busy, pin, reason,
  reasonRequired, onPinChange, onReasonChange, onCancel, onConfirm,
}: {
  visible: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  busy: boolean;
  pin: string;
  reason: string;
  reasonRequired?: boolean;
  onPinChange: (pin: string) => void;
  onReasonChange: (reason: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const styles = useAppStyles();
  const reasonRef = useRef<TextInput>(null);
  const shortReason = (reasonRequired || reason.trim().length > 0) && reason.trim().length < 3;
  const disabled = pin.trim().length < 4 || shortReason;
  return (
    <FormModal visible={visible} transparent onRequestClose={onCancel}>
      <View style={styles.popupBackdrop}>
        <ScrollView
          style={[styles.popupCard, styles.popupScrollableCard]}
          contentContainerStyle={styles.popupContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <View style={styles.inputGroup}>
            <Text accessibilityRole="header" style={styles.actionTitle}>{title}</Text>
            <Text style={destructive ? styles.transferNotice : styles.actionMeta}>{description}</Text>
          </View>
          <Field
            label="Manager PIN"
            autoFocus
            value={pin}
            onChangeText={onPinChange}
            secureTextEntry
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={32}
            returnKeyType="next"
            onSubmitEditing={() => reasonRef.current?.focus()}
            placeholder="At least 4 characters"
          />
          <Field
            ref={reasonRef}
            label={reasonRequired ? "Reason for approval" : "Reason for saved order change"}
            value={reason}
            onChangeText={onReasonChange}
            placeholder={reasonRequired ? "At least 3 characters" : "Reason (optional)"}
            maxLength={500}
            error={reason.length > 0 && shortReason ? "Use at least 3 characters." : undefined}
            returnKeyType="done"
          />
          <View style={styles.sendButtonRow}>
            <Button label="Cancel" tone="secondary" onPress={onCancel} style={styles.sendButton} />
            <Button label={confirmLabel} onPress={onConfirm} disabled={disabled} busy={busy} tone={destructive ? "danger" : "primary"} style={styles.sendButton} />
          </View>
        </ScrollView>
      </View>
    </FormModal>
  );
}
