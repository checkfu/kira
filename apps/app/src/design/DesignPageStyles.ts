import * as stylex from "@stylexjs/stylex"
import { text } from "../text.stylex.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"

// How a design's page is laid out: its bars, its sides and the foot of its canvas.

export const styles = stylex.create({
	root: { display: "flex", minHeight: 0, flex: 1, height: "100%" },
	picker: { cursor: "pointer" },
	// the tools sit together, apart from the actions after them
	tools: { display: "flex", alignItems: "center", gap: 2, paddingInlineEnd: 8 },
	here: { display: "flex", alignItems: "center", gap: 4, marginInlineEnd: 8 },
	comments: {
		width: 280,
		flexShrink: 0,
		overflow: "auto",
		position: "relative",
		padding: 12,
		borderInlineStartWidth: 1,
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.line,
	},
	notice: { position: "absolute", insetBlockStart: 12, insetInlineStart: 12, insetInlineEnd: 12 },
	empty: {
		position: "absolute",
		inset: 0,
		display: "flex",
		flexDirection: "column",
		alignItems: "center",
		justifyContent: "center",
		gap: 12,
		color: color.muted,
		fontSize: text.base,
	},
	zoom: {
		position: "absolute",
		insetBlockEnd: 12,
		insetInlineEnd: 12,
		display: "flex",
		alignItems: "center",
		gap: 2,
		padding: 2,
		borderRadius: 8,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.panel,
		fontSize: text.base,
		color: color.muted,
	},
	zoomLabel: { minWidth: 48, textAlign: "center", fontVariantNumeric: "tabular-nums" },
})
