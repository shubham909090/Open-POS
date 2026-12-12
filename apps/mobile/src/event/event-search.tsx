import { TextInput, View } from "react-native";
import { Search, X } from "lucide-react-native";
import { Pressable } from "../components/pressable";
import { palette } from "../styles/app-style-tokens";
import { ev } from "./event-styles";

export function EventSearch({ label, value, placeholder, onChange }: {
  label: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  return (
    <View style={ev.search}>
      <Search size={18} color={palette.teal} />
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={palette.muted}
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
