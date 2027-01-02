import * as stylex from "@stylexjs/stylex"
import { QuestionAsked } from "@kira/board/CodeFeed"
import { Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { Button } from "./ui/uicontext/components/Button.ts"
import type { Outcome } from "./ui/uicontext/components/domain/Outcome.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"

// An agent's question to its person, a coding session's or a bot's: its words quoted as the
// agent's, and its choices. Where one may be taken, pressing it is the answer; where several may, Answer
// sends them. Words of one's own have a field, opened by "Something else…". Escape folds it away.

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
	/** a choice pressed: the answer where only one may be taken, else taken or let go */
	Chose: { choice: Schema.String },
	/** none of the choices is it: the field for words of one's own opens */
	OpenedWords: {},
	Said: { text: Schema.String },
	Submitted: {},
	Folded: { folded: Schema.Boolean },
})

const Words = Html.ref("QuestionCard.words", "input")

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
		/** the field for words of one's own was asked for; a question with no choices has it from the start */
		writing: Schema.Boolean,
		folded: Schema.Boolean,
	}),
	message: QuestionMessage,
	events: QuestionEvents,
}).make({
	init: () => ({ chosen: [], said: "", writing: false, folded: false }),
	update: ($, message) =>
		QuestionMessage.match(message, {
			Chose: ({ choice }) => {
				const { chosen, said } = $.model
				if ($.props.question.many !== true) {
					return $.props.onItsWay
						? $.model
						: $.evolve({ chosen: [choice] }).emit(
								QuestionEvents.Answered({ answer: answerOf([choice], said) }),
							)
				}
				return $.evolve({
					chosen: chosen.includes(choice)
						? chosen.filter((each) => each !== choice)
						: [...chosen, choice],
				})
			},
			OpenedWords: () =>
				$.evolve({ writing: true }).run(HtmlCommand.focus(Words, () => Component.noop)),
			Said: ({ text }) => $.evolve({ said: text }),
			Folded: ({ folded }) => $.evolve({ folded }),
			Submitted: () => {
				// a choice refused on its way is not taken with the words written after it
				const answer = answerOf($.props.question.many === true ? $.model.chosen : [], $.model.said)
				return answer === "" || $.props.onItsWay
					? $.model
					: $.emit(QuestionEvents.Answered({ answer }))
			},
		}),
	view: (h, { chosen, said, writing, folded }) => {
		const { question, agent, named, onItsWay, refused, theirs } = h.props
		const many = question.many === true
		const choices = question.choices ?? []
		const writes = writing || choices.length === 0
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
										role: "group",
										"aria-label": many ? "Choose any" : "Choose one",
										...sx(styles.choices),
									})
									.children(
										...choices.map((choice) => {
											const taken = chosen.includes(choice) && (many || onItsWay)
											return Button(h, { size: "sm", emphasis: taken ? "solid" : "outline" })
												.key(`choice:${choice}`)
												.attrs(
													many
														? { role: "checkbox", "aria-checked": taken ? "true" : "false" }
														: {},
												)
												.disabled(!many && onItsWay)
												.on("click", QuestionMessage.Chose({ choice }))
												.children(choice)
										}),
										!writes &&
											Button(h, { size: "sm", emphasis: "ghost" })
												.key("else")
												.on("click", QuestionMessage.OpenedWords())
												.children("Something else…"),
									),
							(many || writes) &&
								h.form
									.attrs(sx(styles.answerRow))
									.on("submit", QuestionMessage.Submitted(), { preventDefault: true })
									.children(
										writes &&
											Input(h, { size: "sm" })
												.ref(Words)
												.attrs({
													type: "text",
													"aria-label": `Your answer to ${named}`,
													placeholder: choices.length > 0 ? "In your own words" : "Your answer",
													maxlength: "2000",
													autocomplete: "off",
												})
												.value(said)
												.on("input", ({ value }) => QuestionMessage.Said({ text: value })),
										Button(h, { size: "sm", tone: "accent", type: "submit" })
											.disabled(onItsWay || answerOf(many ? chosen : [], said) === "")
											.children("Answer"),
									),
							refused !== undefined && InlineNotice(h, { tone: "danger", text: refused }),
						]
					: h.p.attrs(sx(styles.theirs)).children(theirs),
			)
	},
})
