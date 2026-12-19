import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { Pencil, Plus } from "lucide-react-native";
import { Pressable } from "../components/pressable";
import { Section } from "../components/ui-primitives";
import { usePalette } from "../styles/theme";
import { formatEventAmount } from "./event-format";
import { EventItemForm } from "./event-item-form";
import { EventSearch } from "./event-search";
import { useEventStyles } from "./event-styles";
import type { EventMenuItem } from "./event-types";

export function EventMenuScreen({
  menu,
  onAdd,
  onUpdate,
  onDelete,
  onDirtyChange,
}: {
  menu: EventMenuItem[];
  onAdd: (name: string, pricePaise: number) => Promise<unknown>;
  onUpdate: (id: string, patch: { name: string; pricePaise: number }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const ev = useEventStyles();
  const palette = usePalette();
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<EventMenuItem | null>(null);
  const query = search.trim().toLowerCase();
  const visibleMenu = query ? menu.filter((item) => item.name.toLowerCase().includes(query)) : menu;

  return (
    <ScrollView style={ev.screen} contentContainerStyle={ev.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
      <Section title="Add item" icon={Plus}>
        <EventItemForm
          menu={menu}
          submitLabel="Add to menu"
          onDirtyChange={onDirtyChange}
          onSubmit={async (name, pricePaise) => { await onAdd(name, pricePaise); setSearch(""); }}
        />
      </Section>
      <Text accessibilityRole="header" style={ev.sectionLabel}>{menu.length === 0 ? "Menu is empty" : `Menu · ${menu.length} item${menu.length === 1 ? "" : "s"}`}</Text>
      {menu.length > 8 || search ? <EventSearch label="Search menu" value={search} onChange={setSearch} placeholder="Find an item to edit" /> : null}
      {menu.length > 0 ? (
        <View style={ev.list}>
          {visibleMenu.length === 0 ? <View style={[ev.listRow, ev.listRowFirst]}><Text style={ev.muted}>No items match “{search}”.</Text></View> : null}
          {visibleMenu.map((item, index) => (
            <Pressable key={item.id} accessibilityLabel={`Edit ${item.name}`} onPress={() => setEditing(item)} style={[ev.listRow, index === 0 && ev.listRowFirst]}>
              <View style={ev.flex}>
                <Text style={ev.itemName} numberOfLines={2}>{item.name}</Text>
              </View>
              <Text style={ev.amount}>₹{formatEventAmount(item.pricePaise)}</Text>
              <Pencil size={17} color={palette.tealInk} />
            </Pressable>
          ))}
        </View>
      ) : (
        <Text style={[ev.muted, { paddingHorizontal: 4 }]}>Items you add here show up on the Bill tab. They stay on this phone until you delete them.</Text>
      )}
      {editing ? (
        <EventItemForm
          item={editing}
          menu={menu}
          submitLabel="Save changes"
          onCancel={() => setEditing(null)}
          onSubmit={async (name, pricePaise) => { await onUpdate(editing.id, { name, pricePaise }); setSearch(""); }}
          onDelete={() => onDelete(editing.id)}
        />
      ) : null}
    </ScrollView>
  );
}
