import type { DocMentions } from "@kira/board/Api"
import type { DocListed } from "@kira/board/Docs"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import type { AsyncResult } from "effect/reactivity"
import { channelTitle } from "./Chat.ts"
import { issueKey } from "./Issue.ts"
import { Channels, DocMentionsOf, Docs, GetMe, People, peopleOf, prefixShown } from "./Kira.ts"
import { saidIn } from "./Mentions.ts"
import { quiet } from "./QuietRow.ts"
import { fileHref, issueHref, messageHref } from "./routes.ts"
import { Emoji, KIND_ICON } from "./doc/Icon.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import type { FrameIconName } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import type { Style } from "./ui/uicontext/components/Sx.ts"
import { color, density, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { plural } from "./Plural.ts"
import { stillOpen } from "./StillOpen.ts"

// Where a page is mentioned: each place that names it, a link there. It asks on its own, so the
// page does not wait for it, and it is not there at all while nothing names the page. An issue
// lists the docs that name its key; a doc says under its title how many issues, docs and messages
// link to it, and lists them when asked.

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: 2 },
	heading: { margin: 0, marginBlockEnd: 4, fontSize: font.base, fontWeight: 500, color: color.fg },
	list: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	row: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		height: density.navRow,
		marginInline: -8,
		paddingInline: 8,
		borderRadius: 6,
		color: color.fg,
		fontSize: font.base,
		textDecoration: "none",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	title: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	// under a doc's title, in line with it: the count, and its list below that
	backlinks: { display: "flex", flexDirection: "column", alignItems: "stretch" },
	count: { alignSelf: "flex-start", marginInlineStart: -8, color: color.muted, fontWeight: 400 },
	under: { marginBlockStart: 4, paddingInline: 8 },
	place: { marginInlineStart: "auto", flexShrink: 0, maxWidth: "40%", color: color.muted },
})

/** One place that names the page: where it opens, how it is drawn, and what it is called. */
interface Mention {
	readonly id: string
	readonly href: string
	readonly icon: FrameIconName
	/** a doc's own icon, in its place */
	readonly emoji: string | null
	readonly title: string
	/** an issue's key, or where a message was said; null for a doc */
	readonly place: string | null
}

/** The places as one list under "Mentioned in"; nothing at all while there are none. */
const mentionedList = <M>(h: Html.H<M>, mentions: ReadonlyArray<Mention>, look: Style) =>
	mentions.length === 0
		? h.span.attrs({ hidden: "" })
		: h.section
				.attrs({ "aria-label": "Mentioned in", ...sx(styles.root, look) })
				.children(
					h.h3.attrs(sx(styles.heading)).children("Mentioned in"),
					h.ul
						.attrs(sx(styles.list))
						.children(
							mentions.map((mention) =>
								h.li
									.key(mention.id)
									.children(
										h.a
											.attrs({ href: mention.href, ...sx(styles.row) })
											.children(
												mention.emoji === null
													? FrameIcon(h, mention.icon)
													: Emoji(h, mention.emoji),
												h.span.attrs(sx(styles.title)).children(mention.title),
												mention.place !== null &&
													h.span.attrs(sx(styles.title, styles.place)).children(mention.place),
											),
									),
							),
						),
				)

const docMention = (doc: DocListed): Mention => ({
	id: `doc:${doc.id}`,
	href: fileHref(doc.kind, doc.id),
	icon: KIND_ICON[doc.kind],
	emoji: doc.icon,
	title: doc.title,
	place: null,
})

export const MentionedIn = Html.component({
	name: "MentionedIn",
	props: Schema.Struct({
		/** the issue's id: a doc kept on it is listed in its Docs, not here */
		id: Schema.String,
		/** the issue's number: the docs are those that name its key */
		number: Schema.Int,
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		docs: { query: Docs, args: ({ props }) => ({ filter: { mentions: props.number } }) },
		// a list is of one kind: the whiteboards and designs that name it are read on their own
		whiteboards: {
			query: Docs,
			args: ({ props }) => ({ filter: { mentions: props.number, kind: "whiteboard" as const } }),
		},
		designs: {
			query: Docs,
			args: ({ props }) => ({ filter: { mentions: props.number, kind: "design" as const } }),
		},
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		mentionedList(
			h,
			[h.queries.docs, h.queries.whiteboards, h.queries.designs].flatMap((read) =>
				Option.getOrElse(stillOpen(read), (): ReadonlyArray<DocListed> => []).flatMap((doc) =>
					doc.home === `issue:${h.props.id}` ? [] : [docMention(doc)],
				),
			),
			quiet.full,
		),
})

const NONE: DocMentions = { issues: [], docs: [], messages: [] }

const docQueries = {
	mentions: {
		query: DocMentionsOf,
		args: ({ props }: { readonly props: { readonly id: string } }) => ({ id: props.id }),
	},
	me: { query: GetMe, args: () => ({}) },
	people: { query: People, args: () => ({}) },
	channels: { query: Channels, args: () => ({}) },
}

/** What those reads hold, as the places that link to the doc. */
const placesOf = (queries: {
	readonly mentions: AsyncResult.AsyncResult<DocMentions, unknown>
	readonly me: Parameters<typeof prefixShown>[0]
	readonly people: Parameters<typeof peopleOf>[0]
	readonly channels: AsyncResult.AsyncResult<Parameters<typeof channelTitle>[1], unknown>
}): ReadonlyArray<Mention> => {
	const found = Option.getOrElse(stillOpen(queries.mentions), () => NONE)
	const prefix = prefixShown(queries.me)
	const people = peopleOf(queries.people)
	const channels = Option.getOrElse(stillOpen(queries.channels), () => [])
	const me = Option.getOrUndefined(stillOpen(queries.me))?.email ?? null
	return [
		...found.issues.map((issue): Mention => ({
			id: `issue:${issue.id}`,
			href: issueHref(prefix, issue),
			icon: "issues",
			emoji: null,
			title: issue.title,
			place: issueKey(prefix, issue),
		})),
		...found.docs.map(docMention),
		...found.messages.map((message): Mention => ({
			id: `message:${message.id}`,
			href: messageHref(prefix, message),
			icon: "chat",
			emoji: null,
			title: saidIn(message.body, people),
			place:
				message.homeNumber !== null
					? issueKey(prefix, { number: message.homeNumber })
					: message.homeType === "channel"
						? channelTitle({ id: message.home, title: message.homeTitle }, channels, me, people)
						: message.homeTitle,
		})),
	]
}

const DocBacklinksMessage = UiSchema.TaggedEnum({ Toggled: {} })

/**
 * Under a doc's title: how many places link to it, and, pressed, which. Nothing while none do.
 */
export const DocBacklinks = Html.component({
	name: "DocBacklinks",
	props: Schema.Struct({
		/** the doc's id: the places are those that link to its page */
		id: Schema.String,
	}),
	model: Schema.Struct({ open: Schema.Boolean }),
	message: DocBacklinksMessage,
	queries: docQueries,
}).make({
	init: () => ({ open: false }),
	update: ($) => $.evolve({ open: (open) => !open }),
	view: (h, model) => {
		const places = placesOf(h.queries)
		return places.length === 0
			? h.span.attrs({ hidden: "" })
			: h.div.attrs(sx(styles.backlinks)).children(
					Button(h, { size: "sm", emphasis: "ghost", style: styles.count })
						.attrs({ "aria-expanded": model.open ? "true" : "false" })
						.on("click", DocBacklinksMessage.Toggled())
						.children(`Mentioned in ${plural(places.length, "place")}`),
					model.open && mentionedList(h, places, styles.under),
				)
	},
})
