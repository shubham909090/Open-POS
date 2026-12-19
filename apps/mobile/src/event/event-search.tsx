import { TextInput, View } from "react-native";
import { Search, X } from "lucide-react-native";
import { Pressable } from "../components/pressable";
import { useInputColors, usePalette } from "../styles/theme";
import { useEventStyles } from "./event-styles";

export function EventSearch({ label, value, placeholder, onChange }: {
  label: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  const ev = useEventStyles();
  const palette = usePalette();
  const inputColors = useInputColors();
  return (
    <View style={ev.search}>
      <Search size={18} color={palette.tealInk} />
      <TextInput
        accessibilityLabel={label}
        {...inputColors}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        autoCapitalize="none"
        autoCorrect={false}
        style={ev.searchInput}
        returnKeyType="search"
      />
      {value ? (
        <Pressable accessibilityLabel="Clear search" onPress={() => onChange("")} style={ev.iconButton}>
          <X size={18} color={palette.muted} />
        </Pressable>
      ) : null}
    </View>
  );
}
