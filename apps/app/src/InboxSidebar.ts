import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { InboxCount } from "./InboxCount.ts"
import { InboxNotices, openRow } from "./InboxNotices.ts"
import { onNarrow } from "./Narrow.ts"
import { inboxHref, InboxOpen } from "./routes.ts"
import { sidebarHeading, sidebarLink } from "./Sidebar.ts"

const InboxSidebarMessage = UiSchema.TaggedEnum({
	/** the window turned narrow, a phone's, or wide */
	ChangedWidth: { narrow: Schema.Boolean },
})

/**
 * The inbox's side column. Beside the page it is the list of notices itself, and the page shows the
 * one that is open. On a phone the list is the page (InboxPage.ts), so the drawer links to it.
 */
export const InboxSidebar = Html.component({
	name: "InboxSidebar",
	props: Schema.Struct({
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
					sidebarLink(
						h,
						{ href: inboxHref(), current: false, icon: "inbox", label: "Inbox" },
						InboxCount(h, { key: "inbox-count", props: { which: "all" } }),
					),
				)
			: InboxNotices(h, {
					key: "inbox-notices",
					props: { open: openRow(h.props.open), stands: "beside" },
				}),
})
