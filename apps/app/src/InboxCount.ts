import { Command, Subscription, UiSchema } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { Approval } from "@kira/board/Approvals"
import type { Inbox } from "@kira/board/Notices"
import { nameOf } from "./ActivityFeed.ts"
import { whatHappened } from "./InboxPage.ts"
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
} from "./Kira.ts"
import { noticeHref } from "./routes.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { text } from "./text.stylex.ts"

const styles = stylex.create({
	count: { marginInlineStart: "auto", fontSize: text.base, color: color.muted },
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

const unreadOf = (inbox: Inbox | undefined, which: "all" | "mention" | "assigned" = "all") =>
	inbox?.unread[which] ?? 0

/** Held commands still waiting for a yes: they need someone as much as an unread mention. */
const waitingOf = (approvals: ReadonlyArray<Approval> | undefined) =>
	(approvals ?? []).filter((approval) => approval.state === "asked").length

/** How many notices are unread, beside an inbox link; nothing when none are. */
export const InboxCount = Html.component({
	name: "InboxCount",
	props: Schema.Struct({ which: Schema.Literals(["all", "mention", "assigned", "approvals"]) }),
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({ Noop: {} }),
	queries: {
		inbox: { query: InboxOf, args: () => ({}) },
		approvals: { query: ApprovalsOf, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const waiting = waitingOf(Option.getOrUndefined(AsyncResult.value(h.queries.approvals)))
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

const InboxDotMessage = UiSchema.TaggedEnum({
	Shown: { visible: Schema.Boolean },
	Refreshed: {},
	/** the newest unread notice, each time a newer one comes in */
	Newest: { id: Schema.Int, at: Schema.Int },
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
 * A blue dot on the rail's Inbox while anything in the inbox is unread or a
 * held command waits. It reads both again when the tab comes back: a held
 * command moves no pulse.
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
		approvals: { query: ApprovalsOf, args: () => ({}) },
		notify: { query: NotifySettingsOf, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({ visible: true, heard: null }),
	update: ($, message) =>
		InboxDotMessage.match(message, {
			Shown: ({ visible }) =>
				visible
					? $.evolve({ visible }).run(
							RefreshInbox.make({}).pipe(Command.as(InboxDotMessage.Refreshed())),
						)
					: $.evolve({ visible }),
			Refreshed: () => $.model,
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
						href: noticeHref("all", String(notice.id)),
						tag: `kira-notice-${notice.id}`,
					}).pipe(Command.as(InboxDotMessage.Refreshed())),
				)
			},
		}),
	subscriptions: ($) => {
		const newest = newestOf(Option.getOrUndefined(AsyncResult.value($.queries.inbox)))
		return [
			HtmlSubscription.onVisibility((visible: boolean) => InboxDotMessage.Shown({ visible })),
			newest !== undefined &&
				Subscription.make("newest-notice", [newest.id, newest.at], (deps: ReadonlyArray<unknown>) =>
					Stream.make(InboxDotMessage.Newest({ id: Number(deps[0]), at: Number(deps[1]) })),
				),
		]
	},
	view: (h) =>
		unreadOf(Option.getOrUndefined(AsyncResult.value(h.queries.inbox))) +
			waitingOf(Option.getOrUndefined(AsyncResult.value(h.queries.approvals))) ===
		0
			? h.span.attrs({ hidden: "" })
			: h.span.attrs({ "aria-hidden": "true", ...sx(styles.dot) }),
})
