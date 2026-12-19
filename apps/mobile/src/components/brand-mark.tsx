import { useState } from "react";
import { Image, Text, View } from "react-native";
import type { RestaurantBranding } from "@gaurav-pos/shared";

import { useSettingsStyles } from "../styles/settings-styles";

export const DEFAULT_BRAND_NAME = "Restaurant";
// Give wide wordmarks room without pushing the header actions off screen.
const MAX_LOGO_ASPECT = 1.8;

export function brandDisplayName(branding: RestaurantBranding | null): string {
  return branding?.restaurantName.trim() || DEFAULT_BRAND_NAME;
}

export function brandInitials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0] ?? "").join("").toLocaleUpperCase();
}

/** Keep logos uncropped. The restaurant name supplies a mark when its image is absent or unreadable. */
export function BrandMark({ branding, size = 36, previewUri, previewName }: { branding: RestaurantBranding | null; size?: number; previewUri?: string | null; previewName?: string }) {
  const s = useSettingsStyles();
  // A preview belongs to the current draft. Never put the saved image back after a removal.
  const icon = previewUri === undefined ? branding?.iconImageDataUrl : null;
  const logo = previewUri === undefined ? branding?.logoImageDataUrl : previewUri;
  const [failedIcon, setFailedIcon] = useState<string | null>(null);
  const [failedLogo, setFailedLogo] = useState<string | null>(null);
  const [measurement, setMeasurement] = useState<{ uri: string; aspect: number } | null>(null);
  const useIcon = Boolean(icon && icon !== failedIcon);
  const logoUri = useIcon ? icon : logo !== failedLogo && logo !== failedIcon ? logo : null;
  const aspect = measurement && measurement.uri === logoUri ? measurement.aspect : 1;
  const width = Math.round(size * Math.min(MAX_LOGO_ASPECT, Math.max(1, aspect)));
  const name = previewName === undefined ? brandDisplayName(branding) : previewName.trim() || DEFAULT_BRAND_NAME;
  return (
    <View style={[s.brandMark, { width, height: size, borderRadius: Math.round(size * 0.24) }]}>
      {logoUri ? (
        <Image
          key={useIcon ? "icon" : "logo"}
          source={{ uri: logoUri }}
          style={s.brandMarkLogo}
          resizeMode="contain"
          onLoad={(event) => {
            const image = event.nativeEvent.source;
            if (image?.width > 0 && image.height > 0) setMeasurement({ uri: logoUri, aspect: image.width / image.height });
          }}
          onError={() => useIcon ? setFailedIcon(logoUri) : setFailedLogo(logoUri)}
          accessibilityIgnoresInvertColors
          accessible={false}
        />
      ) : (
        <Text style={[s.brandMarkInitials, { fontSize: Math.round(size * 0.4) }]} numberOfLines={1} adjustsFontSizeToFit accessible={false}>{brandInitials(name)}</Text>
      )}
    </View>
  );
}
