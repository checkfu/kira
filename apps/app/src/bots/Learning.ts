import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import { costWords } from "../CostWords.ts"
import { BotLearning, SetBotLearning, settledAs } from "../Kira.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { part } from "./parts.ts"

const LearningMessage = UiSchema.TaggedEnum({
	Toggled: { on: Schema.Boolean },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	box: { display: "flex", flexDirection: "column", gap: 4, marginBlockEnd: 16 },
})

/** The switch for a bot that keeps what it learns, with what turning it on means and has cost. */
export const Learning = Html.component({
	name: "BotLearning",
	props: Schema.Struct({ bot: Schema.String, name: Schema.String }),
	model: Schema.Struct({ asked: Asked }),
	message: LearningMessage,
	restore: (model) => ({ asked: askedAtRest(model.asked) }),
	queries: { learning: { query: BotLearning, args: ({ props }) => ({ bot: props.bot }) } },
}).make({
	init: () => ({ asked: IDLE }),
	update: ($, message) =>
		LearningMessage.match(message, {
			Toggled: ({ on }) =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							SetBotLearning.make({ bot: $.props.bot, on }).pipe(
								settledAs((reason) => LearningMessage.Settled({ reason })),
							),
						),
			Settled: ({ reason }) => $.evolve({ asked: ended(reason) }),
		}),
	view: (h, model) => {
		const read = Option.getOrUndefined(AsyncResult.value(h.queries.learning))
		if (read === undefined) {
			return h.div.attrs({ hidden: "" })
		}
		const { name } = h.props
		const failed = failureOf(model.asked)
		return h.div.attrs(sx(styles.box)).children(
			Switch(h, {
				key: "learning",
				checked: read.on,
				disabled: isBusy(model.asked),
				size: "sm",
				label: "Keep what it learns",
				onToggle: (on) => LearningMessage.Toggled({ on }),
			}),
			h.span
				.attrs(sx(part.hint))
				.children(
					`Once a conversation has been quiet for ten minutes, ${name}'s model reads what you two said and may add up to five notes here. You can undo each. It costs a little each time, and skips a conversation where ${name} read words from outside.`,
				),
			read.month !== null &&
				h.span
					.attrs(sx(part.hint))
					.children(`Keeping what it learned cost ${costWords(read.month)} this month.`),
			failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
		)
	},
})
