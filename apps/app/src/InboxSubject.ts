import { Option, Schema } from "effect"
import { Command, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { AsyncResult } from "effect/reactivity"
import { Channels, GetMe, InboxOf, People, peopleOf, prefixShown } from "./Kira.ts"
import { channelTitle } from "./Chat.ts"
import { ProjectPage } from "./ProjectPage.ts"
import { DocPage } from "./DocPage.ts"
import { ErrorPage } from "./ErrorPage.ts"
import {
	AppRoute,
	atMessage,
	channelAtHref,
	channelHref,
	docHref,
	errorHref,
	inboxHref,
	projectHref,
	issueHref,
	rowHref,
} from "./routes.ts"
import { IssuePage } from "./IssuePage.ts"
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
		const found = inbox?.entries.find((entry) => String(entry.id) === h.props.notice)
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
		const page =
			notice === undefined
				? undefined
				: notice.subjectType === "issue"
					? issueHref(prefix, { number: notice.number ?? 0, title: notice.title })
					: notice.subjectType === "doc"
						? docHref(notice.subject)
						: notice.subjectType === "channel"
							? channelHref(notice.subject)
							: notice.subjectType === "row"
								? rowHref(notice.subject)
								: notice.subjectType === "error"
									? errorHref(notice.subject)
									: notice.subjectType === "project"
										? projectHref(notice.subject)
										: (notice.path ?? undefined)
		// on its own page too, it opens at the message behind it
		// (in a channel, with the message's thread beside it)
		const href =
			page === undefined || notice === undefined
				? undefined
				: notice.subjectType === "channel" && notice.message !== null
					? channelAtHref(notice.subject, notice.message)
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
								props: { number: notice.number },
							})
						: notice.subjectType === "error"
							? ErrorPage(h, {
									key: `inbox-error:${notice.subject}`,
									props: { id: notice.subject },
								})
							: notice.subjectType === "doc"
								? DocPage(h, {
										key: `inbox-doc:${notice.subject}`,
										props: { id: notice.subject, site: h.props.site },
									})
								: notice.subjectType !== "project"
									? // a channel, a row, or a kind added since this page loaded: it opens on its own page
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
