import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Mount, UiSchema } from "effect/ui"
import type { Html } from "effect/ui/html"
import { dragMount } from "../ui/uicontext/components/canvas/Drag.ts"
import type { DragPoint } from "../ui/uicontext/components/canvas/Drag.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"
import { SPACINGS } from "./Spacing.ts"
import type { Spacing, Zone } from "./Spacing.ts"

// A handle in each space of the selected flex frame: shown when the pointer is on it, dragged to
// make the space larger or smaller. The inspector has each as a number, so they are for the
// pointer alone.

export const SpacingPull = UiSchema.TaggedEnum({
	/** a space was pulled so far, in the stage's pixels */
	Pulled: {
		spacing: Schema.Literals(SPACINGS),
		phase: Schema.Literals(["start", "move", "end"]),
		dx: Schema.Finite,
		dy: Schema.Finite,
		alt: Schema.Boolean,
		shift: Schema.Boolean,
	},
	/** it was given up: nothing of it is kept */
	GaveUp: {},
})
export type SpacingPull = typeof SpacingPull.Type

const pullOf = (spacing: Spacing) =>
	dragMount(
		`Design.Spacing.${spacing}`,
		({ phase, dx, dy, alt, shift }: DragPoint): SpacingPull =>
			SpacingPull.Pulled({ spacing, phase, dx, dy, alt, shift }),
		{ givenUp: () => SpacingPull.GaveUp() },
	)

export const SPACING_PULLS = {
	gap: pullOf("gap"),
	top: pullOf("top"),
	right: pullOf("right"),
	bottom: pullOf("bottom"),
	left: pullOf("left"),
}

const WORDS = {
	gap: "Gap",
	top: "Top padding",
	right: "Right padding",
	bottom: "Bottom padding",
	left: "Left padding",
} as const

/** How long a handle is along its space, at most, and how deep it is, at least and at most. */
const LONG = 72
const THIN = 8
const DEEP = 24
/** A frame drawn smaller than this has no room for handles between those that size it. */
const ROOM = 64

export const SpacingHandles = <M>(
	h: Html.H<M>,
	options: {
		readonly zones: ReadonlyArray<Zone>
		/** where the frame lies on the stage; null while it has no handles */
		readonly frame: {
			readonly x: number
			readonly y: number
			readonly width: number
			readonly height: number
			readonly turn: number
		} | null
		readonly zoom: number
		/** the space being pulled, and what it is now */
		readonly pulling: { readonly spacing: Spacing; readonly value: number } | null
		readonly pulled: (pull: SpacingPull) => M
	},
) => {
	const { zones, frame, zoom, pulling } = options
	if (frame === null || zones.length === 0 || frame.width < ROOM || frame.height < ROOM) {
		return false
	}
	// the value is said once, though every gap changes with the one pulled
	const saying = pulling && zones.find((each) => each.spacing === pulling.spacing)?.key
	return h.div
		.key("spacing")
		.attrs({ "aria-hidden": "true", ...sx(styles.sheet) })
		.style({
			left: `${frame.x}px`,
			top: `${frame.y}px`,
			width: `${frame.width}px`,
			height: `${frame.height}px`,
			rotate: `${frame.turn}deg`,
		})
		.children(
			zones.map((zone) => {
				const deep = Math.min(DEEP, Math.max(THIN, (zone.across ? zone.width : zone.height) * zoom))
				const long = Math.min(LONG, (zone.across ? zone.height : zone.width) * zoom)
				const on = pulling?.spacing === zone.spacing
				const at = placeOf(zone, zoom, deep)
				return h.div
					.key(zone.key)
					.attrs({
						"data-handle": `spacing-${zone.spacing}`,
						title: WORDS[zone.spacing],
						...sx(styles.hit, zone.across ? styles.across : styles.down, on && styles.on),
					})
					.style({
						left: `${at.x}px`,
						top: `${at.y}px`,
						width: `${zone.across ? deep : long}px`,
						height: `${zone.across ? long : deep}px`,
					})
					.onMount(SPACING_PULLS[zone.spacing]().pipe(Mount.map(options.pulled)))
					.children(
						h.span.attrs(sx(styles.bar, zone.across ? styles.standing : styles.lying)),
						saying === zone.key &&
							pulling !== null &&
							h.span.attrs(sx(styles.value)).children(`${WORDS[zone.spacing]} ${pulling.value}`),
					)
			}),
		)
}

/** The middle of a handle: its space's own, and for an edge with no padding just inside it. */
const placeOf = (zone: Zone, zoom: number, deep: number) => {
	const x = (zone.x + zone.width / 2) * zoom
	const y = (zone.y + zone.height / 2) * zoom
	// clear of the handle on the edge itself, which sizes the frame
	const inside = (size: number) => Math.max(0, deep / 2 + CLEAR - (size * zoom) / 2)
	switch (zone.spacing) {
		case "gap":
			return { x, y }
		case "top":
			return { x, y: y + inside(zone.height) }
		case "bottom":
			return { x, y: y - inside(zone.height) }
		case "left":
			return { x: x + inside(zone.width), y }
		case "right":
			return { x: x - inside(zone.width), y }
	}
}
const CLEAR = 5

const styles = stylex.create({
	sheet: { position: "absolute", pointerEvents: "none" },
	hit: {
		position: "absolute",
		display: "grid",
		placeItems: "center",
		transform: "translate(-50%, -50%)",
		pointerEvents: "auto",
		touchAction: "none",
		opacity: { default: 0, ":hover": 1 },
	},
	on: { opacity: 1 },
	across: { cursor: "ew-resize" },
	down: { cursor: "ns-resize" },
	bar: {
		borderRadius: 999,
		backgroundColor: color.accent,
		// seen over any color a design has
		boxShadow: "0 0 0 1px #ffffff",
	},
	lying: { width: "min(24px, 100%)", height: 3 },
	standing: { width: 3, height: "min(24px, 100%)" },
	value: {
		position: "absolute",
		insetBlockStart: "calc(100% + 4px)",
		paddingInline: 6,
		paddingBlock: 2,
		borderRadius: 4,
		backgroundColor: color.accent,
		color: color.accentFg,
		fontSize: 11,
		lineHeight: 1.3,
		whiteSpace: "nowrap",
		pointerEvents: "none",
	},
})
