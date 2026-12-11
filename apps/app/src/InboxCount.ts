import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { Inbox } from "@kira/board/Notices"
import { InboxOf } from "./Kira.ts"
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

/** How many notices are unread, beside an inbox link; nothing when none are. */
export const InboxCount = Html.component({
	name: "InboxCount",
	props: Schema.Struct({ which: Schema.Literals(["all", "mention", "assigned"]) }),
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({ Noop: {} }),
	queries: { inbox: { query: InboxOf, args: () => ({}) } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const unread = unreadOf(
			Option.getOrUndefined(AsyncResult.value(h.queries.inbox)),
			h.props.which,
		)
		return unread === 0
			? h.span.attrs({ hidden: "" })
			: h.span
					.attrs({ "aria-label": `${unread} unread`, ...sx(styles.count) })
					.children(String(unread))
	},
})

/** A blue dot on the rail's Inbox while anything in the inbox is unread. */
export const InboxDot = Html.component({
	name: "InboxDot",
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({ Noop: {} }),
	queries: { inbox: { query: InboxOf, args: () => ({}) } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		unreadOf(Option.getOrUndefined(AsyncResult.value(h.queries.inbox))) === 0
			? h.span.attrs({ hidden: "" })
			: h.span.attrs({ "aria-hidden": "true", ...sx(styles.dot) }),
})
