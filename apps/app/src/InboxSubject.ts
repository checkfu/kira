import { Option, Schema } from "effect"
import { Command, Router, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { AsyncResult } from "effect/reactivity"
import type { InboxNotice } from "@kira/board/Notices"
import { Channels, GetMe, GetMessage, InboxOf, People, peopleOf, prefixShown } from "./Kira.ts"
import { channelTitle } from "./Chat.ts"
import { RowPage } from "./RowPage.ts"
import { ProjectPage } from "./ProjectPage.ts"
import { DocPage } from "./DocPage.ts"
import { ErrorPage } from "./ErrorPage.ts"
import { AppRoute, atMessage, channelAtHref, channelHref, inboxHref, placeHref } from "./routes.ts"
import { IssuePage } from "./IssuePage.ts"
import { ThreadPanel } from "./ThreadPanel.ts"
import { Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { BesideProvider } from "./ui/uicontext/components/Beside.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { pageKeys } from "./ui/uicontext/components/PageKeys.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { text } from "./text.stylex.ts"

const styles = stylex.create({
	frame: { height: "100%", minHeight: 0 },
	body: { flexGrow: 1 },
	gone: { padding: 24, color: color.muted, fontSize: text.base },
	link: { color: color.fg, textDecoration: { default: "underline", ":hover": "none" } },
})

const InboxSubjectMessage = UiSchema.TaggedEnum({ PressedClose: {}, Closed: {} })
type InboxSubjectMessage = typeof InboxSubjectMessage.Type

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
 * The issue, project, doc or thread an inbox row is about, beside the inbox: its own page, the
 * same component as at its own address, whose bar links there and, on a phone, back to the list
 * (Beside). What has no page of its own to draw, a thread in a channel, stands under a bar drawn
 * here. Escape closes it.
 */
export const InboxSubject = Html.component({
	name: "InboxSubject",
	props: Schema.Struct({
		notice: Schema.String,
		shows: Schema.Literals(["all", "mentions", "assigned"]),
		/** this site's address, for a doc's links to its own issues and docs */
		site: Schema.String,
	}),
	reads: { locale: localeSource },
	model: Schema.Struct({}),
	message: InboxSubjectMessage,
	queries: {
		inbox: { query: InboxOf, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		// a direct conversation is named by who else is in it, never by its stored title
		channels: { query: Channels, args: () => ({}) },
		people: { query: People, args: () => ({}) },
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
		/** Under a bar of its own: what draws none. */
		const barred = <const C extends View.Input<InboxSubjectMessage, unknown>>(child: C) =>
			Page(
				h,
				{ trail: [{ label: notice?.title ?? "Notice" }] },
				PageColumn(h, { style: styles.body }, child),
			)
		const record = (about: InboxNotice) => {
			switch (about.subjectType) {
				case "issue":
					return IssuePage(h, {
						key: `inbox-issue:${about.subject}`,
						props: { number: about.number, beside: true },
					})
				case "error":
					return ErrorPage(h, { key: `inbox-error:${about.subject}`, props: { id: about.subject } })
				case "doc":
					return DocPage(h, {
						key: `inbox-doc:${about.subject}`,
						props: {
							id: about.subject,
							site: h.props.site,
							// named in a line of it: opens scrolled to that line, as the row quotes it
							...(about.reason === "mention" && about.message === null && about.excerpt !== null
								? { reveal: about.excerpt }
								: {}),
						},
					})
				case "row":
					return RowPage(h, { key: `inbox-row:${about.subject}`, props: { id: about.subject } })
				case "project":
					return ProjectPage(h, {
						key: `inbox-project:${about.subject}`,
						props: { id: about.subject },
					})
			}
			return about.subjectType === "channel" && about.message !== null
				? // what was said, where it was said: the conversation for a direct message
					// (channelNoticeHref's rule), else the message's thread, to read and answer
					barred(
						ThreadPanel(h, {
							key: `inbox-channel:${about.subject}:${about.message}`,
							props: {
								homeType: "channel",
								home: about.subject,
								archived:
									Option.getOrElse(AsyncResult.value(h.queries.channels), () => []).find(
										(channel) => channel.id === about.subject,
									)?.archived ?? false,
								place: "inbox",
								...(saidDirectly(about) ? { to: about.title, membersOnly: true } : {}),
								...(saidDirectly(about) && saidIn === null ? {} : { thread: about.message }),
							},
						}),
					)
				: // a kind added since this page loaded, or a channel's notice of no message: it opens on
					// its own page
					barred(
						h.p
							.attrs(sx(styles.gone))
							.children(
								href === undefined
									? "Reload Kira to open this: it is newer than this page."
									: h.a.attrs({ href, ...sx(styles.link) }).children(`Open ${about.title}`),
							),
					)
		}
		return BesideProvider(h, {
			key: "beside",
			props: {
				back: { href: inboxHref(h.props.shows), label: "Back to Inbox" },
				own: href ?? null,
			},
			view: () =>
				h.div
					.attrs(sx(styles.frame))
					.children(
						notice !== undefined
							? record(notice)
							: barred(
									inbox !== undefined &&
										h.p.attrs(sx(styles.gone)).children("This notice is no longer in your inbox."),
								),
					),
		})
	},
})
