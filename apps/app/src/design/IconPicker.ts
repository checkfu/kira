import { iconsIn, findIcons, withIcons } from "@kira/board/Icons"
import type { Icon } from "@kira/board/Icons"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Component, Query, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"
import { panel } from "./SidePanel.ts"
import { ICON_DRAG } from "./StageReads.ts"

// The icons, searched and pressed: beside the canvas one is put in the design, in the inspector one
// takes the place of the icon picked. Both draw this; what a press does is theirs to say.

/** The set, read when icons are first shown: it is far larger than anything else on the page. */
class IconSet extends Query.Service<IconSet>()("design/IconSet", {
	success: Schema.String,
	error: Schema.Never,
	staleTime: "1 day",
}) {
	static readonly layer = this.toLayer(
		Effect.succeed(() =>
			Effect.map(
				Effect.promise(() => import("@kira/board/IconSet")),
				({ ICON_SET }) => ICON_SET,
			),
		),
	)
}

/** How many are drawn at first, and how many more each time more are asked for. */
const SHOWN = 120

/** An icon as it is said to have been picked. */
export const Picked = Schema.Struct({
	name: Schema.String,
	words: Schema.Array(Schema.String),
	shapes: Schema.String,
})

const IconPickerMessage = UiSchema.TaggedEnum({
	Typed: { text: Schema.String },
	AskedMore: {},
	ClickedIcon: { icon: Picked },
})

const IconPickerEvents = UiSchema.TaggedEnum({
	PickedIcon: { icon: Picked },
})

const styles = stylex.create({
	all: { display: "flex", flexDirection: "column", gap: 8 },
	// beside the canvas it is as tall as the side is, and the icons scroll under the field
	filling: { flexGrow: 1, flexBasis: 0, minHeight: 0 },
	results: { minHeight: 0, overflowY: "auto" },
	/** in the inspector, among other fields: a few rows of them */
	few: { maxHeight: 264 },
	grid: {
		display: "grid",
		gridTemplateColumns: "repeat(auto-fill, minmax(36px, 1fr))",
		gap: 2,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	icon: {
		display: "grid",
		placeItems: "center",
		width: "100%",
		height: 36,
		padding: 0,
		borderWidth: 0,
		borderRadius: 6,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: color.fg,
		cursor: "pointer",
	},
	current: { backgroundColor: color.selected },
	// a shape cut out of the words' own color, so it is seen on a light page and on a dark one
	drawn: {
		width: 20,
		height: 20,
		backgroundColor: "currentColor",
		maskSize: "contain",
		maskRepeat: "no-repeat",
	},
})

/** The HTML that draws an icon in a design. */
export const iconHtml = (icon: Icon): string =>
	withIcons(`<svg data-icon="${icon.name}"></svg>`, [icon])

const picture = (icon: Icon) =>
	`url("data:image/svg+xml,${encodeURIComponent(iconHtml(icon).replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"'))}")`

export const IconPicker = Html.component({
	name: "IconPicker",
	props: Schema.Struct({
		/** the icon there is now, for a picker that swaps it */
		current: Schema.optional(Schema.String),
		locked: Schema.Boolean,
	}),
	model: Schema.Struct({ text: Schema.String, shown: Schema.Finite }),
	message: IconPickerMessage,
	events: IconPickerEvents,
	queries: { set: { query: IconSet, args: () => ({}) } },
	restore: false,
})
	.make({
		init: () => ({ text: "", shown: SHOWN }),
		update: ($, message) =>
			IconPickerMessage.match(message, {
				Typed: ({ text }) => $.set({ text, shown: SHOWN }),
				AskedMore: () => $.evolve({ shown: $.model.shown + SHOWN }),
				ClickedIcon: ({ icon }) => $.set($.model).emit(IconPickerEvents.PickedIcon({ icon })),
			}),
		view: (h, { text, shown }) => {
			const { current, locked } = h.props
			const set = AsyncResult.value(h.queries.set)
			const found = Option.isNone(set) ? [] : findIcons(iconsIn(set.value), text)
			return h.div.attrs(sx(styles.all, current === undefined && styles.filling)).children(
				Input(h, { size: "sm" })
					.key("find-icon")
					.attrs({ type: "search", "aria-label": "Find an icon", placeholder: "Find an icon…" })
					.value(text)
					.on("input", ({ value }) => IconPickerMessage.Typed({ text: value })),
				Option.isNone(set)
					? h.p.attrs({ role: "status", ...sx(panel.none) }).children("Reading the icons…")
					: found.length === 0
						? h.p.attrs({ role: "status", ...sx(panel.none) }).children("No icon is named that.")
						: h.ul
								.attrs({
									"aria-label": "Icons",
									...sx(styles.grid, styles.results, current !== undefined && styles.few),
								})
								.children(
									found.slice(0, shown).map((icon) =>
										h.li.key(icon.name).children(
											h.button
												.attrs({
													type: "button",
													"aria-label": icon.name,
													"aria-pressed":
														current === undefined
															? undefined
															: current === icon.name
																? "true"
																: "false",
													title: icon.name,
													disabled: locked ? "" : undefined,
													...sx(styles.icon, current === icon.name && styles.current),
												})
												.on("click", IconPickerMessage.ClickedIcon({ icon }))
												.draggable({ [ICON_DRAG]: iconHtml(icon) }, { effectAllowed: "copy" })
												.children(
													h.span
														.attrs({ "aria-hidden": "true", ...sx(styles.drawn) })
														.style({ maskImage: picture(icon) }),
												),
										),
									),
								),
				found.length > shown &&
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", IconPickerMessage.AskedMore())
						.children(`Show more of ${found.length.toLocaleString("en-US")}`),
			)
		},
	})
	.pipe(Component.provide(IconSet.layer))
