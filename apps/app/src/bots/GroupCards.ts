import { handoffOf } from "@kira/board/CodeFeed"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { handOf, HandoffCard, LiveFrame } from "../BrowserPane.ts"
import { heardIn, turnsOf } from "../CodeRun.ts"
import { BotChatGet } from "../Kira.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { BotChatFiles, ChatFeedOf, SendToBot } from "./Chat.ts"
import { chatCards } from "./ChatCards.ts"

// What one bot of a group holds for its person, over the box they write in: what waits for a yes,
// the browser it asks them to take over, the files it made. Answered here, in the bot's own chat.

const styles = stylex.create({
	cards: { display: "flex", flexDirection: "column", gap: space.sm },
	error: { margin: 0, fontSize: font.sm, color: color.danger },
})

const CardsMessage = UiSchema.TaggedEnum({
	/** the bot is told its person's answer to what it held */
	ToldAnswer: { text: Schema.String },
	TookBrowser: { ask: Schema.String },
	GaveBrowserBack: {},
	Sent: { error: Schema.NullOr(Schema.String) },
})

export const GroupCards = Html.component({
	name: "GroupCards",
	props: Schema.Struct({ chat: Schema.String, bot: Schema.String, name: Schema.String }),
	model: Schema.Struct({
		error: Schema.NullOr(Schema.String),
		/** the ask of the browser its person took over, until they gave it back */
		holding: Schema.NullOr(Schema.String),
	}),
	message: CardsMessage,
	queries: {
		chat: { query: BotChatGet, args: ({ props }) => ({ id: props.chat }) },
		feed: {
			query: ChatFeedOf,
			args: ({ queries }) => {
				const chat = Option.getOrUndefined(AsyncResult.value(queries.chat))
				return chat === undefined || chat.run === null ? undefined : { id: chat.id }
			},
			restore: false,
			dropPrevious: true,
		},
		// read again after each turn that ended
		files: {
			query: BotChatFiles,
			args: ({ props, queries }) => {
				const { events, preview } = heardIn(queries.feed)
				return (Option.getOrUndefined(AsyncResult.value(queries.chat))?.run ?? null) === null
					? undefined
					: {
							id: props.chat,
							turns: turnsOf(events, preview, undefined, "a bot's chat").filter(
								(turn) => turn.endedAt !== null,
							).length,
						}
			},
		},
	},
}).make({
	init: () => ({ error: null, holding: null }),
	update: ($, message) =>
		CardsMessage.match(message, {
			ToldAnswer: ({ text }) =>
				$.evolve({ error: null }).run(
					SendToBot.make({ id: $.props.chat, text, files: [] }).pipe(
						Command.match({
							onSuccess: () => CardsMessage.Sent({ error: null }),
							onFailure: (error: string) => CardsMessage.Sent({ error }),
						}),
					),
				),
			TookBrowser: ({ ask }) => $.evolve({ holding: ask }),
			GaveBrowserBack: () => $.evolve({ holding: null }),
			Sent: ({ error }) => $.evolve({ error }),
		}),
	view: (h, model) => {
		const { chat, bot, name } = h.props
		const { events, preview } = heardIn(h.queries.feed)
		const hand = handOf(handoffOf(events), model.holding)
		return h.div.attrs(sx(styles.cards)).children(
			hand._tag !== "Agent" &&
				HandoffCard(h, {
					key: `handoff:${chat}`,
					props: { kind: "bot", id: chat, who: name, hand },
					onEmit: (event) =>
						event._tag === "Took"
							? CardsMessage.TookBrowser({ ask: event.ask })
							: CardsMessage.GaveBrowserBack(),
				}),
			hand._tag === "Mine" &&
				LiveFrame(h, {
					key: `live:${chat}`,
					props: { kind: "bot", id: chat, title: `The browser ${name} drives` },
				}),
			...chatCards(h, {
				chat,
				bot,
				name,
				files: h.queries.files,
				over: false,
				asked: turnsOf(events, preview, undefined, "a bot's chat").at(-1)?.state === "asked",
				waiting: Option.getOrUndefined(AsyncResult.value(h.queries.chat))?.standing === "waiting",
				onTold: (text) => CardsMessage.ToldAnswer({ text }),
			}),
			model.error !== null &&
				h.p.attrs({ role: "alert", ...sx(styles.error) }).children(model.error),
		)
	},
})
