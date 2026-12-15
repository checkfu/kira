import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Menu as KitMenu } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Docs } from "../Kira.ts"
import { nowOf, nowSource } from "../Now.ts"
import { NONE } from "../PropertyPickers.ts"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { ChoicePicker, choicePickerStyle } from "../ui/uicontext/components/ChoicePicker.ts"
import { choiceItems } from "../ui/uicontext/components/Detail.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { parentField } from "./Details.ts"

// "Move to…", from a doc's "…" in the sidebar and on its own page: it stands where the "…" was,
// open, and lists every doc this one can go under, and the top. It says up what was picked; whoever
// drew it moves the doc.

const MoveToMessage = UiSchema.TaggedEnum({
	Typed: { query: Schema.String },
	Picked: { value: Schema.String },
	Closed: {},
})

export const MoveToEvents = UiSchema.TaggedEnum({
	/** where it goes: under a doc ("doc:<id>"), or to the top */
	Placed: { home: Schema.NullOr(Schema.String) },
	/** nothing was picked, or where it already is */
	LetGo: {},
})

const styles = stylex.create({
	positioner: {
		margin: 0,
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		overflow: "visible",
	},
})

export const MoveTo = Html.component({
	name: "DocMoveTo",
	reads: { now: nowSource },
	props: Schema.Struct({
		id: Schema.String,
		/** what it sits under, as the board names it; null at the top */
		home: Schema.NullOr(Schema.String),
		/** what the "…" it stands in for is called, and how big that is */
		label: Schema.String,
		size: Schema.Literals(["sm", "md"]),
	}),
	model: Schema.Struct({ query: Schema.String }),
	message: MoveToMessage,
	events: MoveToEvents,
	queries: { docs: { query: Docs, args: () => ({ filter: { kind: "doc" as const } }) } },
	restore: false,
}).make({
	init: () => ({ query: "" }),
	update: ($, message) =>
		MoveToMessage.match(message, {
			Typed: ({ query }) => $.evolve({ query }),
			Picked: ({ value }) => {
				const home = value === NONE ? null : value
				return $.emit(home === $.props.home ? MoveToEvents.LetGo() : MoveToEvents.Placed({ home }))
			},
			Closed: () => $.emit(MoveToEvents.LetGo()),
		}),
	view: (h, model) => {
		const { id, home, label, size } = h.props
		const field = parentField(
			Option.getOrElse(AsyncResult.value(h.queries.docs), () => []),
			id,
			null,
			nowOf(h),
		)
		const items = choiceItems(field, home, NONE)
		return KitMenu(h, {
			key: "place",
			props: {
				open: true,
				items,
				query: model.query,
				autoHighlight: "always",
				side: "bottom",
				align: "start",
				sideOffset: 4,
			},
			onEmit: only({
				RequestedClose: ({ reason }) =>
					reason === "item-press" ? undefined : MoveToMessage.Closed(),
				RequestedQuery: ({ query }) => MoveToMessage.Typed({ query }),
				Picked: ({ value }) => MoveToMessage.Picked({ value }),
			}),
			view: (menu) =>
				h.div.children(
					menu
						.trigger({
							element: Button(h, { size, emphasis: "ghost", iconOnly: true }).attrs({
								"aria-label": label,
							}),
						})
						.children(FrameIcon(h, "more", 14)),
					menu
						.positioner(h.div)
						.attrs(sx(styles.positioner))
						.children(
							menu
								.popup(h.div)
								.attrs(sx(choicePickerStyle.popup))
								.children(
									...ChoicePicker(h, menu, {
										label: "Move to",
										placeholder: "Move to…",
										items: items.map((item) => ({
											...item,
											hint: field.options?.find((option) => option.value === item.value)?.hint,
										})),
										none: NONE,
										empty: "No matches",
									}),
								),
						),
				),
		})
	},
})
