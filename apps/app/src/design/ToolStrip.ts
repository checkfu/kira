import type { Html } from "effect/ui/html"
import type { View } from "effect/ui"
import * as stylex from "@stylexjs/stylex"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"
import { ToolButton } from "../ui/uicontext/components/whiteboard/Toolbar.ts"
import type { ToolButtonOptions } from "../ui/uicontext/components/whiteboard/Toolbar.ts"
import { CONTROL_TAGS, FIRST_CONTROLS } from "@kira/board/Control"
import type { ControlTag } from "@kira/board/Control"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"
import { chrome } from "../ui/uicontext/components/whiteboard/chrome.ts"
import type { Shape } from "./Mode.ts"

// The design's tools, in one strip between the lists and the canvas: the pointer, then what draws,
// in the order people know. Every tool is always there, whatever is picked, so none moves under
// the pointer. The canvas keeps its whole foot.

/** Below this the page is a phone's, which looks and comments: it has no tools. */
const NARROW = "@media (max-width: 639px)"

const styles = stylex.create({
	strip: {
		display: { default: "flex", [NARROW]: "none" },
		flexDirection: "column",
		alignItems: "center",
		gap: 2,
		flexShrink: 0,
		width: { default: 44, "@media (pointer: coarse)": 52 },
		boxSizing: "border-box",
		paddingBlock: 8,
		overflowY: "auto",
		overflowX: "hidden",
		scrollbarWidth: "none",
		borderInlineEndWidth: 1,
		borderInlineEndStyle: "solid",
		borderInlineEndColor: color.line,
		backgroundColor: color.panel,
	},
	held: { display: "flex", borderRadius: 6 },
	rule: {
		flexShrink: 0,
		width: 20,
		height: 1,
		marginBlock: 4,
		backgroundColor: color.line,
	},
})

/** What a press of the strip's tools is about: the tool in hand is one of these. */
type InHand = "move" | "pan" | "comment" | "pen" | Shape

const isControlTag = (tool: string): tool is ControlTag => CONTROL_TAGS.some((tag) => tag === tool)

export const ToolStrip = <M>(
	h: Html.H<M>,
	options: {
		readonly inHand: InHand
		/** the picture tool: a file field with a tool's look, which is the page's to read */
		readonly picture: View.Input<M, never>
		readonly to: {
			readonly move: () => M
			readonly pan: () => M
			readonly comment: () => M
			readonly pen: () => M
			readonly shape: (shape: Shape) => M
		}
	},
) => {
	const { inHand, to } = options
	const tool = (
		key: InHand,
		label: string,
		icon: ToolButtonOptions<M>["icon"],
		keys: ReadonlyArray<string>,
		message: M,
	) => ToolButton(h, { key, label, icon, keys, keysInName: false, on: inHand === key, message })
	return h.div
		.attrs({
			role: "toolbar",
			"aria-label": "Tools",
			"aria-orientation": "vertical",
			...sx(styles.strip),
		})
		.children(
			tool("move", "Move", "select", ["v"], to.move()),
			tool("pan", "Pan", "hand", ["h"], to.pan()),
			tool("comment", "Comment", "comment", ["c"], to.comment()),
			h.span.key("adds").attrs({ "aria-hidden": "true", ...sx(styles.rule) }),
			tool("frame", "Add frame", "frame", ["f", "a"], to.shape("frame")),
			tool("box", "Add rectangle", "rect", ["r"], to.shape("box")),
			tool("ellipse", "Add ellipse", "ellipse", ["o"], to.shape("ellipse")),
			options.picture,
			tool("shader", "Add shader", "sparkle", ["s"], to.shape("shader")),
			// one entry for them all: each is a kind of the same thing, and a strip of them would be long
			h.span
				.key("control")
				.attrs(sx(styles.held, isControlTag(inHand) && chrome.iconOn))
				.children(
					Menu(h, {
						key: "add-control",
						props: {
							label: "Add control",
							hint: "Add control",
							iconOnly: true,
							icon: "sliders",
							emphasis: "ghost",
							align: "start",
							entries: CONTROL_TAGS.map((tag) => ({
								_tag: "Item" as const,
								value: tag,
								label: FIRST_CONTROLS[tag].name,
							})),
						},
						onEmit: only({
							RequestedPick: ({ value }) => (isControlTag(value) ? to.shape(value) : undefined),
						}),
					}),
				),
			tool("pen", "Pen", "pen", ["p"], to.pen()),
			tool("text", "Add text", "text", ["t"], to.shape("text")),
		)
}
