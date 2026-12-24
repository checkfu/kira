import { chatLifeOf } from "@kira/board/HostedBots"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { heardIn, turnsOf } from "../CodeRun.ts"
import { BotChatCosts, BotChatGet, GetMe, keyPrefixes } from "../Kira.ts"
import { botChatHref } from "../routes.ts"
import { Button, ButtonLink } from "../ui/uicontext/components/Button.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { ChatFeedOf } from "./Chat.ts"
import { shownTurns, turnLook, turnView } from "./TurnView.ts"

// A side question and its answer, beside the conversation it was asked in: read from a chat of its
// own, that knew the conversation as it stood and that the conversation never hears of.

/** The command of the message box that asks one. */
export const ASIDE_COMMAND = {
	name: "aside",
	description: "Ask on the side: this conversation never hears of it",
	hint: "[question]",
}

const BEGINS_ASIDE = /^\s*\/aside(?=\s|$)\s*/u

/** Whether a message begins with the command. */
export const isAside = (text: string): boolean => BEGINS_ASIDE.test(text)

/** The question in a message that began with the command. */
export const asideIn = (text: string): string => text.replace(BEGINS_ASIDE, "").trim()

/** Why a conversation with several bots takes none. */
export const ASIDE_NOT_HERE =
	"A side question is asked of one bot. Ask it in a conversation with that bot alone."

export const ASIDE_NOTE =
	"A side question. The bot knows the conversation up to its last finished answer, only reads, and changes nothing. It is put away after a week."

const styles = stylex.create({
	panel: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	note: { margin: 0, fontSize: font.sm, color: color.muted, lineHeight: 1.5 },
	actions: { display: "flex", flexWrap: "wrap", gap: space.sm },
})

const AsideMessage = UiSchema.TaggedEnum({ ClickedSend: { text: Schema.String } })
const AsideEvents = UiSchema.TaggedEnum({ RequestedSend: { text: Schema.String } })

export const AsidePanel = Html.component({
	name: "AsidePanel",
	props: Schema.Struct({ chat: Schema.String, bot: Schema.String }),
	model: Schema.Struct({}),
	message: AsideMessage,
	events: AsideEvents,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		chat: { query: BotChatGet, args: ({ props }) => ({ id: props.chat }) },
		costs: { query: BotChatCosts, args: ({ props }) => ({ id: props.chat }) },
		// one whose run hasn't started has nothing to follow: it is read again until it has
		feed: {
			query: ChatFeedOf,
			args: ({ queries }) => {
				const chat = Option.getOrUndefined(AsyncResult.value(queries.chat))
				return chat === undefined || chat.run === null ? undefined : { id: chat.id }
			},
			restore: false,
			dropPrevious: true,
		},
	},
}).make({
	init: () => ({}),
	update: ($, message) =>
		AsideMessage.match(message, {
			ClickedSend: ({ text }) => $.set($.model).emit(AsideEvents.RequestedSend({ text })),
		}),
	view: (h) => {
		const chat = Option.getOrUndefined(AsyncResult.value(h.queries.chat))
		const life = chat === undefined ? undefined : chatLifeOf(chat)
		const { events, preview, lost } = heardIn(h.queries.feed)
		const turns = turnsOf(events, preview, undefined, "a bot's chat")
		const last = turns.at(-1)
		const answer =
			last === undefined || last.endedAt === null
				? ""
				: last.items
						.flatMap((item) => (item._tag === "Text" ? [item.body] : []))
						.join("\n\n")
						.trim()
		return h.div.attrs(sx(styles.panel)).children(
			h.p.attrs(sx(styles.note)).children(ASIDE_NOTE),
			life?._tag === "NotStarted"
				? InlineNotice(h, { tone: "danger", text: life.why })
				: turns.length === 0 &&
						h.p
							.attrs({ role: "status", ...sx(styles.note) })
							.children(
								lost
									? `Can't hear ${h.props.bot} right now. kira keeps trying.`
									: `${h.props.bot} is reading your question…`,
							),
			h.div.attrs(sx(turnLook.transcript)).children(
				shownTurns(events, turns, {
					tools: new Map(events.map((event) => [event.id, event.tool])),
					costs: Option.getOrElse(AsyncResult.value(h.queries.costs), () => []),
					madeOf: () => [],
					answerer: undefined,
				}).map((shown) =>
					h.lazy(turnView, shown, h.props.chat, false, keyPrefixes(h.queries.me), false),
				),
			),
			h.div.attrs(sx(styles.actions)).children(
				answer !== "" &&
					Button(h, { size: "sm" })
						.key("send")
						.on("click", AsideMessage.ClickedSend({ text: answer }))
						.children("Send to the conversation"),
				life?._tag !== "NotStarted" &&
					ButtonLink(h, botChatHref(h.props.chat), { size: "sm", emphasis: "ghost" })
						.key("open")
						.children("Ask more"),
			),
		)
	},
})
