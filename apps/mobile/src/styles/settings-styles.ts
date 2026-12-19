import { createThemedStyles } from "./theme";

/** Restaurant identity, approval and update controls. */
export const useSettingsStyles = createThemedStyles((palette) => ({
  brandMark: {
    overflow: "hidden",
    // Logos are drawn for white paper, so the tile stays white in dark mode.
    backgroundColor: palette.paperWhite,
    borderWidth: 1,
    borderColor: palette.lineSubtle,
    alignItems: "center",
    justifyContent: "center"
  },
  brandMarkLogo: { width: "86%", height: "86%" },
  brandMarkInitials: { color: palette.paperAccent, fontWeight: "700", textAlign: "center" },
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
  smallButtonText: { flexShrink: 1, color: palette.tealInk, fontWeight: "700", fontSize: 14 },
  textButtonDanger: { color: palette.redInk, fontWeight: "700", fontSize: 14 },
  approvalBlock: { gap: 10, paddingTop: 12, borderTopWidth: 1, borderTopColor: palette.line },
  successText: { color: palette.successInk, fontSize: 13, lineHeight: 19 },
  updateStatusRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  updateHeadline: { flex: 1, color: palette.ink, fontSize: 15, lineHeight: 21, fontWeight: "500" },
  progressTrack: { height: 6, borderRadius: 3, backgroundColor: palette.lineSoft, overflow: "hidden" },
  progressFill: { height: 6, borderRadius: 3, backgroundColor: palette.teal },
  appearanceGroup: { gap: 6 },
  themeGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  themeCard: {
    flexGrow: 1,
    flexBasis: "45%",
    minWidth: 132,
    minHeight: 92,
    gap: 8,
    padding: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.lineStrong,
    backgroundColor: palette.paper
  },
  // Selected keeps the same size: a 2px ring drawn with padding taken off.
  themeCardSelected: { borderWidth: 2, padding: 8, borderColor: palette.teal, backgroundColor: palette.tealSoft },
  themeSwatch: { height: 44, flexDirection: "row", borderRadius: 8, overflow: "hidden", borderWidth: 1, borderColor: palette.line },
  themeSwatchHalf: { flex: 1, flexDirection: "row", alignItems: "flex-end", gap: 4, padding: 6 },
  themeSwatchBar: { position: "absolute", top: 0, left: 0, right: 0, height: 12 },
  themeSwatchDot: { width: 12, height: 12, borderRadius: 6 },
  themeNameRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 },
  themeName: { flexShrink: 1, color: palette.ink, fontSize: 15, fontWeight: "600" },
  themeNameSelected: { color: palette.tealInk, fontWeight: "700" },
}));
