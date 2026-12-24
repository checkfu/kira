import * as stylex from "@stylexjs/stylex"
import { QuestionAsked } from "@kira/board/CodeFeed"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Button } from "./ui/uicontext/components/Button.ts"
import type { Outcome } from "./ui/uicontext/components/domain/Outcome.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"

// An agent's question to its person, a coding session's or a bot's: its words quoted as the
// agent's, its choices to take, a field for words of one's own, and one Answer. Escape folds it away.

const styles = stylex.create({
	card: { display: "flex", flexDirection: "column", gap: 6 },
	askedBy: { margin: 0, color: color.muted, fontSize: font.sm },
	// in a quote, so the agent's words are not read as kira's
	quote: {
		margin: 0,
		paddingInline: 12,
		paddingBlock: 4,
		borderInlineStartWidth: 2,
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.line,
		color: color.fg,
		fontSize: font.base,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	choices: { display: "flex", flexWrap: "wrap", gap: 6 },
	answerRow: { display: "flex", gap: 8, alignItems: "center" },
	theirs: { margin: 0, color: color.muted, fontSize: font.sm },
})

/** The words an answer is sent as: the choices taken, then what was typed. */
export const answerOf = (chosen: ReadonlyArray<string>, typed: string): string =>
	[...chosen, typed.trim()].filter((part) => part !== "").join(", ")

/** How an answer to this question stands, for its card: on its way, or refused with why. */
export const answering = (outcome: Outcome | null, ask: string) => ({
	onItsWay: outcome?._tag === "Pending" && outcome.request === ask,
	...(outcome?._tag === "Refused" && outcome.request === ask ? { refused: outcome.reason } : {}),
})

const QuestionMessage = UiSchema.TaggedEnum({
	/** a choice taken or let go; where only one may be, it replaces the one taken */
	Chose: { choice: Schema.String },
	Said: { text: Schema.String },
	Submitted: {},
	Folded: { folded: Schema.Boolean },
})

const QuestionEvents = UiSchema.TaggedEnum({ Answered: { answer: Schema.String } })

export const QuestionCard = Html.component({
	name: "QuestionCard",
	props: Schema.Struct({
		question: QuestionAsked,
		/** the agent as a sentence starts with it, and as one names it further on */
		agent: Schema.String,
		named: Schema.String,
		/** an answer is on its way */
		onItsWay: Schema.Boolean,
		/** why the last answer was not taken */
		refused: Schema.optionalKey(Schema.String),
		/** whose it is to answer, said in the answer's place to anyone else */
		theirs: Schema.optionalKey(Schema.String),
	}),
	model: Schema.Struct({
		chosen: Schema.Array(Schema.String),
		said: Schema.String,
		folded: Schema.Boolean,
	}),
	message: QuestionMessage,
	events: QuestionEvents,
}).make({
	init: () => ({ chosen: [], said: "", folded: false }),
	update: ($, message) =>
		QuestionMessage.match(message, {
			Chose: ({ choice }) => {
				const { chosen } = $.model
				return $.evolve({
					chosen: chosen.includes(choice)
						? chosen.filter((each) => each !== choice)
						: $.props.question.many === true
							? [...chosen, choice]
							: [choice],
				})
			},
			Said: ({ text }) => $.evolve({ said: text }),
			Folded: ({ folded }) => $.evolve({ folded }),
			Submitted: () => {
				const answer = answerOf($.model.chosen, $.model.said)
				return answer === "" || $.props.onItsWay
					? $.model
					: $.emit(QuestionEvents.Answered({ answer }))
			},
		}),
	view: (h, { chosen, said, folded }) => {
		const { question, agent, named, onItsWay, refused, theirs } = h.props
		const many = question.many === true
		const choices = question.choices ?? []
		if (folded) {
			return h.div.attrs(sx(styles.card)).children(
				Button(h, { size: "sm", emphasis: "outline" })
					.on("click", QuestionMessage.Folded({ folded: false }))
					.children(`Show ${named}'s question`),
			)
		}
		return h.div
			.attrs({ role: "group", "aria-label": `A question from ${named}`, ...sx(styles.card) })
			.on("keydown", ({ key, composing }) =>
				key === "Escape" && !composing ? QuestionMessage.Folded({ folded: true }) : undefined,
			)
			.children(
				h.p.attrs(sx(styles.askedBy)).children(`${agent} asks:`),
				h.blockquote.attrs(sx(styles.quote)).children(question.question),
				theirs === undefined
					? [
							choices.length > 0 &&
								h.div
									.attrs({
										role: many ? "group" : "radiogroup",
										"aria-label": many ? "Choose any" : "Choose one",
										...sx(styles.choices),
									})
									.children(
										...choices.map((choice) =>
											Button(h, {
												size: "sm",
												emphasis: chosen.includes(choice) ? "solid" : "outline",
											})
												.key(`choice:${choice}`)
												.attrs({
													role: many ? "checkbox" : "radio",
													"aria-checked": chosen.includes(choice) ? "true" : "false",
												})
												.on("click", QuestionMessage.Chose({ choice }))
												.children(choice),
										),
									),
							h.form
								.attrs(sx(styles.answerRow))
								.on("submit", QuestionMessage.Submitted(), { preventDefault: true })
								.children(
									Input(h, { size: "sm" })
										.attrs({
											type: "text",
											"aria-label": `Your answer to ${named}`,
											placeholder: choices.length > 0 ? "Or in your own words" : "Your answer",
											maxlength: "2000",
											autocomplete: "off",
										})
										.value(said)
										.on("input", ({ value }) => QuestionMessage.Said({ text: value })),
									Button(h, { size: "sm", tone: "accent", type: "submit" })
										.disabled(onItsWay || answerOf(chosen, said) === "")
										.children("Answer"),
								),
							refused !== undefined && InlineNotice(h, { tone: "danger", text: refused }),
						]
					: h.p.attrs(sx(styles.theirs)).children(theirs),
			)
	},
})
