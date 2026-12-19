import { useMemo, useState } from "react";
import { Keyboard, ScrollView, Text, View } from "react-native";
import { Minus, Plus, Printer, Utensils } from "lucide-react-native";
import { Pressable } from "../components/pressable";
import { Button, Field } from "../components/ui-primitives";
import { usePalette } from "../styles/theme";
import { EventItemForm } from "./event-item-form";
import { formatEventAmount } from "./event-format";
import { useKeyboardVisible } from "../hooks/use-keyboard-visible";
import { EventSearch } from "./event-search";
import { useEventStyles } from "./event-styles";
import { billTotalPaise, newEventId, type EventCartLine, type EventMenuItem } from "./event-types";

export function EventBillScreen({
  menu,
  cart,
  locked,
  customerName,
  onCustomerNameChange,
  onCartChange,
  onOpenMenu,
  notice,
}: {
  menu: EventMenuItem[];
  cart: EventCartLine[];
  locked: boolean;
  customerName: string;
  onCustomerNameChange: (value: string) => void;
  onCartChange: (cart: EventCartLine[]) => void;
  onOpenMenu: () => void;
  notice: React.ReactNode;
}) {
  const ev = useEventStyles();
  const palette = usePalette();
  const [search, setSearch] = useState("");
  const [otherOpen, setOtherOpen] = useState(false);
  const linesByKey = useMemo(() => new Map(cart.map((line) => [line.key, line])), [cart]);
  const menuIds = useMemo(() => new Set(menu.map((item) => item.id)), [menu]);
  const query = search.trim().toLowerCase();
  const visibleMenu = query ? menu.filter((item) => item.name.toLowerCase().includes(query)) : menu;
  // One-off items, plus menu items deleted while they were on this bill.
  const customLines = cart.filter((line) => line.custom || !menuIds.has(line.key));

  const setQuantity = (key: string, quantity: number, template?: Omit<EventCartLine, "quantity">) => {
    if (locked || quantity > 999) return;
    const exists = linesByKey.has(key);
    if (quantity <= 0) return onCartChange(cart.filter((line) => line.key !== key));
    if (exists) return onCartChange(cart.map((line) => (line.key === key ? { ...line, quantity } : line)));
    if (template) onCartChange([...cart, { ...template, quantity }]);
  };

  return (
    <ScrollView style={ev.screen} contentContainerStyle={ev.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
      {notice}
      <Field label="Customer name (optional)" value={customerName} editable={!locked} onChangeText={onCustomerNameChange} placeholder="Walk-in" autoCapitalize="words" returnKeyType="done" maxLength={40} />

      {menu.length === 0 ? (
        <View style={ev.card}>
          <Utensils size={22} color={palette.tealInk} />
          <Text style={ev.cardTitle}>No menu items yet</Text>
          <Text style={ev.muted}>Add the items you are selling once, then tap them here to build a bill.</Text>
          <Button label="Add menu items" onPress={onOpenMenu} />
        </View>
      ) : (
        <>
          {menu.length > 8 ? <EventSearch label="Search menu" value={search} onChange={setSearch} placeholder="Search items" /> : null}
          <View style={ev.list}>
            {visibleMenu.length === 0 ? (
              <View style={[ev.listRow, ev.listRowFirst]}><Text style={ev.muted}>No items match "{search}".</Text></View>
            ) : visibleMenu.map((item, index) => {
              const line = linesByKey.get(item.id);
              const quantity = line?.quantity ?? 0;
              // A line already on the bill keeps the name and price it was added with.
              const template = { key: item.id, custom: false, name: item.name, pricePaise: item.pricePaise };
              const shownPrice = line?.pricePaise ?? item.pricePaise;
              return (
                <View key={item.id} style={[ev.listRow, index === 0 && ev.listRowFirst, quantity > 0 && ev.listRowActive]}>
                  <Pressable
                    accessibilityLabel={`Add ${line?.name ?? item.name}, ₹${formatEventAmount(shownPrice)}`}
                    style={[ev.flex, { justifyContent: "center" }]}
                    disabled={locked || quantity >= 999}
                    onPress={() => setQuantity(item.id, quantity + 1, template)}
                  >
                    <Text style={ev.itemName} numberOfLines={2}>{line?.name ?? item.name}</Text>
                    <Text style={ev.itemPrice}>₹{formatEventAmount(shownPrice)}{line && line.pricePaise !== item.pricePaise ? " (price on this bill)" : ""}</Text>
                  </Pressable>
                  <Stepper quantity={quantity} label={line?.name ?? item.name} disabled={locked} onChange={(next) => setQuantity(item.id, next, template)} />
                </View>
              );
            })}
          </View>
        </>
      )}

      {customLines.length > 0 ? (
        <>
          <Text style={ev.sectionLabel}>Other items</Text>
          <View style={ev.list}>
            {customLines.map((line, index) => (
              <View key={line.key} style={[ev.listRow, index === 0 && ev.listRowFirst, ev.listRowActive]}>
                <View style={ev.flex}>
                  <Text style={ev.itemName} numberOfLines={2}>{line.name}</Text>
                  <Text style={ev.itemPrice}>₹{formatEventAmount(line.pricePaise)}</Text>
                </View>
                <Stepper quantity={line.quantity} label={line.name} disabled={locked} onChange={(next) => setQuantity(line.key, next)} />
              </View>
            ))}
          </View>
        </>
      ) : null}

      <Button label="Other item" icon={<Plus color={palette.tealInk} size={18} />} tone="secondary" onPress={() => setOtherOpen(true)} disabled={locked} />
      {otherOpen ? (
        <EventItemForm
          submitLabel="Add to bill"
          onCancel={() => setOtherOpen(false)}
          onSubmit={(name, pricePaise) => onCartChange([...cart, { key: `custom-${newEventId()}`, custom: true, name, pricePaise, quantity: 1 }])}
        />
      ) : null}
    </ScrollView>
  );
}

function Stepper({ quantity, label, disabled, onChange }: { quantity: number; label: string; disabled?: boolean; onChange: (quantity: number) => void }) {
  const ev = useEventStyles();
  const palette = usePalette();
  if (quantity <= 0) {
    return (
      <Pressable accessibilityLabel={`Add ${label}`} disabled={disabled} onPress={() => onChange(1)} style={ev.addButton}>
        <Plus size={20} color={palette.tealInk} strokeWidth={2} />
      </Pressable>
    );
  }
  return (
    <View style={ev.stepper}>
      <Pressable accessibilityLabel={`Remove one ${label}`} disabled={disabled} onPress={() => onChange(quantity - 1)} style={ev.stepButton} hitSlop={4}>
        <Minus size={18} color={palette.ink} strokeWidth={2} />
      </Pressable>
      <Text style={ev.stepQty} accessibilityLabel={`${quantity} ${label}`}>{quantity}</Text>
      <Pressable accessibilityLabel={`Add one ${label}`} disabled={disabled || quantity >= 999} onPress={() => onChange(quantity + 1)} style={ev.stepButton} hitSlop={4}>
        <Plus size={18} color={palette.ink} strokeWidth={2} />
      </Pressable>
    </View>
  );
}

export function EventBillBar({
  cart,
  busy,
  onClear,
  onSave,
  onSaveAndPrint,
}: {
  cart: EventCartLine[];
  busy: boolean;
  onClear: () => void;
  onSave: () => void;
  onSaveAndPrint: () => void;
}) {
  const ev = useEventStyles();
  const palette = usePalette();
  const keyboardVisible = useKeyboardVisible();
  const count = cart.reduce((total, line) => total + line.quantity, 0);
  const total = billTotalPaise(cart);
  const empty = count === 0;
  if (keyboardVisible) {
    return (
      <View style={ev.billBar}>
        <View style={ev.billBarTotalRow}>
          <Text style={[ev.amount, ev.flex]}>{count} item{count === 1 ? "" : "s"} · ₹{formatEventAmount(total)}</Text>
          <Button tone="secondary" label="Done editing" onPress={() => Keyboard.dismiss()} />
        </View>
      </View>
    );
  }
  return (
    <View style={ev.billBar}>
      <View style={ev.billBarTotalRow}>
        <View style={ev.flex}>
          <Text style={ev.billBarCount}>{empty ? "Tap items to start a bill" : `${count} item${count === 1 ? "" : "s"}`}</Text>
          <Text style={ev.billBarTotal}>₹{formatEventAmount(total)}</Text>
        </View>
        {!empty ? <Button label="Clear" tone="quiet" onPress={onClear} disabled={busy} /> : null}
      </View>
      {!empty ? <View style={ev.billBarButtons}>
        <Button label="Save" tone="secondary" onPress={onSave} disabled={empty} busy={busy} style={ev.half} accessibilityLabel="Save bill without printing" />
        <Button label="Save & Print" onPress={onSaveAndPrint} disabled={empty} busy={busy} style={ev.printButton} icon={<Printer color={palette.inverseText} size={18} />} />
      </View> : null}
    </View>
  );
}
