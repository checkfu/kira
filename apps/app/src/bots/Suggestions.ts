import { SuggestionAnswer } from "@kira/board/BotSuggestions"
import type { BotSuggestion } from "@kira/board/BotSuggestions"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import {
	AnswerSuggestion,
	BotCheckIn,
	BotSuggestions,
	GetMe,
	prefixShown,
	SetBotCheckIn,
	settledAs,
} from "../Kira.ts"
import { issueHref } from "../routes.ts"
import { capitalized, cronWords } from "../ScheduleWords.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, weight } from "../ui/uicontext/components/tokens.stylex.ts"
import { part } from "./parts.ts"

// What a bot suggests, as cards in its conversation: a task it would do on its own, or an issue it
// would take. Each is added or dismissed with one press, and either can be undone from the card for
// an hour. And the switch that makes a bot the one that checks in each weekday morning.

const styles = stylex.create({
	list: {
		display: "flex",
		flexDirection: "column",
		gap: 8,
		// clear of the box its person writes in, which comes next
		marginBlockEnd: 12,
	},
	card: {
		display: "flex",
		flexDirection: "column",
		gap: 8,
		paddingBlock: 12,
		paddingInline: 12,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
	},
	title: { fontSize: font.base, fontWeight: weight.medium, color: color.fg },
	issue: { color: color.fg, textDecoration: { default: "none", ":hover": "underline" } },
	words: {
		margin: 0,
		fontSize: font.base,
		lineHeight: 1.5,
		color: color.fg,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	buttons: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 4 },
	// an answered card: one quiet line, not a card, with the way back
	answered: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		minWidth: 0,
		paddingInline: 4,
	},
	answeredWords: {
		flexShrink: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	answeredState: { flexShrink: 0 },
	checkIn: { display: "flex", flexDirection: "column", gap: 4, marginBlockEnd: 16 },
})

/** What its two buttons say, and what the card says once one was pressed. */
const WORDS = {
	Task: {
		add: "Add",
		dismiss: "Dismiss",
		added: "Added to its automations",
		dismissed: "Dismissed",
	},
	Work: {
		add: "Go ahead",
		dismiss: "Not now",
		added: "Given to it: it starts on it now",
		dismissed: "You said not now",
	},
} as const

/** Where an answer stands: none asked, one on its way (one card's at a time), or why it was not taken. */
const Answering = Schema.Union([
	Schema.TaggedStruct("Idle", {}),
	Schema.TaggedStruct("Answering", { id: Schema.String }),
	Schema.TaggedStruct("Failed", { reason: Schema.String }),
])
const RESTING = { _tag: "Idle" } as const

