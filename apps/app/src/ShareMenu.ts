import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"

// Share, in the header of a design or a whiteboard: the ways to copy a link to it, to a part of it,
// or to what is picked. The links are the app's own addresses, so they open for members and ask
// anyone else to sign in. The page says what each row is; the menu says which was picked.

/** One way to copy a link: its value comes back to the page when it is picked. */
const ShareRow = Schema.Struct({
	value: Schema.String,
	label: Schema.String,
	/** the key that does the same, when there is one */
	shortcut: Schema.optional(Schema.String),
	/** nothing to link to just now: a layer's link with none picked */
	disabled: Schema.Boolean,
})

const ShareMenuMessage = UiSchema.TaggedEnum({
	Picked: { value: Schema.String },
})

const ShareMenuEvents = UiSchema.TaggedEnum({
	PickedLink: { value: Schema.String },
})

export const ShareMenu = Html.component({
	name: "ShareMenu",
	props: Schema.Struct({ rows: Schema.Array(ShareRow) }),
	events: ShareMenuEvents,
	model: Schema.Struct({}),
	message: ShareMenuMessage,
}).make({
	init: () => ({}),
	update: ($, message) =>
		ShareMenuMessage.match(message, {
			Picked: ({ value }) => $.emit(ShareMenuEvents.PickedLink({ value })),
		}),
	view: (h) =>
		Menu(h, {
			key: "share",
			props: {
				label: "Share",
				emphasis: "ghost",
				size: "sm",
				align: "end",
				entries: h.props.rows.map((row) => ({ _tag: "Item" as const, ...row })),
			},
			onEmit: only({ RequestedPick: ({ value }) => ShareMenuMessage.Picked({ value }) }),
		}),
})
