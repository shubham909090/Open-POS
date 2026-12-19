import { useEffect, useRef, useState } from "react";
import { Alert, ScrollView, Text, type TextInput, View } from "react-native";
import { FormModal } from "../components/form-modal";
import { Button, Field } from "../components/ui-primitives";
import { usePalette } from "../styles/theme";
import { formatEventAmount, parseEventPrice } from "./event-format";
import { useEventStyles } from "./event-styles";
import type { EventMenuItem } from "./event-types";

type ItemFormProps = {
  item?: EventMenuItem;
  menu?: EventMenuItem[];
  submitLabel: string;
  onSubmit: (name: string, pricePaise: number) => Promise<unknown> | void;
  onDelete?: () => Promise<void>;
  onCancel?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
};

/** Use the same rupee validation for the menu, edits and one-off sales. */
export function EventItemForm({ item, menu, submitLabel, onSubmit, onDelete, onCancel, onDirtyChange }: ItemFormProps) {
  const ev = useEventStyles();
  const palette = usePalette();
  const [name, setName] = useState(item?.name ?? "");
  const [price, setPrice] = useState(item ? formatEventAmount(item.pricePaise).replace(/,/g, "") : "");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState<"save" | "delete" | null>(null);
  const nameRef = useRef<TextInput>(null);
  const priceRef = useRef<TextInput>(null);
  const trimmed = name.trim();
  const pricePaise = parseEventPrice(price);
  const duplicate = menu?.some((entry) => entry.id !== item?.id && entry.name.trim().toLowerCase() === trimmed.toLowerCase());
  const nameError = !trimmed ? "Enter the item name." : duplicate ? `${trimmed} is already on the menu.` : undefined;
  const priceError = pricePaise === null || pricePaise <= 0 ? "Enter a price above zero, like 120 or 49.50." : undefined;
  const dirty = item ? trimmed !== item.name || pricePaise !== item.pricePaise : Boolean(trimmed || price.trim());
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);

  const submit = async () => {
    if (pending || (item && !dirty)) return;
    setSubmitted(true);
    setError("");
    setNotice("");
    if (nameError || priceError || pricePaise === null) return;
    setPending("save");
    try {
      await onSubmit(trimmed, pricePaise);
      if (onCancel) {
        onCancel();
      } else {
        setSubmitted(false);
        setName("");
        setPrice("");
        setNotice(`Added ${trimmed} · ₹${formatEventAmount(pricePaise)}`);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn’t save this item. Try again.");
    } finally {
      setPending(null);
    }
  };

  useEffect(() => {
    if (notice) nameRef.current?.focus();
  }, [notice]);

  const remove = async () => {
    if (!onDelete || pending) return;
    setPending("delete");
    setError("");
    try {
      await onDelete();
      onCancel?.();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn’t remove this item. Try again.");
    } finally {
      setPending(null);
    }
  };

  const fields = (
    <>
      <Field
        label="Item name"
        ref={nameRef}
        value={name}
        onChangeText={(value) => { setName(value); setNotice(""); setError(""); }}
        error={submitted ? nameError : undefined}
        autoCapitalize="words"
        maxLength={40}
        editable={!pending}
        autoFocus={Boolean(onCancel)}
        returnKeyType="next"
        onSubmitEditing={() => priceRef.current?.focus()}
        submitBehavior="submit"
        placeholder="e.g. Veg thali"
      />
      <Field
        label="Price (₹)"
        ref={priceRef}
        value={price}
        onChangeText={(value) => { setPrice(value); setNotice(""); setError(""); }}
        error={submitted ? priceError : undefined}
        editable={!pending}
        keyboardType="decimal-pad"
        returnKeyType="done"
        onSubmitEditing={() => void submit()}
        placeholder="120"
      />
      {notice ? <Text style={[ev.small, { color: palette.successInk }]} accessibilityLiveRegion="polite">{notice}</Text> : null}
      {error ? <Text style={ev.error} accessibilityLiveRegion="polite">{error}</Text> : null}
      <View style={ev.row}>
        {onCancel ? <Button label="Cancel" tone="secondary" onPress={onCancel} disabled={Boolean(pending)} style={ev.half} /> : null}
        <Button label={submitLabel} onPress={() => void submit()} disabled={pending === "delete" || (Boolean(item) && !dirty)} busy={pending === "save"} style={ev.half} />
      </View>
      {item && onDelete ? (
        <Button label="Delete item" tone="danger" disabled={Boolean(pending)} busy={pending === "delete"}
          onPress={() => Alert.alert(`Delete ${item.name}?`, "This removes the item from the menu. Existing bills keep it.", [
            { text: "Cancel", style: "cancel" },
            { text: "Delete", style: "destructive", onPress: () => void remove() },
          ])}
        />
      ) : null}
    </>
  );
  if (!onCancel) return fields;

  return (
    <FormModal visible transparent onRequestClose={() => { if (!pending) onCancel(); }}>
      <View style={ev.modalBackdrop}>
        <ScrollView style={ev.modalCard} contentContainerStyle={ev.modalContent} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          <View style={{ gap: 4 }}>
            <Text accessibilityRole="header" style={ev.modalTitle}>{item ? "Edit menu item" : "Other item"}</Text>
            <Text style={ev.muted}>{item ? "Existing bills keep the original name and price." : "This item is only added to the current bill."}</Text>
          </View>
          {fields}
        </ScrollView>
      </View>
    </FormModal>
  );
}
