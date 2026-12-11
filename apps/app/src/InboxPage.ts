import type { InboxNotice } from "@kira/board/Notices"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { nameOf } from "./ActivityFeed.ts"
import {
	actorsOf,
	Agents,
	failureText,
	GetMe,
	InboxOf,
	MarkNotice,
	People,
	prefixShown,
} from "./Kira.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { AppRoute } from "./routes.ts"
import { SegmentedControl } from "./ui/uicontext/components/SegmentedControl.ts"
import type { Actor } from "./Task.ts"
import { PageBar } from "./ui/uicontext/components/AppFrame.ts"
import { Inbox } from "./ui/uicontext/components/Inbox.ts"
import type { InboxItem } from "./ui/uicontext/components/Inbox.core.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { ListPageKeys } from "./ui/uicontext/components/CollectionFocus.ts"

const styles = stylex.create({
	page: { display: "flex", flexDirection: "column", minHeight: 0, height: "100%" },
	filters: {
		display: "flex",
		width: "100%",
		maxWidth: 820,
		marginInline: "auto",
		paddingBlockStart: 12,
		paddingInline: 8,
		boxSizing: "border-box",
	},
	body: {
		display: "flex",
		flexDirection: "column",
		width: "100%",
		maxWidth: 820,
		marginInline: "auto",
		minHeight: 0,
		flexGrow: 1,
		boxSizing: "border-box",
		paddingBlock: 8,
	},
})

/** What happened, in the words a row says it: "Ada mentioned you". */
export const whatHappened = (notice: InboxNotice, who: string) => {
	const more = notice.count > 1 ? ` · ${notice.count} new` : ""
	const via = notice.via === null ? "" : ` via ${notice.via}`
	const said = {
		mention: `${who}${via} mentioned you`,
		assigned: `${who}${via} assigned it to you`,
		lead: `${who}${via} finished the last open task`,
		update: `${who}${via} posted an update`,
		status: `${who}${via} changed its status`,
		reply: `${who}${via} replied`,
	}[notice.reason]
	return `${said}${more}`
}

/** A notice as an inbox row: its subject, what happened, and a link to it. */
const rowOf = (notice: InboxNotice, prefix: string, actors: ReadonlyArray<Actor>): InboxItem => {
	const task = notice.subjectType === "task" && notice.number !== null
	const via = notice.via === null ? null : nameOf(actors, notice.via)
	return {
		id: String(notice.id),
		title: notice.title,
		summary: whatHappened({ ...notice, via }, nameOf(actors, notice.by)),
		...(notice.excerpt === null ? {} : { detail: notice.excerpt }),
		...(task ? { prefix: `${prefix}-${notice.number}` } : {}),
		// it opens beside the inbox; the panel links to its own page
		href: AppRoute.print(AppRoute.InboxNotice({ params: { notice: String(notice.id) } })),
		at: new Date(notice.at).toISOString(),
		read: notice.state !== "unread",
	}
}

/** A filter's unread count after its name; nothing when none. */
const counted = (count: number) => (count === 0 ? "" : ` ${count}`)

/** Which rows the inbox shows: all, or one reason's. */
const InboxFilter = Schema.Literals(["all", "mention", "assigned"])
type InboxFilter = typeof InboxFilter.Type

const InboxPageMessage = UiSchema.TaggedEnum({
	PickedFilter: { filter: Schema.String },
	Opened: { item: Schema.String },
	Read: { items: Schema.Array(Schema.String), read: Schema.Boolean },
	Done: { item: Schema.String },
	Marked: { reason: Schema.NullOr(Schema.String) },
})

/**
 * The signed-in person's inbox: what needs them, newest first. Opening a row
 * goes to its task or project and marks it read; done takes it out until
 * something new happens there.
 */
export const InboxPage = Html.component({
	name: "InboxPage",
	props: Schema.Struct({ open: Schema.NullOr(Schema.String) }),
	model: Schema.Struct({ filter: InboxFilter }),
	message: InboxPageMessage,
	queries: {
		inbox: { query: InboxOf, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		agents: { query: Agents, args: () => ({}) },
	},
}).make({
	init: () => ({ filter: "all" as const }),
	update: ($, message) => {
		const mark = (item: string, state: "read" | "unread" | "done") =>
			MarkNotice.make({ id: Number(item), state }).pipe(
				Command.match({
					onSuccess: () => InboxPageMessage.Marked({ reason: null }),
					onFailure: (failure) => InboxPageMessage.Marked({ reason: failureText(failure) }),
				}),
			)
		return InboxPageMessage.match(message, {
			PickedFilter: ({ filter }) =>
				$.evolve({ filter: Schema.is(InboxFilter)(filter) ? filter : "all" }),
			// the row is a link: the page it names opens on its own
			Opened: ({ item }) => $.run(mark(item, "read")),
			Read: ({ items, read }) => {
				const [first, ...rest] = items.map((item) => mark(item, read ? "read" : "unread"))
				return first === undefined ? $.model : $.run(first, ...rest)
			},
			Done: ({ item }) => $.run(mark(item, "done")),
			Marked: ({ reason }) =>
				reason === null
					? $.model
					: $.send(ToastProvider, showToast({ id: "inbox", title: reason, variant: "danger" })),
		})
	},
	head: () => [Head.title("Inbox")],
	view: (h, model) => {
		const inbox = Option.getOrUndefined(AsyncResult.value(h.queries.inbox))
		const shown = (inbox?.entries ?? []).filter(
			(notice) => model.filter === "all" || notice.reason === model.filter,
		)
		const failed = AsyncResult.isFailure(h.queries.inbox) && inbox === undefined
		const prefix = prefixShown(h.queries.me)
		const actors = actorsOf(h.queries.people, h.queries.agents)
		return h.div.attrs(sx(styles.page)).children(
			PageBar(h, { trail: [{ label: "Inbox" }] }),
			h.div.attrs(sx(styles.filters)).children(
				SegmentedControl(h, {
					key: "inbox-filter",
					label: "Show",
					value: model.filter,
					size: "sm",
					options: [
						{ value: "all", label: `All${counted(inbox?.unread.all ?? 0)}` },
						{ value: "mention", label: `Mentions${counted(inbox?.unread.mention ?? 0)}` },
						{ value: "assigned", label: `Assigned${counted(inbox?.unread.assigned ?? 0)}` },
					],
					onChange: (filter) => InboxPageMessage.PickedFilter({ filter }),
				}),
			),
			h.div
				.attrs(sx(styles.body))
				.onMount(ListPageKeys())
				.children(
					failed
						? NotLoaded(h, { key: "inbox-failed", props: { what: "your inbox" } })
						: Inbox(h, {
								key: "inbox",
								props: {
									label: "Inbox",
									items: shown.map((notice) => rowOf(notice, prefix, actors)),
									current: h.props.open,
									now: new Date().toISOString(),
									loading: inbox === undefined,
									preview: "two-lines",
									empty:
										"Nothing needs you. Mentions, assignments and replies on what you follow show here.",
								},
								onEmit: only({
									RequestedOpen: ({ item }) => InboxPageMessage.Opened({ item }),
									RequestedRead: ({ items, read }) => InboxPageMessage.Read({ items, read }),
									RequestedDone: ({ item }) => InboxPageMessage.Done({ item }),
								}),
							}),
				),
		)
	},
})