const SuggestionsMessage = UiSchema.TaggedEnum({
	Answered: { id: Schema.String, answer: SuggestionAnswer },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

export const Suggestions = Html.component({
	name: "BotSuggestions",
	props: Schema.Struct({ bot: Schema.String }),
	model: Schema.Struct({ answer: Answering }),
	message: SuggestionsMessage,
	restore: () => ({ answer: RESTING }),
	queries: {
		suggestions: { query: BotSuggestions, args: ({ props }) => ({ bot: props.bot }) },
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({ answer: RESTING }),
	update: ($, message) =>
		SuggestionsMessage.match(message, {
			Answered: ({ id, answer }) =>
				$.model.answer._tag === "Answering"
					? $.model
					: $.evolve({ answer: { _tag: "Answering", id } }).run(
							AnswerSuggestion.make({ id, answer }).pipe(
								settledAs((reason) => SuggestionsMessage.Settled({ reason })),
							),
						),
			Settled: ({ reason }) =>
				$.evolve({ answer: reason === null ? RESTING : { _tag: "Failed", reason } }),
		}),
	view: (h, model) => {
		const cards = Option.getOrElse(AsyncResult.value(h.queries.suggestions), () => [])
		const prefix = prefixShown(h.queries.me)
		if (cards.length === 0 && model.answer._tag !== "Failed") {
			return h.div.attrs({ hidden: "" })
		}
		const button = (card: BotSuggestion, answer: SuggestionAnswer, words: string) =>
			Button(h, { size: "sm", ...(answer === "add" ? {} : { emphasis: "ghost" as const }) })
				.attrs({
					type: "button",
					"aria-label": `${words}: ${titleOf(card, prefix)}`,
					disabled: model.answer._tag === "Answering" ? "" : undefined,
				})
				.on("click", SuggestionsMessage.Answered({ id: card.id, answer }))
				.children(words)
		return h.section.attrs({ "aria-label": "Suggestions", ...sx(styles.list) }).children(
			...cards.map((card) => {
				const words = WORDS[card.of._tag]
				// answered, it is one quiet line: what was said, of what, and Undo
				if (card.state !== "open") {
					return h.div
						.key(card.id)
						.attrs(sx(styles.answered))
						.children(
							h.span
								.attrs({ role: "status", ...sx(part.hint, styles.answeredState) })
								.children(words[card.state]),
							h.span.attrs(sx(part.hint, styles.answeredWords)).children(titleOf(card, prefix)),
							button(card, "undo", "Undo"),
						)
				}
				return h.div
					.key(card.id)
					.attrs(sx(styles.card))
					.children(
						card.of._tag === "Task"
							? h.span.attrs(sx(styles.title)).children("Suggested automation")
							: h.span.attrs(sx(styles.title)).children(
									"I can take ",
									h.a
										.attrs({
											href: issueHref(prefix, card.of),
											...sx(styles.issue),
										})
										.children(`${prefix}-${card.of.number} ${card.of.title}`),
								),
						h.p.attrs(sx(styles.words)).children(card.words),
						card.of._tag === "Task" &&
							h.span
								.attrs(sx(part.hint))
								.children(
									`${capitalized(cronWords(card.of.cron))} (${card.of.timezone}). ${card.why}`,
								),
						h.div
							.attrs(sx(styles.buttons))
							.children(button(card, "add", words.add), button(card, "dismiss", words.dismiss)),
					)
			}),
			model.answer._tag === "Failed" &&
				InlineNotice(h, { tone: "danger", text: model.answer.reason }),
		)
	},
})

/** A card as its buttons name it: the task's words, or the issue. */
const titleOf = (card: BotSuggestion, prefix: string): string =>
	card.of._tag === "Task" ? card.words : `${prefix}-${card.of.number} ${card.of.title}`

const CheckInMessage = UiSchema.TaggedEnum({
	Toggled: { on: Schema.Boolean },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

/** The switch for a bot's check-in, with what turning it on means. */
export const CheckIn = Html.component({
	name: "BotCheckIn",
	props: Schema.Struct({ bot: Schema.String, name: Schema.String }),
	model: Schema.Struct({ asked: Asked }),
	message: CheckInMessage,
	restore: (model) => ({ asked: askedAtRest(model.asked) }),
	queries: { checkIn: { query: BotCheckIn, args: ({ props }) => ({ bot: props.bot }) } },
}).make({
	init: () => ({ asked: IDLE }),
	update: ($, message) =>
		CheckInMessage.match(message, {
			Toggled: ({ on }) =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							SetBotCheckIn.make({
								bot: $.props.bot,
								on,
								timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
							}).pipe(settledAs((reason) => CheckInMessage.Settled({ reason }))),
						),
			Settled: ({ reason }) => $.evolve({ asked: ended(reason) }),
		}),
	view: (h, model) => {
		const read = Option.getOrUndefined(AsyncResult.value(h.queries.checkIn))
		if (read === undefined) {
			return h.div.attrs({ hidden: "" })
		}
		const { name } = h.props
		const failed = failureOf(model.asked)
		return h.div.attrs(sx(styles.checkIn)).children(
			Switch(h, {
				key: "check-in",
				checked: read.on,
				disabled: isBusy(model.asked),
				size: "sm",
				label: "Check in with me on weekday mornings",
				onToggle: (on) => CheckInMessage.Toggled({ on }),
			}),
			h.span
				.attrs(sx(part.hint))
				.children(
					read.other === null
						? `${name} is then your main bot: it says what needs you, and suggests at most three things.`
						: `${read.other} checks in now. Turn this on and ${name} does instead.`,
				),
			failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
		)
	},
})
