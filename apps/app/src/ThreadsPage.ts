import * as stylex from "@stylexjs/stylex"
import { keptDrawn } from "./Drawn.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { Option, Schema } from "effect"
import { typedMentions } from "./Mentions.ts"
import { AsyncResult } from "effect/reactivity"
import { Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { directName } from "./Chat.ts"
import { markedName } from "./ChannelMark.ts"
import { ago } from "./Dates.ts"
import {
	actorsOf,
	Channels,
	GetMe,
	BotNames,
	Bots,
	CONTACTS_A_READ,
	Contacts,
	People,
	peopleOf,
	ThreadsMine,
} from "./Kira.ts"
import { failedRead } from "./NotLoaded.ts"
import { namedIn, writerOf } from "./thread/MessageView.ts"
import { nowOf, nowSource } from "./Now.ts"
import { channelAtHref, chatHref } from "./routes.ts"
import { Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, font, space, weight } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

// The channel threads a person follows: the ones they started, replied to or followed, latest
// talk first, each with how many replies are new to them. A thread opens on its channel's page,
// where reading it clears its count.

const styles = stylex.create({
	column: {
		paddingBlock: space.xl,
		paddingInline: space.md,
		display: "flex",
		flexDirection: "column",
		gap: space.lg,
	},
	list: { display: "flex", flexDirection: "column", gap: 2, margin: 0, padding: 0 },
	item: { listStyle: "none" },
	row: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		paddingBlock: space.sm,
		paddingInline: space.sm,
		borderRadius: corner.control,
		color: color.fg,
		textDecoration: "none",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	head: { display: "flex", alignItems: "center", gap: space.sm, fontSize: font.meta },
	channel: { color: color.muted, fontWeight: weight.medium },
	when: { color: color.faint },
	body: {
		fontSize: font.sm,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	unread: { fontWeight: weight.semibold },
	foot: { display: "flex", alignItems: "center", gap: space.sm, fontSize: font.meta },
	replies: { color: color.muted },
	count: {
		minInlineSize: 18,
		paddingInline: 5,
		borderRadius: 9,
		textAlign: "center",
		fontSize: font.meta,
		fontWeight: weight.semibold,
		backgroundColor: color.selected,
	},
})

const repliesWord = (count: number) =>
	count === 0 ? "No replies yet" : count === 1 ? "1 reply" : `${count} replies`

// nothing to say back: each thread is a link
const ThreadsMessage = UiSchema.TaggedEnum({ Nothing: {} })

export const ThreadsPage = Html.component({
	name: "ThreadsPage",
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: ThreadsMessage,
	reads: { locale: localeSource, now: nowSource },
	queries: {
		threads: { query: ThreadsMine, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		// a thread's channel by name; a direct conversation's, by who else is in it
		channels: { query: Channels, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		named: { query: BotNames, args: () => ({}) },
		// the people outside the team, by name: who wrote what an import brought in
		contacts: { query: Contacts, args: () => ({ take: CONTACTS_A_READ }) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	head: () => [Head.title("Threads")],
	view: keptDrawn((h) => {
		const loaded = AsyncResult.isSuccess(h.queries.threads)
		const threads = Option.getOrElse(stillOpen(h.queries.threads), () => [])
		const actors = actorsOf(h.queries.people, h.queries.bots, h.queries.named, h.queries.contacts)
		const people = peopleOf(h.queries.people)
		// a thread is signed as its messages are: a bot the page can name, by its own name
		const named = namedIn({ people: h.queries.people, named: h.queries.named, me: h.queries.me })
		const now = nowOf(h)
		const channels = Option.getOrElse(stillOpen(h.queries.channels), () => [])
		const me = Option.getOrUndefined(stillOpen(h.queries.me))?.email ?? null
		/**
		 * Where a thread is: a direct conversation by who else is in it, a channel by its mark and name
		 * as the sidebar draws it.
		 */
		const homeOf = (thread: (typeof threads)[number]) => {
			const home = channels.find((each) => each.id === thread.channel)
			return home?.direct === true
				? directName(home.members, me, people)
				: markedName(h, { title: home?.title ?? thread.channelTitle })
		}
		return Page(
			h,
			{ trail: [{ label: "Chat", href: chatHref() }, { label: "Threads" }] },
			PageColumn(
				h,
				{ width: "reading", style: styles.column },
				failedRead(h, "your threads", h.queries.threads),
				loaded && threads.length === 0
					? EmptyState(h, {
							title: "No threads yet",
							hint: "A thread you start or reply to in a channel shows here, with its new replies.",
							density: "comfortable",
							placement: "page",
						})
					: h.ul.attrs({ "aria-label": "Threads", ...sx(styles.list) }).children(
							threads.map((thread) => {
								// a muted channel's thread shows no count: it waits until you look
								const fresh = thread.muted ? 0 : thread.unread
								return h.li
									.key(thread.top)
									.attrs(sx(styles.item))
									.children(
										h.a
											.attrs({
												href: channelAtHref(thread.channel, thread.top),
												...sx(styles.row),
											})
											.children(
												h.span
													.attrs(sx(styles.head))
													.children(
														h.span.attrs(sx(styles.channel)).children(homeOf(thread)),
														h.span
															.attrs(sx(styles.when))
															.children(
																`${writerOf(actors, named, thread).name} · ${ago(thread.lastAt, now)}`,
															),
													),
												h.span
													.attrs(sx(styles.body, fresh > 0 && styles.unread))
													.children(typedMentions(thread.body, people)),
												h.span
													.attrs(sx(styles.foot))
													.children(
														h.span.attrs(sx(styles.replies)).children(repliesWord(thread.replies)),
														fresh > 0 &&
															h.span
																.attrs({ "aria-label": `${fresh} new`, ...sx(styles.count) })
																.children(String(fresh)),
													),
											),
									)
							}),
						),
			),
		)
	}),
})
