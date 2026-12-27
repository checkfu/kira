import type { DelegationState } from "@kira/board/BotDelegations"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Html } from "effect/ui/html"
import { NamedBotFace } from "./bots/NamedFace.ts"
import { IssueDelegationOf } from "./Kira.ts"
import { quiet } from "./QuietRow.ts"
import { botChatHref } from "./routes.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

// Under an issue's description: where the work stands, when the bot given it works on it in a chat of
// its own. A line of its own, as its sessions and pull requests are.

const styles = stylex.create({
	line: {
		margin: 0,
		fontSize: font.sm,
		color: color.muted,
		overflowWrap: "anywhere",
	},
	link: { color: { default: color.muted, ":hover": color.fg } },
})

/** What the line says, in the person's words; the run it links to is the chat's. */
export const delegationWords = (state: DelegationState): string => {
	switch (state.state) {
		case "paused":
			return `Paused: ${state.bot} will not start`
		case "not_started":
			return `${state.bot} did not start`
		case "queued":
			return `${state.bot} is queued`
		case "working":
			return `${state.bot} is working on it`
		case "waiting":
			return `Waiting for you: ${state.bot} needs an answer`
		case "done":
			return state.said === null ? `Done: ${state.bot} has answered` : `Done: ${state.said}`
	}
}

export const IssueDelegateState = Html.component({
	name: "IssueDelegateState",
	props: Schema.Struct({
		issue: Schema.String,
		/** the bot it is given to, for its face */
		bot: Schema.NullOr(Schema.String),
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: { state: { query: IssueDelegationOf, args: ({ props }) => ({ id: props.issue }) } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const state = Option.getOrNull(stillOpen(h.queries.state))
		if (state === null) {
			return h.div
		}
		return h.p
			.attrs({ role: "status", ...sx(styles.line, quiet.full) })
			.children(
				h.props.bot !== null &&
					NamedBotFace(h, { key: "face", props: { bot: h.props.bot, work: state.state } }),
				delegationWords(state),
				state.chat !== null &&
					h.span.children(
						" · ",
						h.a
							.attrs({ href: botChatHref(state.chat), ...sx(styles.link) })
							.children("Open the run"),
					),
			)
	},
})
