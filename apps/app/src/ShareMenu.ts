import { LinkItem } from "@kira/board/PublicLinks"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { PublicLinksOf } from "./PublicLinks.ts"
import { ShareOutside } from "./ShareOutside.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"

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

const styles = stylex.create({ both: { display: "contents" } })

/** The row that shares with people who aren't members, where that can be done. */
const OUTSIDE = "outside"

const ShareMenuMessage = UiSchema.TaggedEnum({
	Picked: { value: Schema.String },
	ClosedOutside: {},
})

const ShareMenuEvents = UiSchema.TaggedEnum({
	PickedLink: { value: Schema.String },
})

export const ShareMenu = Html.component({
	name: "ShareMenu",
	props: Schema.Struct({
		rows: Schema.Array(ShareRow),
		/** what is open here, when its kind has a view for people who aren't members */
		outside: Schema.optional(LinkItem),
		/** what someone sharing it so should know, such as that its charts show workspace data */
		warning: Schema.optional(Schema.String),
	}),
	events: ShareMenuEvents,
	model: Schema.Struct({ sharing: Schema.Boolean }),
	message: ShareMenuMessage,
	queries: { links: { query: PublicLinksOf, args: () => ({}) } },
}).make({
	init: () => ({ sharing: false }),
	update: ($, message) =>
		ShareMenuMessage.match(message, {
			Picked: ({ value }) =>
				value === OUTSIDE
					? $.set({ sharing: true })
					: $.emit(ShareMenuEvents.PickedLink({ value })),
			ClosedOutside: () => $.set({ sharing: false }),
		}),
	view: (h, model) => {
		const { rows, outside, warning } = h.props
		const offers = Option.getOrUndefined(AsyncResult.value(h.queries.links))?.offers ?? []
		const item = outside !== undefined && offers.includes(outside.kind) ? outside : undefined
		const menu = Menu(h, {
			key: "share",
			props: {
				label: "Share",
				emphasis: "ghost",
				size: "sm",
				align: "end",
				entries: [
					...rows.map((each) => ({ _tag: "Item" as const, ...each })),
					...(item === undefined
						? []
						: [
								{ _tag: "Separator" as const },
								{
									_tag: "Item" as const,
									value: OUTSIDE,
									label: "Anyone with the link can view…",
									disabled: false,
								},
							]),
				],
			},
			onEmit: only({ RequestedPick: ({ value }) => ShareMenuMessage.Picked({ value }) }),
		})
		return item === undefined
			? menu
			: h.span.attrs(sx(styles.both)).children(
					menu,
					ShareOutside(h, {
						key: "outside",
						props: { item, open: model.sharing, warning: warning ?? null },
						onEmit: () => ShareMenuMessage.ClosedOutside(),
					}),
				)
	},
})
