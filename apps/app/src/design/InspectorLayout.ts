import * as stylex from "@stylexjs/stylex"
import type { Html } from "effect/ui/html"
import { SegmentedControl } from "../ui/uicontext/components/SegmentedControl.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"
import { laysOut } from "./Flow.ts"
import { styles } from "./InspectorStyles.ts"
import type { Layer } from "./StageTypes.ts"

// How a frame lays out what is in it, in the inspector: freely, as a flex row or column, or as a
// grid. A flex frame's line-up is one square of nine, for the two ways at once, whichever of them
// is along its direction.

type Styles = Readonly<Record<string, string>>

/** The ways a frame holds its layers. */
export const LAYOUTS = ["freeform", "flex", "grid"] as const
export type Layout = (typeof LAYOUTS)[number]

const LAYOUT_WORDS = { freeform: "Freeform", flex: "Flex", grid: "Grid" } as const
const LAYOUT_SAYS = {
	freeform: "Each layer stays where you put it.",
	flex: "Lays its layers out in a row or a column.",
	grid: "Lays its layers out in columns and rows.",
} as const

export const layoutKind = (own: Styles): Layout =>
	!laysOut(own) ? "freeform" : (own["display"] ?? "").endsWith("grid") ? "grid" : "flex"

/** What the square of nine is for, said when it is pointed at. */
export const LINE_UP_SAYS = "Where the layers inside it line up, across and down at once."

const ENDS: ReadonlyArray<string> = ["flex-start", "center", "flex-end"]
const ACROSS = ["left", "center", "right"] as const
const DOWN = ["Top", "Middle", "Bottom"] as const

const isColumn = (own: Styles) => (own["flex-direction"] ?? "row").startsWith("column")
const isReversed = (own: Styles) => (own["flex-direction"] ?? "").endsWith("-reverse")

/** Which of its three ends a value is: the start when it is not said, none for another value. */
const endOf = (value: string | undefined, fallback: number): number | null => {
	const said = (value ?? "").replace(/^(start|end)$/u, "flex-$1")
	const at = ENDS.indexOf(said)
	return said === "" || said === "normal" ? fallback : at === -1 ? null : at
}

/** Each of a line's three places from the other end, for a direction that runs backwards. */
const turned = (at: number, back: boolean) => (back ? 2 - at : at)

/**
 * Where a flex frame's layers line up: how far across and down, each from 0 to 2. Null along a way
 * that is spread out or stretched, which no one place says.
 */
export const cellOf = (own: Styles): { readonly x: number | null; readonly y: number | null } => {
	const along = endOf(own["justify-content"], 0)
	const main = along === null ? null : turned(along, isReversed(own))
	const cross = endOf(own["align-items"], -1)
	const aligned = cross === -1 ? null : cross
	return isColumn(own) ? { x: aligned, y: main } : { x: main, y: aligned }
}

/** Whether a frame spreads its layers from end to end, the room between them shared out. */
const isSpaced = (own: Styles): boolean => own["justify-content"] === "space-between"

/**
 * The line-up one square stands for, in the frame's own direction. Layers spread out along it have
 * no one end to be at: a square lines them up across it alone, until the spreading is turned off.
 */
export const cellStyles = (
	own: Styles,
	x: number,
	y: number,
): ReadonlyArray<readonly [string, string]> => {
	const [main, cross] = isColumn(own) ? [y, x] : [x, y]
	const lined = ["align-items", ENDS[cross] ?? "flex-start"] as const
	return isSpaced(own)
		? [lined]
		: [["justify-content", ENDS[turned(main, isReversed(own))] ?? "flex-start"], lined]
}

/** Whether a frame hides what runs over its edge. */
export const clips = (own: Styles): boolean =>
	own["overflow-x"] === "hidden" && own["overflow-y"] === "hidden"

