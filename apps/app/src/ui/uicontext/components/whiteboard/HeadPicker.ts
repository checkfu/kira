import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Schema } from "effect"
import * as stylex from "@stylexjs/stylex"
import { headedLine } from "../canvas/Heads.ts"
import { ArrowHead } from "../canvas/Scene.ts"
import { routePath } from "../canvas/Sketch.ts"
import { Popover, PopoverTrigger } from "../Popover.ts"
import { sx } from "../Sx.ts"
import { space } from "../tokens.stylex.ts"
import { chrome } from "./chrome.ts"

// HeadPicker: what one end of an arrow has now, and behind it every head it can have. Each is drawn
// as the board draws it. Picking one puts it on and closes the list.

const HEADS: ReadonlyArray<readonly [ArrowHead, string]> = [
	["none", "None"],
	["arrow", "Arrow"],
	["triangle", "Triangle"],
	["triangle-outline", "Triangle (outline)"],
	["dot", "Circle"],
	["circle-outline", "Circle (outline)"],
	["diamond", "Diamond"],
	["diamond-outline", "Diamond (outline)"],
	["bar", "Bar"],
]
/** How many of one thing go with another, for a diagram of tables. */
const COUNTS: ReadonlyArray<readonly [ArrowHead, string]> = [
	["one", "One"],
	["many", "Many"],
	["one-or-many", "One or many"],
	["exactly-one", "Exactly one"],
	["zero-or-one", "Zero or one"],
	["zero-or-many", "Zero or many"],
]
const nameOf = (head: ArrowHead) =>
	[...HEADS, ...COUNTS].find(([each]) => each === head)?.[1] ?? head

const HeadPickerMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	Toggled: { open: Schema.Boolean },
	Picked: { head: ArrowHead },
})

export const HeadPickerEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	PickedHead: { head: ArrowHead },
})

const styles = stylex.create({
	body: { display: "grid", gap: space.md, padding: space.sm },
	part: { display: "grid", gap: space.sm },
	grid: { display: "grid", gridTemplateColumns: "repeat(5, max-content)", gap: space.xxs },
})

/** A short line with the head at its end, or at its start. */
const HeadIcon = <M>(h: Html.H<M>, head: ArrowHead, end: "start" | "end") => {
	const line = {
		id: "",
		kind: "arrow",
		name: "",
		parent: null,
		x: 2,
		y: 12,
		w: 20,
		h: 0,
		startHead: end === "start" ? head : "none",
		endHead: end === "end" ? head : "none",
	} as const
	const { heads, ink } = headedLine(line, { x: 2, y: 12 }, { x: 22, y: 12 }, undefined, 1.5)
	return h.svg
		.attrs({
			width: "20",
			height: "20",
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.5",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
		})
		.children(
			h.path.attrs({ d: routePath(ink.a, ink.b, ink.route, ink.via).d }),
			heads.map((each, i) =>
				h.path.key(`head-${i}`).attrs({ d: each.d, fill: each.filled ? "currentColor" : "none" }),
			),
		)
}

export const HeadPicker = /* @__PURE__ */ Html.component({
	name: "HeadPicker",
	props: Schema.Struct({
		/** which end of the arrow */
		end: Schema.Literals(["start", "end"]),
		value: ArrowHead,
	}),
	model: Schema.Struct({ open: Schema.Boolean }),
	message: HeadPickerMessage,
	events: HeadPickerEvents,
	restore: false,
}).make({
	init: () => ({ open: false }),
	update: ($, message) =>
		HeadPickerMessage.match(message, {
			Toggled: ({ open }) => $.evolve({ open }),
			Picked: ({ head }) => $.evolve({ open: false }).emit(HeadPickerEvents.PickedHead({ head })),
		}),
	view: (h, m) => {
		const { end, value } = h.props
		const id = h.id("heads")
		const label = end === "start" ? "Start" : "End"
		const part = (title: string, heads: typeof HEADS) =>
			h.div
				.key(title)
				.attrs({ role: "group", "aria-label": title, ...sx(styles.part) })
				.children(
					h.p.attrs({ "aria-hidden": "true", ...sx(chrome.heading) }).children(title),
					h.div.attrs(sx(styles.grid)).children(
						heads.map(([head, name]) =>
							h.button
								.key(head)
								.attrs({
									type: "button",
									"aria-label": name,
									title: name,
									"aria-pressed": head === value ? "true" : "false",
									...sx(chrome.icon, head === value && chrome.iconOn),
								})
								.on("click", HeadPickerMessage.Picked({ head }))
								.children(HeadIcon(h, head, end)),
						),
					),
				)
		return h.span.children(
			PopoverTrigger(h, { target: id, style: chrome.icon })
				.attrs({
					"aria-label": `${label}: ${nameOf(value)}`,
					"aria-haspopup": "dialog",
					title: `${label}: ${nameOf(value)}`,
				})
				.children(HeadIcon(h, value, end)),
			Popover(h, {
				id,
				open: m.open,
				onToggle: (open) => HeadPickerMessage.Toggled({ open }),
				placement: "right-start",
				label: `${label} of the arrow`,
				children: m.open
					? [
							h.div
								.attrs(sx(styles.body))
								.children(part("Arrowheads", HEADS), part("How many", COUNTS)),
						]
					: [],
			}),
		)
	},
})
