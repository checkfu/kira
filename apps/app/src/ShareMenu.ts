import { LinkItem } from "@kira/board/PublicLinks"
import { Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { PublicLinksOf } from "./PublicLinks.ts"
import { ShareDoubt, ShareOutside, ShareVersion, ShareWords } from "./ShareOutside.ts"
import { ago } from "./Dates.ts"
import { lookingOf, lookingSource } from "./Looking.ts"
import { nowOf, nowSource } from "./Now.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { stillOpen } from "./StillOpen.ts"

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

const NARROW = "@media (max-width: 639px)"

const styles = stylex.create({
	both: { display: "contents" },
	// on a phone the word pushed the header's last button off its edge
	word: { display: { default: "inline", [NARROW]: "none" } },
	globe: { display: { default: "none", [NARROW]: "flex" } },
})

/** The row that shares with people who aren't members, where that can be done. */
const OUTSIDE = "outside"

const ShareMenuMessage = UiSchema.TaggedEnum({
	Picked: { value: Schema.String },
	OpenedOutside: {},
	ClosedOutside: {},
})

const ShareMenuEvents = UiSchema.TaggedEnum({
	PickedLink: { value: Schema.String },
})

export const ShareMenu = Html.component({
	name: "ShareMenu",
	reads: { looking: lookingSource, now: nowSource },
	props: Schema.Struct({
		rows: Schema.Array(ShareRow),
		/** what is open here, when its kind has a view for people who aren't members */
		outside: Schema.optional(LinkItem),
		/** what someone sharing it so should know, such as that its charts show workspace data */
		warning: Schema.optional(Schema.String),
		/** the versions of it a link for people who aren't members may stay at */
		versions: Schema.optional(Schema.Array(ShareVersion)),
		/** what of it a guest isn't shown unless the member says so */
		doubt: Schema.optional(Schema.NullOr(ShareDoubt)),
		/** the words a guest would be given, looked through for keys once someone is about to share them */
		words: Schema.optional(ShareWords),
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
			OpenedOutside: () => $.set({ sharing: true }),
			ClosedOutside: () => $.set({ sharing: false }),
		}),
	view: (h, model) => {
		const { rows, outside, warning, versions, doubt, words } = h.props
		const listed = Option.getOrUndefined(stillOpen(h.queries.links))
		const item =
			outside !== undefined && listed?.offers.includes(outside.kind) === true ? outside : undefined
		const links =
			listed?.on === true
				? listed.links.filter((each) => each.item.kind === item?.kind && each.item.id === item.id)
				: []
		const opened = Math.max(0, ...links.map((each) => each.openedAt ?? 0))
		const menu = Menu(h, {
			key: "share",
			props: {
				label: "Share",
				emphasis: "ghost",
				size: "sm",
				align: "end",
				entries: [
					...rows.map((each) => ({ _tag: "Item" as const, ...each })),
					...(item === undefined || lookingOf(h)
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
		// with no link of the app's own to copy here, Share is that one thing
		const alone = rows.length === 0
		if (item === undefined) {
			// drawn as an element while there is nothing to offer yet, so what comes later has a place
			return alone ? h.span.attrs({ hidden: "" }) : menu
		}
		return h.span.attrs(sx(styles.both)).children(
			links.length > 0 &&
				Button(h, { size: "sm", emphasis: "ghost" })
					.attrs({
						"aria-label": "Public",
						title: `Anyone with the link can view this, ${opened === 0 ? "and nobody has opened it yet" : `last opened ${ago(opened, nowOf(h))}`}`,
					})
					.on("click", ShareMenuMessage.OpenedOutside())
					.children(
						h.span.attrs(sx(styles.word)).children("Public"),
						h.span.attrs(sx(styles.globe)).children(FrameIcon(h, "globe")),
					),
			alone
				? links.length === 0 &&
						!lookingOf(h) &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", ShareMenuMessage.OpenedOutside())
							.children("Share")
				: menu,
			ShareOutside(h, {
				key: "outside",
				props: {
					item,
					open: model.sharing,
					warning: warning ?? null,
					versions: versions ?? [],
					doubt: doubt ?? null,
					words: words ?? null,
				},
				onEmit: () => ShareMenuMessage.ClosedOutside(),
			}),
		)
	},
})
