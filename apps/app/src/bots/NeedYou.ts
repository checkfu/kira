import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import { BotChatsMine, HostedBots, HostedBotsShared } from "../Kira.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"
import { botsListed } from "./Sidebar.ts"

// How many bots wait on their person, on the main navigation's Bots: the ones the Bots sidebar
// lists under Needs you, counted from the same reading of them.

const styles = stylex.create({
	count: {
		position: "absolute",
		insetBlockStart: 1,
		insetInlineEnd: 1,
		minWidth: 14,
		height: 14,
		paddingInline: 3,
		boxSizing: "border-box",
		display: "grid",
		placeItems: "center",
		borderRadius: 999,
		// the number is drawn as large as its small round allows
		fontSize: 10,
		lineHeight: 1,
		fontWeight: 600,
		fontVariantNumeric: "tabular-nums",
		color: color.panel,
		backgroundColor: color.warning,
		pointerEvents: "none",
	},
})

/** Past this many, "9+": the mark has room for little more. */
const COUNTED = 9

export const BotsNeedYou = Html.component({
	name: "BotsNeedYou",
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		bots: { query: HostedBots, args: () => ({}) },
		shared: { query: HostedBotsShared, args: () => ({}) },
		// read on every page, so only for someone who has a bot to wait on them
		chats: {
			query: BotChatsMine,
			args: ({ queries }) =>
				[queries.bots, queries.shared].some(
					(read) => Option.getOrElse(AsyncResult.value(read), () => []).length > 0,
				)
					? {}
					: undefined,
		},
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const bots = [h.queries.bots, h.queries.shared].flatMap((read) =>
			Option.getOrElse(AsyncResult.value(read), () => []),
		)
		const chats = Option.getOrElse(AsyncResult.value(h.queries.chats), () => [])
		const waiting = botsListed(bots, chats).filter(({ doing }) => doing._tag === "NeedsYou").length
		return waiting === 0
			? h.span.attrs({ hidden: "" })
			: h.span
					.attrs({ "aria-hidden": "true", "data-bots-waiting": "", ...sx(styles.count) })
					.children(waiting > COUNTED ? `${COUNTED}+` : String(waiting))
	},
})
