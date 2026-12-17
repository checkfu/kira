import * as stylex from "@stylexjs/stylex"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"

// How the inspector's sections and fields are laid out: shared by the files that draw them.

/** Below this the page is a phone's: the canvas alone, its sides put away. */
const NARROW = "@media (max-width: 639px)"

export const styles = stylex.create({
	/** a choice showing what the layer is drawn with, nothing being stored: greyed as a hint is */
	drawn: { color: color.muted },
	// one row of the instance's changes: the part's name, then what it holds there
	part: { color: color.fg, fontSize: font.base, overflow: "hidden", textOverflow: "ellipsis" },
	holds: { color: color.muted, fontSize: font.base, overflow: "hidden", textOverflow: "ellipsis" },
	// a phone has no room for it beside the canvas: the canvas is what is shown there
	root: {
		width: 280,
		flexShrink: 0,
		display: { default: "flex", [NARROW]: "none" },
		flexDirection: "column",
		overflow: "auto",
		// what it hides off to the side, such as a picker's file input, scrolls and clips with it
		position: "relative",
		borderInlineStartWidth: 1,
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.line,
	},
	group: {
		display: "flex",
		flexDirection: "column",
		gap: 8,
		padding: 12,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
	},
	heading: { margin: 0, fontSize: font.base, fontWeight: 500, color: color.fg },
	// a section's heading with its add button at the end, as the Pages heading has
	headed: { display: "flex", alignItems: "center", justifyContent: "space-between", minHeight: 28 },
	// a field beside a captioned select lines up with the select, not with its caption
	grid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, alignItems: "end" },
	// a row of small buttons, each a picture of what it does
	icons: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 2 },
	quad: { display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 4 },
	triple: { display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 4 },
	pair: { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 4 },
	field: {
		display: "flex",
		flexDirection: "column",
		gap: 4,
		minWidth: 0,
		fontSize: font.base,
		color: color.muted,
	},
	wide: { gridColumn: "1 / -1" },
	// a field over the sides, and beside it the button that splits it into one for each side
	sides: { display: "flex", alignItems: "flex-end", gap: 4 },
	grow: { flexGrow: 1, minWidth: 0 },
	split: { backgroundColor: color.selected, color: color.fg },
	sidesHead: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 },
	actions: { display: "flex", flexWrap: "wrap", gap: 4 },
	scrub: { cursor: "ew-resize", userSelect: "none", touchAction: "none", alignSelf: "flex-start" },
	none: { margin: 0, padding: 12, fontSize: font.base, color: color.muted, lineHeight: 1.5 },
	control: {
		width: "100%",
		minWidth: 0,
		boxSizing: "border-box",
		fontSize: font.base,
		fontVariantNumeric: "tabular-nums",
	},
	// an axis's sizing: its letter at the start, the segments filling the rest of the row
	// a caption dragged to scrub, on its value's line inside the frame
	inFrame: { alignSelf: "center" },
	// a field's frame: its caption, its value and its unit in one line at the panel's one size
	frame: { fontSize: font.base },
	// the button that opens the folded limits: at the start, as quiet as a caption
	more: { color: color.muted, paddingInline: 4 },
	tinted: { display: "flex", alignItems: "center", gap: 6 },
	swatch: {
		width: 24,
		height: 24,
		flexShrink: 0,
		padding: 0,
		borderRadius: 6,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		cursor: "pointer",
	},
	shade: (backgroundColor: string) => ({ backgroundColor }),
	// a field stacks its parts; a font's row puts its remove button beside its name
	fontRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
	// a carried font's name, written in that font
	inFont: (fontFamily: string) => ({ fontFamily }),
	picker: { cursor: "pointer" },
	// the swatch of a gradient or a picture: itself, drawn small
	painted: (backgroundImage: string) => ({
		backgroundImage,
		backgroundSize: "cover",
		backgroundPosition: "center",
	}),
	// a list whose rows are carried by the grip at their start
	stack: {
		listStyle: "none",
		margin: 0,
		padding: 0,
		display: "flex",
		flexDirection: "column",
		gap: 6,
	},
	stacked: { display: "flex", flexDirection: "column", gap: 8, borderRadius: 6 },
	grip: {
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		width: 14,
		height: 24,
		padding: 0,
		borderWidth: 0,
		borderRadius: 4,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: color.muted,
		cursor: "grab",
		touchAction: "none",
	},
	faded: { opacity: 0.5 },
	toStart: { alignSelf: "flex-start" },
	// a gradient along a bar, with room at each end for half a knob
	bar: {
		position: "relative",
		height: 20,
		marginInline: 6,
		borderRadius: 6,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		cursor: "copy",
		touchAction: "none",
	},
	knob: {
		position: "absolute",
		insetBlock: -3,
		width: 10,
		padding: 0,
		transform: "translateX(-50%)",
		borderRadius: 4,
		borderWidth: 2,
		borderStyle: "solid",
		borderColor: color.panel,
		backgroundColor: color.muted,
		boxShadow: "0 0 0 1px rgba(0, 0, 0, 0.35)",
		cursor: "ew-resize",
		touchAction: "none",
	},
	knobOn: { backgroundColor: color.accent },
	// where a stop is, a number beside its color
	place: { width: 64, flexShrink: 0 },
	// what a row is, in words, where a value would be
	worded: {
		flexGrow: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontSize: font.base,
		color: color.fg,
	},
})
