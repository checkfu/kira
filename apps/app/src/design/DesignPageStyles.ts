import * as stylex from "@stylexjs/stylex"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"

// How a design's page is laid out: its bars, its sides and the foot of its canvas.

/** Below this the page is a phone's: the canvas alone, its sides put away. */
const NARROW = "@media (max-width: 639px)"

export const styles = stylex.create({
	root: { display: "flex", minHeight: 0, flex: 1, height: "100%", position: "relative" },
	picker: { cursor: "pointer" },
	// the picture tool with no layer to put one in: in its place, and plainly off
	// what only a phone says, and what only a wider screen offers
	phoneOnly: { display: { default: "none", [NARROW]: "block" } },
	wideOnly: { display: { default: "contents", [NARROW]: "none" } },
	// a paragraph that is one line of words (its keys inline in it), on a wide screen only: `contents`
	// would break its words and keys into separate rows of the column it sits in
	wideText: { display: { default: "block", [NARROW]: "none" } },
	here: { display: "flex", alignItems: "center", gap: 4, marginInlineEnd: 8 },
	// someone else here, pressed to follow them
	person: {
		display: "grid",
		placeItems: "center",
		padding: 2,
		borderWidth: 0,
		borderRadius: "50%",
		backgroundColor: "transparent",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	// the selected layer's own buttons, in the bar as if they stood there themselves
	layerTools: { display: { default: "contents", [NARROW]: "none" } },
	// beside the canvas; on a phone over it, edge to edge, until Comments is pressed again
	comments: {
		width: { default: 280, [NARROW]: "auto" },
		flexShrink: 0,
		overflow: "auto",
		position: { default: "relative", [NARROW]: "absolute" },
		inset: { default: "auto", [NARROW]: 0 },
		zIndex: { default: "auto", [NARROW]: 2 },
		backgroundColor: { default: "transparent", [NARROW]: color.panel },
		padding: 12,
		borderInlineStartWidth: 1,
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.line,
	},
	// what the tool in hand does, at the foot of the canvas, clear of the zoom: beside it while
	// there is room, and on a phone above it, as wide as the canvas
	// the list of layers and the canvas share one right-click menu: they stand in the page's row as if
	// nothing held them
	both: { display: "contents" },
	// the sidebar's column around the design's side: it fills the column, so the versions stay at its foot
	column: { flexGrow: 1, minHeight: 0 },
	// the area that menu opens over on the canvas: the stage fills it
	around: { position: "relative", display: "flex", flex: 1, minWidth: 0, minHeight: 0 },
	hint: {
		position: "absolute",
		// clear of the zoom: beside it while there is room, on a phone above it
		insetBlockEnd: { default: 12, [NARROW]: 72 },
		insetInlineStart: 12,
		insetInlineEnd: { default: "auto", [NARROW]: 12 },
		maxWidth: { default: "calc(100% - 220px)", [NARROW]: "none" },
		margin: 0,
		paddingBlock: 6,
		paddingInline: 10,
		borderRadius: 8,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.panel,
		fontSize: font.base,
		color: color.muted,
		pointerEvents: "none",
	},
	// on a ground of its own: what is drawn and its labels are under it
	notice: {
		position: "absolute",
		insetBlockStart: 12,
		insetInlineStart: 12,
		width: "fit-content",
		maxWidth: "calc(100% - 24px)",
		paddingBlock: 6,
		paddingInline: 10,
		borderRadius: 8,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.panel,
	},
	// a line of what to do on an empty page: quiet, and as wide as a sentence is read
	emptyHint: {
		margin: 0,
		maxWidth: 380,
		textAlign: "center",
		lineHeight: 1.5,
		textWrap: "balance",
	},
	empty: {
		position: "absolute",
		inset: 0,
		display: "flex",
		flexDirection: "column",
		alignItems: "center",
		justifyContent: "center",
		gap: 12,
		color: color.muted,
		fontSize: font.base,
		// its words lie over the canvas and are not in its way: a press there is the canvas's,
		// so a shape is dragged out on an empty page as on any other
		pointerEvents: "none",
	},
	// what the empty page offers is pressed as ever
	emptyAction: { pointerEvents: "auto" },
	// a new comment's box, beside the place it is about, and the dot that marks the place
	commentBox: { position: "absolute", zIndex: 3 },
	commentDot: {
		position: "absolute",
		zIndex: 3,
		width: 12,
		height: 12,
		transform: "translate(-50%, -50%)",
		borderRadius: "6px 6px 6px 1px",
		backgroundColor: color.accent,
		pointerEvents: "none",
	},
	// the canvas kit's zoom, in the stage's corner
	zoom: { position: "absolute", insetBlockEnd: 12, insetInlineEnd: 12 },
	// the corner's zoom where the right panel has the zoom: a phone, with the panel put away
	zoomOnPhone: { display: { default: "none", [NARROW]: "block" } },
})
