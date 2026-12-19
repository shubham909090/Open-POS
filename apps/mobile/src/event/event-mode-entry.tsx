import { Text, View } from "react-native";
import { ChevronRight, Printer } from "lucide-react-native";
import { Pressable } from "../components/pressable";
import { usePalette } from "../styles/theme";
import { useEventStyles } from "./event-styles";

/** A short path to offline billing, even when the phone has never been paired. */
export function EventModeEntryCard({ onStart, disabled }: { onStart: () => void; disabled?: boolean }) {
  const ev = useEventStyles();
  const palette = usePalette();
  return (
    <Pressable style={[ev.entry, disabled && { opacity: 0.55 }]} disabled={disabled} onPress={onStart} accessibilityLabel="Start event mode" accessibilityHint="Bill and print over Bluetooth without the hub">
      <View style={ev.entryIcon}><Printer size={21} color={palette.greenBold} /></View>
      <View style={ev.flex}>
        <Text style={ev.itemName}>Start event mode</Text>
        <Text style={ev.small}>Bill offline with a Bluetooth printer.</Text>
      </View>
      <ChevronRight size={20} color={palette.muted} />
    </Pressable>
  );
}
