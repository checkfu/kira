import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { BotChoice, BotId } from "@kira/board/Bots"
import { Asked, ended, failureOf, IDLE } from "../Asked.ts"
import { Bots, SetHostedBot, settledAs } from "../Kira.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { part } from "./parts.ts"

// What a person chooses about a bot they made here, on that bot's own page: pause it, let it
// change things, trust what it writes. The same choices a connected app has in its list; a bot
// made here is not an app that signed in, so it is not in that list.

const ChoicesMessage = UiSchema.TaggedEnum({
	Toggled: { choice: BotChoice, to: Schema.Boolean },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: 8 },
	switches: { display: "flex", flexWrap: "wrap", columnGap: 24, rowGap: 6 },
})

/** What each choice means, said under the switches for the one that is not the usual. */
const SAYS = {
	paused: (name: string) =>
		`${name} is paused: it answers no chat, and its tasks and automations wait until you resume it.`,
	readOnly: (name: string) =>
		`${name} may only read: it can still post messages, and it can't run an automation.`,
	untrusted: (name: string) =>
		`What ${name} writes is marked as from outside while it isn't trusted.`,
}

/** One bot's pause, write and trust switches, for its person. */
export const BotChoices = Html.component({
	name: "BotChoices",
	reads: { locale: localeSource },
	props: Schema.Struct({ bot: Schema.String, name: Schema.String }),
	model: Schema.Struct({
		/** the last choice asked here that did not happen */
		asked: Asked,
	}),
	message: ChoicesMessage,
	queries: { bots: { query: Bots, args: () => ({}) } },
}).make({
	init: () => ({ asked: IDLE }),
	update: ($, message) =>
		ChoicesMessage.match(message, {
			Toggled: ({ choice, to }) =>
				$.evolve({ asked: IDLE }).run(
					SetHostedBot.make({ id: BotId.make($.props.bot), choice, to }).pipe(
						settledAs((reason) => ChoicesMessage.Settled({ reason })),
					),
				),
			Settled: ({ reason }) => $.evolve({ asked: ended(reason) }),
		}),
	view: (h, model) => {
		const bot = Option.getOrElse(AsyncResult.value(h.queries.bots), () => []).find(
			(each) => each.id === h.props.bot,
		)
		// not read yet, or not this reader's: nothing to choose
		if (bot === undefined) {
			return h.div.attrs(sx(styles.root))
		}
		const name = h.props.name
		const choice = (which: "paused" | "mayWrite" | "trusted", label: string) =>
			Switch(h, {
				key: which,
				size: "sm",
				checked: bot[which],
				label,
				onToggle: (to) => ChoicesMessage.Toggled({ choice: which, to }),
			})
		const failure = failureOf(model.asked)
		return h.div
			.attrs(sx(styles.root))
			.children(
				failure !== null && InlineNotice(h, { tone: "danger", text: failure }),
				h.div
					.attrs(sx(styles.switches))
					.children(
						choice("paused", "Pause"),
						choice("mayWrite", "Let it change things"),
						choice("trusted", "Trust"),
					),
				bot.paused && h.p.attrs(sx(part.hint)).children(SAYS.paused(name)),
				!bot.mayWrite && h.p.attrs(sx(part.hint)).children(SAYS.readOnly(name)),
				!bot.trusted && h.p.attrs(sx(part.hint)).children(SAYS.untrusted(name)),
			)
	},
})