export const LayoutChoice = <M>(
	h: Html.H<M>,
	options: {
		readonly layer: Layer
		readonly locked: boolean
		readonly picked: (layout: Layout) => M
	},
) =>
	h.div.attrs(sx(styles.wide)).children(
		SegmentedControl(h, {
			key: `${options.layer.id}:layout`,
			label: "Layout type",
			size: "sm",
			fullWidth: true,
			disabled: options.locked,
			value: layoutKind(options.layer.styles),
			options: LAYOUTS.map((value) => ({
				value,
				label: LAYOUT_WORDS[value],
				title: LAYOUT_SAYS[value],
			})),
			onChange: (value) => options.picked(LAYOUTS.find((each) => each === value) ?? "freeform"),
		}),
	)

export const FlexBlock = <M>(
	h: Html.H<M>,
	options: {
		readonly layer: Layer
		readonly locked: boolean
		readonly dressed: (styles: ReadonlyArray<readonly [string, string]>) => M
	},
) => {
	const { layer, locked, dressed } = options
	const own = layer.styles
	const cell = cellOf(own)
	const spaced = isSpaced(own)
	return h.div.attrs(sx(styles.wide, look.block)).children(
		h.div
			.attrs({
				role: "group",
				"aria-label": "Line up its layers",
				title: LINE_UP_SAYS,
				...sx(look.grid),
			})
			.children(
				DOWN.flatMap((down, y) =>
					ACROSS.map((across, x) => {
						// spread out along its direction, the whole line of squares is the one picked
						const on = (cell.x === x || cell.x === null) && (cell.y === y || cell.y === null)
						const only = on && cell.x !== null && cell.y !== null
						return h.button
							.key(`${x}:${y}`)
							.attrs({
								type: "button",
								"aria-label": `${down} ${across}`,
								"aria-pressed": only ? "true" : "false",
								title: `${down} ${across}`,
								disabled: locked ? "" : undefined,
								...sx(look.cell, on && look.on),
							})
							.on("click", dressed(cellStyles(own, x, y)))
							.children(h.span.attrs(sx(look.dot)))
					}),
				),
			),
		h.div.attrs(sx(look.side)).children(
			SegmentedControl(h, {
				key: `${layer.id}:direction`,
				label: "Direction",
				size: "sm",
				fullWidth: true,
				disabled: locked,
				value: isColumn(own) ? "column" : "row",
				options: [
					{ value: "column", label: "↓", title: "Column: one under another" },
					{ value: "row", label: "→", title: "Row: side by side" },
				],
				onChange: (value) => dressed([["flex-direction", value]]),
			}),
			Switch(h, {
				key: `${layer.id}:wrap`,
				checked: own["flex-wrap"] === "wrap" || own["flex-wrap"] === "wrap-reverse",
				disabled: locked,
				size: "sm",
				label: "Wrap",
				onToggle: (on) => dressed([["flex-wrap", on ? "wrap" : ""]]),
			}),
			Switch(h, {
				key: `${layer.id}:space-between`,
				checked: spaced,
				disabled: locked,
				size: "sm",
				label: "Space between",
				onToggle: (on) => dressed([["justify-content", on ? "space-between" : "flex-start"]]),
			}),
		),
	)
}

const look = stylex.create({
	block: { display: "flex", gap: 12, alignItems: "flex-start" },
	grid: {
		display: "grid",
		gridTemplateColumns: "repeat(3, 26px)",
		gridTemplateRows: "repeat(3, 26px)",
		flexShrink: 0,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 6,
		overflow: "hidden",
	},
	cell: {
		display: "grid",
		placeItems: "center",
		padding: 0,
		borderWidth: 0,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: color.faint,
		outlineOffset: -2,
		cursor: { default: "pointer", ":disabled": "default" },
	},
	on: { backgroundColor: color.selected, color: color.fg },
	dot: { width: 5, height: 5, borderRadius: 999, backgroundColor: "currentColor" },
	side: { display: "flex", flexDirection: "column", gap: 8, flexGrow: 1, minWidth: 0 },
})
