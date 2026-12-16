import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { InboxCount } from "./InboxCount.ts"
import { InboxNotices, openRow } from "./InboxNotices.ts"
import { onNarrow } from "./Narrow.ts"
import { inboxHref, InboxOpen } from "./routes.ts"
import type { InboxList } from "./routes.ts"
import { sidebarHeading, sidebarLink } from "./Sidebar.ts"
import type { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"

/** The lists as a phone's drawer links to them, each with its count. */
const LINKS: ReadonlyArray<{
	readonly list: InboxList
	readonly name: string
	readonly icon: Parameters<typeof FrameIcon>[1]
	readonly which: "all" | "mention" | "assigned" | "bots" | "approvals"
}> = [
	{ list: "all", name: "All", icon: "inbox", which: "all" },
	{ list: "mentions", name: "Mentions", icon: "chat", which: "mention" },
	{ list: "assigned", name: "Assigned", icon: "person", which: "assigned" },
	{ list: "bots", name: "Bots", icon: "bot", which: "bots" },
	{ list: "approvals", name: "Approvals", icon: "check", which: "approvals" },
]

const InboxSidebarMessage = UiSchema.TaggedEnum({
	/** the window turned narrow, a phone's, or wide */
	ChangedWidth: { narrow: Schema.Boolean },
})

/**
 * The inbox's side column. Beside the page it is the list of notices itself, and the page shows the
 * one that is open. On a phone the list is the page (InboxPage.ts), so the drawer links to its lists.
 */
export const InboxSidebar = Html.component({
	name: "InboxSidebar",
	props: Schema.Struct({
		shows: Schema.Literals(["all", "mentions", "assigned", "bots", "approvals"]),
		open: InboxOpen,
	}),
	model: Schema.Struct({ narrow: Schema.Boolean }),
	message: InboxSidebarMessage,
}).make({
	init: () => ({ narrow: false }),
	update: ($, message) =>
		InboxSidebarMessage.match(message, { ChangedWidth: ({ narrow }) => $.evolve({ narrow }) }),
	subscriptions: () => [onNarrow((narrow) => InboxSidebarMessage.ChangedWidth({ narrow }))],
	view: (h, model) =>
		model.narrow
			? h.div.children(
					sidebarHeading(h, "Inbox"),
					...LINKS.map(({ list, name, icon, which }) =>
						sidebarLink(
							h,
							{ href: inboxHref(list), current: h.props.shows === list, icon, label: name },
							InboxCount(h, { key: `inbox-count:${list}`, props: { which } }),
						),
					),
				)
			: InboxNotices(h, {
					key: "inbox-notices",
					props: { shows: h.props.shows, open: openRow(h.props.open), stands: "beside" },
				}),
})
