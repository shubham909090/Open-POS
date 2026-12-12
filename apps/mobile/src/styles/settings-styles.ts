import { StyleSheet } from "react-native";

import { palette } from "./app-style-tokens";

/** Restaurant identity, approval and update controls. */
export const settingsStyles = StyleSheet.create({
  brandMark: {
    overflow: "hidden",
    backgroundColor: palette.white,
    borderWidth: 1,
    borderColor: palette.lineSubtle,
    alignItems: "center",
    justifyContent: "center"
  },
  brandMarkLogo: { width: "86%", height: "86%" },
  brandMarkInitials: { color: palette.teal, fontWeight: "700", textAlign: "center" },
  version: { maxWidth: "50%", color: palette.muted, fontSize: 13, fontVariant: ["tabular-nums"], textAlign: "right" },
  shortcutName: { color: palette.ink, fontSize: 15, fontWeight: "700" },
  brandIconRow: { flexDirection: "row", alignItems: "center", gap: 16 },
  brandIconActions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  brandIconControls: { flex: 1, alignItems: "flex-start", gap: 6 },
  brandEditorRow: { flexDirection: "row", alignItems: "center", gap: 16 },
  brandEditorActions: { flex: 1, minWidth: 0, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  brandAction: { flexGrow: 1, flexBasis: 86, paddingHorizontal: 6 },
  removeLogoButton: { borderColor: palette.redLine, backgroundColor: palette.redSoft },
  smallButton: {
    minHeight: 46,
    flexDirection: "row",
    gap: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: palette.lineStrong,
    backgroundColor: palette.paper,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center"
  },
  smallButtonText: { flexShrink: 1, color: palette.teal, fontWeight: "700", fontSize: 14 },
  textButtonDanger: { color: palette.red, fontWeight: "700", fontSize: 14 },
  approvalBlock: { gap: 10, paddingTop: 12, borderTopWidth: 1, borderTopColor: palette.line },
  successText: { color: palette.success, fontSize: 13, lineHeight: 19 },
  updateStatusRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  updateHeadline: { flex: 1, color: palette.ink, fontSize: 15, lineHeight: 21, fontWeight: "500" },
  progressTrack: { height: 6, borderRadius: 3, backgroundColor: palette.lineSoft, overflow: "hidden" },
  progressFill: { height: 6, borderRadius: 3, backgroundColor: palette.teal },
});
