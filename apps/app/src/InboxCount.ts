import { Command, Component, Subscription, UiSchema } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { Approval } from "@kira/board/Approvals"
import { waitingIn } from "@kira/board/ApprovalGroups"
import type { Inbox } from "@kira/board/Notices"
import { askingCount, BOT_WAITS } from "./InboxBots.ts"
import { whatHappened } from "./InboxNotices.ts"
import {
	ApprovalsOf,
	GetMe,
	InboxOf,
	NotifySettingsOf,
	People,
	peopleOf,
	prefixShown,
	RefreshInbox,
	ShowBrowserNotice,
	nameOf,
} from "./Kira.ts"
import { noticeHref } from "./routes.ts"
import { FollowLink } from "./ui/uicontext/components/app/FollowLink.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"

const styles = stylex.create({
	count: { marginInlineStart: "auto", fontSize: font.base, color: color.muted },
	dot: {
		position: "absolute",
		insetBlockStart: 6,
		insetInlineEnd: 6,
		width: 7,
		height: 7,
		borderRadius: 999,
		backgroundColor: color.accent,
		pointerEvents: "none",
	},
})

const unreadOf = (
	inbox: Inbox | undefined,
	which: "all" | "mention" | "assigned" | "bots" = "all",
) => inbox?.unread[which] ?? 0

/** Held commands still waiting for a yes, as many as the inbox has rows of them: they need someone as much as an unread mention. */
const waitingOf = (approvals: ReadonlyArray<Approval> | undefined) =>
	waitingIn(approvals ?? []).length

/** How many notices are unread, beside an inbox link; nothing when none are. */
export const InboxCount = Html.component({
	name: "InboxCount",
	props: Schema.Struct({
		which: Schema.Literals(["all", "mention", "assigned", "bots", "approvals"]),
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		inbox: { query: InboxOf, args: () => ({}) },
		approvals: { query: ApprovalsOf, args: () => ({}) },
		...BOT_WAITS,
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const waiting =
			waitingOf(Option.getOrUndefined(AsyncResult.value(h.queries.approvals))) +
			askingCount(
				[h.queries.hosted, h.queries.hostedShared].flatMap((read) =>
					Option.getOrElse(AsyncResult.value(read), () => []),
				),
				Option.getOrUndefined(AsyncResult.value(h.queries.chats)),
				Option.getOrUndefined(AsyncResult.value(h.queries.groups))?.groups,
			)
		const unread =
			h.props.which === "approvals"
				? waiting
				: unreadOf(Option.getOrUndefined(AsyncResult.value(h.queries.inbox)), h.props.which) +
					(h.props.which === "all" ? waiting : 0)
		return unread === 0
			? h.span.attrs({ hidden: "" })
			: h.span
					.attrs({
						"aria-label": h.props.which === "approvals" ? `${unread} waiting` : `${unread} unread`,
						...sx(styles.count),
					})
					.children(String(unread))
	},
})

export const InboxDotMessage = UiSchema.TaggedEnum({
	Shown: { visible: Schema.Boolean },
	/** the newest unread notice, each time a newer one comes in */
	Newest: { id: Schema.Int, at: Schema.Int },
	/** the browser's notice was pressed: what it is about opens */
	PressedNotice: { href: Schema.String },
})

/**
 * The newest unread notice a browser notice may be about, by when its latest
 * cause came: only a mention or an assignment, never a reply or an update.
 */
const newestOf = (inbox: Inbox | undefined) =>
	(inbox?.entries ?? [])
		.filter(
			(entry) =>
				entry.state === "unread" && (entry.reason === "mention" || entry.reason === "assigned"),
		)
		.reduce<Inbox["entries"][number] | undefined>(
			(newest, entry) => (newest === undefined || entry.at > newest.at ? entry : newest),
			undefined,
		)

/**
 * A blue dot on the rail's Inbox while any notice in it is unread. A held
 * command waiting for a yes is not a dot: it is counted on its own, beside
 * Approvals. The inbox is read again when the tab comes back.
 */
export const InboxDot = Html.component({
	name: "InboxDot",
	model: Schema.Struct({
		visible: Schema.Boolean,
		/** when the newest notice this tab has heard of came; null until the inbox first loads */
		heard: Schema.NullOr(Schema.Int),
	}),
	message: InboxDotMessage,
	queries: {
		inbox: { query: InboxOf, args: () => ({}) },
		notify: { query: NotifySettingsOf, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({ visible: true, heard: null }),
	update: ($, message) =>
		InboxDotMessage.match(message, {
			Shown: ({ visible }) =>
				visible ? $.evolve({ visible }).run(RefreshInbox.make({})) : $.evolve({ visible }),
			Newest: ({ id, at }) => {
				const first = $.model.heard === null
				const heard = Math.max(at, $.model.heard ?? 0)
				const notice = newestOf(Option.getOrUndefined(AsyncResult.value($.queries.inbox)))
				const browser = Option.getOrUndefined(AsyncResult.value($.queries.notify))?.browser === true
				// what was already here when the tab opened, or what comes while it's in front, the dot says enough
				if (
					first ||
					at <= ($.model.heard ?? 0) ||
					$.model.visible ||
					!browser ||
					notice?.id !== id
				) {
					return $.evolve({ heard })
				}
				const who = nameOf(peopleOf($.queries.people), notice.by)
				const key =
					notice.number === null
						? notice.title
						: `${prefixShown($.queries.me)}-${notice.number} ${notice.title}`
				return $.evolve({ heard }).run(
					ShowBrowserNotice.make({
						title: key,
						// who did what, never the words themselves: those stay in Kira
						body: whatHappened(notice, who),
						tag: `kira-notice-${notice.id}`,
					}).pipe(
						Command.map((pressed) =>
							pressed
								? InboxDotMessage.PressedNotice({ href: noticeHref("all", String(notice.id)) })
								: Component.noop,
						),
					),
				)
			},
			PressedNotice: ({ href }) => $.run(FollowLink.make({ href }).pipe(Command.asNoop)),
		}),
	subscriptions: ($) => {
		const inbox = Option.getOrUndefined(AsyncResult.value($.queries.inbox))
		const newest = newestOf(inbox)
		return [
			HtmlSubscription.onVisibility((visible: boolean) => InboxDotMessage.Shown({ visible })),
			// once the inbox is here, even with nothing unread to hear of: that the tab opened with none
			// is what makes the first that comes a new one, not one that was there
			inbox !== undefined &&
				Subscription.make(
					"newest-notice",
					[newest?.id ?? 0, newest?.at ?? 0],
					(deps: ReadonlyArray<unknown>) =>
						Stream.make(InboxDotMessage.Newest({ id: Number(deps[0]), at: Number(deps[1]) })),
				),
		]
	},
	view: (h) =>
		unreadOf(Option.getOrUndefined(AsyncResult.value(h.queries.inbox))) === 0
			? h.span.attrs({ hidden: "" })
			: h.span.attrs({ "aria-hidden": "true", ...sx(styles.dot) }),
})
