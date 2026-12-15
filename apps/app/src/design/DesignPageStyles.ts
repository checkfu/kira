import * as stylex from "@stylexjs/stylex"
import { text } from "../text.stylex.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"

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
	// the tools sit together, apart from the actions after them
	// a phone's bar has no room for them beside the file's name, and with the sides put away
	// there is nowhere to style what they add: a phone looks, presents and comments
	// the tools float at the bottom of the canvas, in the middle; a phone has no room beside its zoom
	// and draws with a finger on what is there
	tools: {
		position: "absolute",
		insetBlockEnd: 12,
		insetInlineStart: "50%",
		transform: "translateX(-50%)",
		display: { default: "flex", [NARROW]: "none" },
	},
	here: { display: "flex", alignItems: "center", gap: 4, marginInlineEnd: 8 },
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
	// the area that menu opens over on the canvas: the stage fills it
	around: { display: "flex", flex: 1, minWidth: 0, minHeight: 0 },
	hint: {
		position: "absolute",
		// above the tools, which float in the middle of the canvas's foot: beside them a line
		// of any length ran under the bar and was cut off
		insetBlockEnd: { default: 64, [NARROW]: 72 },
		insetInlineStart: 12,
		insetInlineEnd: { default: "auto", [NARROW]: 12 },
		maxWidth: { default: "calc(100% - 24px)", [NARROW]: "none" },
		margin: 0,
		paddingBlock: 6,
		paddingInline: 10,
		borderRadius: 8,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.panel,
		fontSize: text.base,
		color: color.muted,
		pointerEvents: "none",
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
		// its words lie over the canvas and are not in its way: a press there is the canvas's,
		// so a shape is dragged out on an empty page as on any other
		pointerEvents: "none",
	},
	// what the empty page offers is pressed as ever
	emptyAction: { pointerEvents: "auto" },
	// the canvas kit's zoom, in the stage's corner
	zoom: { position: "absolute", insetBlockEnd: 12, insetInlineEnd: 12 },
})
