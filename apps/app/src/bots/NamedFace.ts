import { DelegationState } from "@kira/board/BotDelegations"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import { BotChatsMine, HostedBots, HostedBotsShared } from "../kira.ts"
import { nowOf, nowSource } from "../Now.ts"
import { botDoing } from "./Doing.ts"
import type { BotDoing } from "./Doing.ts"
import { BotFace } from "./Face.ts"

// The face of a bot named away from its own pages: in a message, beside what it wrote, under an
// issue given to it. It reads what the Bots sidebar reads, so a page that names ten asks once.

const styles = stylex.create({
	// sits on the line of words it is in
	inline: { verticalAlign: "text-bottom", marginInlineEnd: 3 },
})

const Work = DelegationState.fields.state

/** What a bot given an issue is doing on that issue: anyone's bot, whoever reads it. */
const doingOn = (work: typeof Work.Type): BotDoing => {
	switch (work) {
		case "working":
			return { _tag: "Working", step: null, since: null }
		case "waiting":
			return { _tag: "NeedsYou" }
		case "paused":
			return { _tag: "Paused" }
		case "queued":
		case "done":
			return { _tag: "Resting" }
	}
}

/**
 * Nothing for a bot with no face the reader may see: an app someone connected, or a teammate's bot
 * that isn't shared with them.
 */
export const NamedBotFace = Html.component({
	name: "NamedBotFace",
	props: Schema.Struct({
		bot: Schema.String,
		/** how its work stands on the one issue it is drawn under; else how it stands with the reader */
		work: Schema.optional(Work),
	}),
	reads: { now: nowSource },
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		bots: { query: HostedBots, args: () => ({}) },
		shared: { query: HostedBotsShared, args: () => ({}) },
		chats: { query: BotChatsMine, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const { bot: id, work } = h.props
		const bot = [
			...Option.getOrElse(AsyncResult.value(h.queries.bots), () => []),
			...Option.getOrElse(AsyncResult.value(h.queries.shared), () => []),
		].find((each) => each.id === id)
		if (bot === undefined) {
			return h.span
		}
		const chats = Option.getOrElse(AsyncResult.value(h.queries.chats), () => [])
		return BotFace(h, {
			bot,
			size: "xs",
			doing:
				work === undefined
					? botDoing(
							bot,
							chats.filter((chat) => chat.bot === id),
						)
					: doingOn(work),
			now: nowOf(h),
			style: styles.inline,
		})
	},
})
