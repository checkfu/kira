import { Option, Schema } from "effect"
import { Command, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { AsyncResult } from "effect/reactivity"
import type { InboxNotice } from "@kira/board/Notices"
import {
	Channels,
	GetMe,
	GetMessage,
	InboxOf,
	People,
	peopleOf,
	prefixShown,
	RowCardsOf,
} from "./Kira.ts"
import { channelTitle } from "./Chat.ts"
import { RowPage } from "./RowPage.ts"
import { ProjectPage } from "./ProjectPage.ts"
import { DocPage } from "./DocPage.ts"
import { ErrorPage } from "./ErrorPage.ts"
import { AppRoute, atMessage, channelAtHref, channelHref, inboxHref, placeHref } from "./routes.ts"
import { IssuePage } from "./IssuePage.ts"
import { ThreadPanel } from "./ThreadPanel.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { pageKeys } from "./ui/uicontext/components/PageKeys.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { text } from "./text.stylex.ts"

const styles = stylex.create({
	panel: { display: "flex", flexDirection: "column", height: "100%", minHeight: 0 },
	head: {
		display: "flex",
		alignItems: "center",
		gap: 4,
		height: 44,
		paddingInline: 12,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
		flexShrink: 0,
	},
	title: {
		flexGrow: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontSize: text.base,
		fontWeight: 500,
	},
	icon: {
		display: "grid",
		placeItems: "center",
		width: 28,
		height: 28,
		borderRadius: 6,
		color: { default: color.muted, ":hover": color.fg },
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	body: { flexGrow: 1, minHeight: 0, overflow: "auto" },
	gone: { padding: 24, color: color.muted, fontSize: text.base },
	link: { color: color.fg, textDecoration: { default: "underline", ":hover": "none" } },
})

const InboxSubjectMessage = UiSchema.TaggedEnum({ PressedClose: {}, Closed: {} })

/** The notice a row opened, once the inbox is read and while it is in it. */
const noticeIn = <E>(
	inbox: AsyncResult.AsyncResult<{ readonly entries: ReadonlyArray<InboxNotice> }, E>,
	id: string,
) =>
	Option.getOrUndefined(AsyncResult.value(inbox))?.entries.find((entry) => String(entry.id) === id)

/** A notice that something was said in a direct conversation: news of the conversation itself. */
const saidDirectly = (notice: Pick<InboxNotice, "subjectType" | "reason">) =>
	notice.subjectType === "channel" && notice.reason === "direct"

/**
 * Where a channel's notice opens on the channel's own page.
 *
 * A direct conversation is one conversation: what someone wrote to you there is answered in it, so
 * its notice opens the conversation as its page opens (at what is new, the cursor in its own
 * field), not the message's thread, where an answer would be a reply under the message. Only a
 * message known to be a reply in one of its threads (`replyTo`: the message it replies to) opens
 * that thread: there the thread is where the words are. Any other notice of a channel (a mention,
 * a reply in a thread you follow) is about one thread, and opens it at the message.
 */
const channelNoticeHref = (
	notice: Pick<InboxNotice, "subjectType" | "subject" | "reason" | "message">,
	replyTo: string | null,
) =>
	notice.message === null || (saidDirectly(notice) && replyTo === null)
		? channelHref(notice.subject)
		: channelAtHref(notice.subject, notice.message)

/**
 * The issue, project or doc an inbox row is about, beside the inbox: the page
 * itself, with a link to open it on its own and a way back. Escape closes it.
 */
export const InboxSubject = Html.component({
	name: "InboxSubject",
	props: Schema.Struct({
		notice: Schema.String,
		shows: Schema.Literals(["all", "mentions", "assigned"]),
		/** this site's address, for a doc's links to its own issues and docs */
		site: Schema.String,
	}),
	model: Schema.Struct({}),
	message: InboxSubjectMessage,
	queries: {
		inbox: { query: InboxOf, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		// a direct conversation is named by who else is in it, never by its stored title
		channels: { query: Channels, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		// a row's notice names its table; the head names the row, as the list does
		row: {
			query: RowCardsOf,
			args: ({ props, queries }) => {
				const notice = noticeIn(queries.inbox, props.notice)
				return notice?.subjectType === "row" ? { ids: [notice.subject] } : undefined
			},
		},
		// the message behind a direct conversation's notice: of the conversation itself, or a reply
		// in one of its threads. No other notice reads it.
		said: {
			query: GetMessage,
			args: ({ props, queries }) => {
				const notice = noticeIn(queries.inbox, props.notice)
				return notice !== undefined && saidDirectly(notice) && notice.message !== null
					? { id: notice.message }
					: undefined
			},
		},
	},
}).make({
	init: () => ({}),
	update: ($, message) =>
		InboxSubjectMessage.match(message, {
			PressedClose: () =>
				$.run(
					Router.push(
						AppRoute,
						$.props.shows === "all"
							? AppRoute.Inbox()
							: AppRoute.InboxFilter({ params: { filter: $.props.shows } }),
					).pipe(Command.as(InboxSubjectMessage.Closed())),
				),
			Closed: () => $.model,
		}),
	subscriptions: () => [pageKeys([{ key: "Escape", message: InboxSubjectMessage.PressedClose() }])],
	view: (h) => {
		const inbox = Option.getOrUndefined(AsyncResult.value(h.queries.inbox))
		const found = noticeIn(h.queries.inbox, h.props.notice)
		const notice =
			found?.subjectType === "channel"
				? {
						...found,
						title: channelTitle(
							{ id: found.subject, title: found.title },
							Option.getOrElse(AsyncResult.value(h.queries.channels), () => []),
							Option.getOrUndefined(AsyncResult.value(h.queries.me))?.email ?? null,
							peopleOf(h.queries.people),
						),
					}
				: found
		const prefix = prefixShown(h.queries.me)
		const [row] = Option.getOrElse(AsyncResult.value(h.queries.row), () => [])
		// its subject's own page; a kind of subject this page doesn't know opens where the board says
		const page =
			notice === undefined
				? undefined
				: (placeHref(prefix, {
						type: notice.subjectType,
						id: notice.subject,
						number: notice.number,
						title: notice.title,
						...(notice.subjectKind === null ? {} : { kind: notice.subjectKind }),
					}) ??
					notice.path ??
					undefined)
		// on its own page too, it opens at the message behind it (in a channel, with the message's
		// thread beside it; a direct conversation's opens the conversation: channelNoticeHref)
		// a direct conversation's message: the one it replies to, if it is a reply in a thread
		const saidIn = Option.getOrUndefined(AsyncResult.value(h.queries.said))?.message.parent ?? null
		const href =
			page === undefined || notice === undefined
				? undefined
				: notice.subjectType === "channel"
					? channelNoticeHref(notice, saidIn)
					: `${page}${atMessage(notice.message)}`
		return h.div.attrs(sx(styles.panel)).children(
			h.div.attrs(sx(styles.head)).children(
				h.span
					.attrs(sx(styles.title))
					.children(
						notice === undefined
							? "Notice"
							: notice.subjectType === "issue"
								? `${prefix}-${notice.number} ${notice.title}`
								: notice.subjectType === "row" && row !== undefined
									? `${row.name === "" ? "Untitled row" : row.name} · ${row.tableTitle}`
									: notice.title,
					),
				href !== undefined &&
					h.a
						.attrs({
							href,
							"aria-label": "Open on its own",
							title: "Open on its own",
							...sx(styles.icon),
						})
						.children(FrameIcon(h, "expand", 15)),
				h.a
					.attrs({
						href: inboxHref(h.props.shows),
						"aria-label": "Close",
						title: "Close (Esc)",
						...sx(styles.icon),
					})
					.children(FrameIcon(h, "close", 15)),
			),
			h.div.attrs(sx(styles.body)).children(
				notice === undefined
					? inbox === undefined
						? null
						: h.p.attrs(sx(styles.gone)).children("This notice is no longer in your inbox.")
					: notice.subjectType === "issue"
						? IssuePage(h, {
								key: `inbox-issue:${notice.subject}`,
								props: { number: notice.number, beside: true },
							})
						: notice.subjectType === "error"
							? ErrorPage(h, {
									key: `inbox-error:${notice.subject}`,
									props: { id: notice.subject },
								})
							: notice.subjectType === "doc"
								? DocPage(h, {
										key: `inbox-doc:${notice.subject}`,
										props: {
											id: notice.subject,
											site: h.props.site,
											// named in a line of it: opens scrolled to that line, as the row quotes it
											...(notice.reason === "mention" &&
											notice.message === null &&
											notice.excerpt !== null
												? { reveal: notice.excerpt }
												: {}),
										},
									})
								: notice.subjectType === "row"
									? RowPage(h, {
											key: `inbox-row:${notice.subject}`,
											props: { id: notice.subject },
										})
									: notice.subjectType === "channel" && notice.message !== null
										? // what was said, where it was said: the conversation for a direct message
											// (channelNoticeHref's rule), else the message's thread, to read and answer
											ThreadPanel(h, {
												key: `inbox-channel:${notice.subject}:${notice.message}`,
												props: {
													homeType: "channel",
													home: notice.subject,
													archived:
														Option.getOrElse(AsyncResult.value(h.queries.channels), () => []).find(
															(channel) => channel.id === notice.subject,
														)?.archived ?? false,
													place: "inbox",
													...(saidDirectly(notice) ? { to: notice.title, membersOnly: true } : {}),
													...(saidDirectly(notice) && saidIn === null
														? {}
														: { thread: notice.message }),
												},
											})
										: notice.subjectType !== "project"
											? // a kind added since this page loaded, or a channel's notice of no message:
												// it opens on its own page
												h.p.attrs(sx(styles.gone)).children(
													href === undefined
														? "Reload Kira to open this: it is newer than this page."
														: h.a
																.attrs({
																	href,
																	...sx(styles.link),
																})
																.children(`Open ${notice.title}`),
												)
											: ProjectPage(h, {
													key: `inbox-project:${notice.subject}`,
													props: { id: notice.subject },
												}),
			),
		)
	},
})
