import { SAID_MOST } from "@kira/board/BotReactions"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { BotReplyReactions, ReactToBotReply, settledAs } from "../Kira.ts"
import { Reactions } from "../ui/uicontext/components/Reactions.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"

const styles = stylex.create({
	error: { margin: 0, fontSize: font.xs, color: color.danger },
})

const ReactionsMessage = UiSchema.TaggedEnum({
	Picked: { emoji: Schema.String, on: Schema.Boolean },
	ToggledPicker: { open: Schema.Boolean },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

/** The emoji a person puts on an answer of their bot's. The bot hears of them with the next message. */
export const BotReactions = Html.component({
	name: "BotReactions",
	props: Schema.Struct({
		chat: Schema.String,
		turn: Schema.String,
		/** the answer they go on */
		answer: Schema.String,
		/** false where the conversation is only read: what was put on shows, and nothing changes */
		can: Schema.Boolean,
	}),
	model: Schema.Struct({ picking: Schema.Boolean, error: Schema.NullOr(Schema.String) }),
	message: ReactionsMessage,
	queries: {
		marks: { query: BotReplyReactions, args: ({ props }) => ({ chat: props.chat }) },
	},
}).make({
	init: () => ({ picking: false, error: null }),
	update: ($, message) =>
		ReactionsMessage.match(message, {
			Picked: ({ emoji, on }) =>
				$.evolve({ picking: false, error: null }).run(
					ReactToBotReply.make({
						chat: $.props.chat,
						turn: $.props.turn,
						emoji,
						on,
						said: $.props.answer.trim().slice(0, SAID_MOST).toWellFormed(),
					}).pipe(settledAs((reason) => ReactionsMessage.Settled({ reason }))),
				),
			ToggledPicker: ({ open }) => $.evolve({ picking: open }),
			Settled: ({ reason }) => $.evolve({ error: reason }),
		}),
	view: (h, { picking, error }) =>
		h.div.children(
			Reactions(h, {
				reactions: Option.getOrElse(AsyncResult.value(h.queries.marks), () => [])
					.filter(({ turn }) => turn === h.props.turn)
					.map(({ emoji }) => ({ emoji, count: 1, mine: true })),
				onToggle: (emoji, on) => ReactionsMessage.Picked({ emoji, on }),
				can: h.props.can ? ["react"] : [],
				picker: {
					id: `marks-${h.props.chat}-${h.props.turn}`,
					open: picking,
					onToggle: (open) => ReactionsMessage.ToggledPicker({ open }),
				},
			}),
			error !== null && h.p.attrs({ role: "alert", ...sx(styles.error) }).children(error),
		),
})
