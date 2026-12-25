import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Html } from "effect/ui/html"
import { Channels } from "./Kira.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

const styles = stylex.create({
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

/** The dot on a rail's button: something new is there, and how much is said inside. */
export const railDot = <M>(h: Html.H<M>, of: "chat" | "bots") =>
	h.span.attrs({ "aria-hidden": "true", "data-dot": of, ...sx(styles.dot) })

/**
 * A dot on the rail's Chat while any channel or conversation holds something new to its reader, or
 * calls them: their own bot's call is not counted as new.
 * One they muted waits until they look: it tells them only of a mention (which is in the inbox).
 */
export const ChatDot = Html.component({
	name: "ChatDot",
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: { channels: { query: Channels, args: () => ({ archived: false }) } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		Option.getOrElse(stillOpen(h.queries.channels), () => []).some(
			(channel) => (channel.unread > 0 || channel.mentions > 0) && !channel.muted,
		)
			? railDot(h, "chat")
			: h.span.attrs({ hidden: "" }),
})
