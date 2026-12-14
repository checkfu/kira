import type { DocMentions } from "@kira/board/Api"
import type { DocListed } from "@kira/board/Docs"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { channelTitle } from "./Chat.ts"
import { issueKey } from "./Issue.ts"
import { Channels, DocMentionsOf, Docs, GetMe, People, peopleOf, prefixShown } from "./Kira.ts"
import { saidIn } from "./Mentions.ts"
import { quiet } from "./QuietRow.ts"
import { docHref, issueHref, messageHref } from "./routes.ts"
import { text } from "./text.stylex.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import type { FrameIconName } from "./ui/uicontext/components/AppFrame.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import type { Style } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

// Where a page is mentioned: each place that names it, a link there. It asks on its own, so the
// page does not wait for it, and it is not there at all while nothing names the page. An issue
// lists the docs that name its key; a doc lists the issues, docs and messages that link to it.

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: 2 },
	// in a doc's side, under its other parts, lined up with them
	side: { marginBlockStart: 16, paddingInline: 8 },
	heading: { margin: 0, marginBlockEnd: 4, fontSize: text.base, fontWeight: 500, color: color.fg },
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
		height: 28,
		marginInline: -8,
		paddingInline: 8,
		borderRadius: 6,
		color: color.fg,
		fontSize: text.base,
		textDecoration: "none",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	title: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	place: { marginInlineStart: "auto", flexShrink: 0, maxWidth: "40%", color: color.muted },
})

/** One place that names the page: where it opens, how it is drawn, and what it is called. */
interface Mention {
	readonly id: string
	readonly href: string
	readonly icon: FrameIconName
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
												FrameIcon(h, mention.icon),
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
	href: docHref(doc.id),
	icon: "doc",
	title: doc.title,
	place: null,
})

export const MentionedIn = Html.component({
	name: "MentionedIn",
	props: Schema.Struct({
		/** the issue's number: the docs are those that name its key */
		number: Schema.Int,
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		docs: { query: Docs, args: ({ props }) => ({ filter: { mentions: props.number } }) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		mentionedList(
			h,
			Option.getOrElse(AsyncResult.value(h.queries.docs), (): ReadonlyArray<DocListed> => []).map(
				docMention,
			),
			quiet.full,
		),
})

const NONE: DocMentions = { issues: [], docs: [], messages: [] }

export const DocMentionedIn = Html.component({
	name: "DocMentionedIn",
	props: Schema.Struct({
		/** the doc's id: the places are those that link to its page */
		id: Schema.String,
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		mentions: { query: DocMentionsOf, args: ({ props }) => ({ id: props.id }) },
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		channels: { query: Channels, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const found = Option.getOrElse(AsyncResult.value(h.queries.mentions), () => NONE)
		const prefix = prefixShown(h.queries.me)
		const people = peopleOf(h.queries.people)
		const channels = Option.getOrElse(AsyncResult.value(h.queries.channels), () => [])
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))?.email ?? null
		return mentionedList(
			h,
			[
				...found.issues.map((issue): Mention => ({
					id: `issue:${issue.id}`,
					href: issueHref(prefix, issue),
					icon: "issues",
					title: issue.title,
					place: issueKey(prefix, issue),
				})),
				...found.docs.map(docMention),
				...found.messages.map((message): Mention => ({
					id: `message:${message.id}`,
					href: messageHref(prefix, message),
					icon: "chat",
					title: saidIn(message.body, people),
					place:
						message.homeNumber !== null
							? issueKey(prefix, { number: message.homeNumber })
							: message.homeType === "channel"
								? channelTitle({ id: message.home, title: message.homeTitle }, channels, me, people)
								: message.homeTitle,
				})),
			],
			styles.side,
		)
	},
})
