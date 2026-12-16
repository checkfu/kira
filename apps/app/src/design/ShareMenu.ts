import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"

// Share, in a design's header: a link to the file, to the page shown, or to the layer picked. The
// links are the app's own addresses, so they open for members and ask anyone else to sign in. The
// menu only says which was picked; the page holds the address it makes.

/** What a link can be to: the whole file, the page shown, or the layer picked. */
export const LinkTo = Schema.Literals(["file", "page", "layer"])
export type LinkTo = typeof LinkTo.Type

const ShareMenuMessage = UiSchema.TaggedEnum({
	Picked: { value: Schema.String },
})

const ShareMenuEvents = UiSchema.TaggedEnum({
	PickedLink: { of: LinkTo },
})

/** The words a link's copy is told in: whose link it is. */
export const LINK_OF = {
	file: "this design",
	page: "this page",
	layer: "this layer",
} as const satisfies { readonly [Of in LinkTo]: string }

export const ShareMenu = Html.component({
	name: "DesignShareMenu",
	props: Schema.Struct({
		/** no layer is picked: its link has nothing to name */
		layerOff: Schema.Boolean,
	}),
	events: ShareMenuEvents,
	model: Schema.Struct({}),
	message: ShareMenuMessage,
}).make({
	init: () => ({}),
	update: ($, message) =>
		ShareMenuMessage.match(message, {
			Picked: ({ value }) =>
				value === "file" || value === "page" || value === "layer"
					? $.emit(ShareMenuEvents.PickedLink({ of: value }))
					: $.model,
		}),
	view: (h) =>
		Menu(h, {
			key: "share",
			props: {
				label: "Share",
				emphasis: "ghost",
				size: "sm",
				align: "end",
				entries: [
					{ _tag: "Item" as const, value: "file", label: "Copy link to file" },
					{ _tag: "Item" as const, value: "page", label: "Copy link to page" },
					{
						_tag: "Item" as const,
						value: "layer",
						label: "Copy link to layer",
						shortcut: "mod+l",
						disabled: h.props.layerOff,
					},
				],
			},
			onEmit: only({ RequestedPick: ({ value }) => ShareMenuMessage.Picked({ value }) }),
		}),
})
