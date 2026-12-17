import * as stylex from "@stylexjs/stylex"
import {
	ASK_TOOL,
	HANDOFF_TOOL,
	PROPOSE_PLAN_TOOL,
	proposedPlanOf,
	questionOf,
} from "@kira/board/CodeFeed"
import type { QuestionAsked } from "@kira/board/CodeFeed"
import { Effect, Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { AnswerCodeAsk, AnswerCodePlan, AnswerCodeQuestion, CodeAsks } from "./CodeRun.ts"
import type { CodeAsk } from "./CodeRun.ts"
import { nameOf, People } from "./Kira.ts"
import { peopleOf } from "./kira/Selectors.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Approval } from "./ui/uicontext/components/Approval.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { Prose } from "./ui/uicontext/components/Prose.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"

// What a coding session's agent waits on a yes for, on the agents' host: each tool call it stopped
// to ask about, the tool and a short reading of what it would run, for the session's person to
// allow, or deny with a reason the agent is told. Anyone else sees what it waits on, and whose
// yes it is. The same card a bot's held change is answered with.

const styles = stylex.create({
	// the agent's question: its words in a quote, so they are not read as Kira's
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
	// the plan is markdown, set as the conversation's own text is: its blocks space themselves
	plan: { whiteSpace: "normal" },
	askedBy: { margin: 0, color: color.muted, fontSize: font.sm },
	choices: { display: "flex", flexWrap: "wrap", gap: 6 },
	answerRow: { display: "flex", gap: 8, alignItems: "center" },
	// set off from the box it stands over
	list: { display: "flex", flexDirection: "column", gap: 8, marginBlockEnd: 8 },
	ask: { display: "flex", flexDirection: "column", gap: 6 },
	late: { margin: 0, color: color.muted, fontSize: font.sm },
})

/**
 * What a call to one of the host's tools does, in words: what the agent wants to do, and what
 * the line under it is. A tool not named here is said by its name.
 */
/** What a call does: what the agent wants to do, and the label of the line under it. */
export interface Doing {
	readonly wants: string
	readonly label: string
}

export const doingOf = (tool: string): Doing => {
	switch (tool) {
		case "bash": {
			return { wants: "run a command", label: "Runs" }
		}
		case "write": {
			return { wants: "write a file", label: "Writes" }
		}
		case "edit": {
			return { wants: "edit a file", label: "Edits" }
		}
		case "delete": {
			return { wants: "delete a file", label: "Deletes" }
		}
		case "copy_file": {
			return { wants: "copy a file", label: "Copies" }
		}
		default: {
			return { wants: `use ${tool}`, label: "With" }
		}
	}
}

const CHOICES = [
	{ id: "allow", label: "Allow", answered: "Allowed", primary: true },
	{ id: "deny", label: "Deny", answered: "Denied", dismiss: true },
] as const

/** The most of a tool call's input the card reads out. */
export const READING_LENGTH = 160

/** The words a tool call's input names what it acts on with, where it has them. */
const Given = Schema.Struct({
	command: Schema.optional(Schema.String),
	cmd: Schema.optional(Schema.String),
	path: Schema.optional(Schema.String),
	file_path: Schema.optional(Schema.String),
	url: Schema.optional(Schema.String),
	query: Schema.optional(Schema.String),
})

/**
 * What a tool call would do, in a line: the command, path or address it was given when it was
 * given one, else its input as compact JSON, or as it is when it isn't JSON; cut to
 * `READING_LENGTH`.
 */
export const readingOf = (input: string): string => {
	const given = Option.getOrUndefined(Schema.decodeOption(Schema.fromJsonString(Given))(input))
	const named =
		given === undefined
			? undefined
			: [given.command, given.cmd, given.path, given.file_path, given.url, given.query].find(
					(value) => value !== undefined && value.trim() !== "",
				)
	const compact = Option.getOrElse(
		Option.map(Schema.decodeOption(Schema.fromJsonString(Schema.Json))(input), (json) =>
			typeof json === "string" ? json : JSON.stringify(json),
		),
		() => input,
	)
	const text = (named ?? compact).replaceAll(/\s+/gu, " ").trim()
	return text.length > READING_LENGTH ? `${text.slice(0, READING_LENGTH - 1)}…` : text
}

/** The words an answer to the agent's question is sent as: the choices taken, then what was typed. */
export const answerOf = (chosen: ReadonlyArray<string>, typed: string): string =>
	[...chosen, typed.trim()].filter((part) => part !== "").join(", ")

const HostAsksMessage = UiSchema.TaggedEnum({
	/** a choice of the agent's question taken or let go; with `many` not, it replaces the one taken */
	Chose: { ask: Schema.String, choice: Schema.String, many: Schema.Boolean },
	/** the free words of an answer */
	Said: { ask: Schema.String, text: Schema.String },
	/** the answer to the agent's question is sent */
	Submitted: { ask: Schema.String },
	/** the plan its agent proposed is approved, approved with the changes typed, or turned down */
	Decided: { ask: Schema.String, decision: Schema.Literals(["approve", "changes", "reject"]) },
	/** Escape: the question is folded away, to be opened again */
	Folded: { ask: Schema.String, folded: Schema.Boolean },
	Typed: { ask: Schema.String, why: Schema.String },
	Picked: { ask: Schema.String, allow: Schema.Boolean },
	Answered: { ask: Schema.String, failed: Schema.Boolean, text: Schema.String },
})

/**
 * What its page hears of an answer: one is on its way (`Answering`), and how it came back. The
 * page keeps the card on it from the first to the last, whatever its feed says meanwhile, so an
 * answer is never cut off and a refusal's words are read.
 */
export const HostAsksEvents = UiSchema.TaggedEnum({
	Answering: {},
	Answered: {},
	Refused: {},
})

export const HostAsks = Html.component({
	name: "HostAsks",
	props: Schema.Struct({
		/** the coding session whose turn may wait on a yes */
		session: Schema.String,
		/** how the page names its agent; "The agent" when it has no name to give */
		agent: Schema.optionalKey(Schema.String),
	}),
	model: Schema.Struct({
		/** what its person typed as a reason, by ask: told to the agent with a Deny */
		why: Schema.Record(Schema.String, Schema.String),
		/** the choices taken of each question, and the words typed to it */
		chosen: Schema.Record(Schema.String, Schema.Array(Schema.String)).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed({})),
		),
		said: Schema.Record(Schema.String, Schema.String).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed({})),
		),
		/** the questions folded away with Escape */
		folded: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
		outcome: Schema.NullOr(Outcome),
	}),
	message: HostAsksMessage,
	events: HostAsksEvents,
	queries: {
		asks: { query: CodeAsks, args: ({ props }) => ({ id: props.session }) },
		people: { query: People, args: () => ({}) },
	},
}).make({
	init: () => ({ why: {}, chosen: {}, said: {}, folded: [], outcome: null }),
	update: ($, message) =>
		HostAsksMessage.match(message, {
			Chose: ({ ask, choice, many }) => {
				const taken = $.model.chosen[ask] ?? []
				const next = taken.includes(choice)
					? taken.filter((each) => each !== choice)
					: many
						? [...taken, choice]
						: [choice]
				return $.evolve({ chosen: { ...$.model.chosen, [ask]: next } })
			},
			Said: ({ ask, text }) => $.evolve({ said: { ...$.model.said, [ask]: text } }),
			Folded: ({ ask, folded }) =>
				$.evolve({
					folded: folded
						? [...$.model.folded.filter((each) => each !== ask), ask]
						: $.model.folded.filter((each) => each !== ask),
				}),
			Decided: ({ ask, decision }) => {
				const note = ($.model.said[ask] ?? "").trim()
				// changes are said; one decision is sent once, and nothing while one is on its way
				if ($.model.outcome?._tag === "Pending" || (decision === "changes" && note === "")) {
					return $.model
				}
				return $.evolve({ outcome: pending(ask) })
					.emit(HostAsksEvents.Answering())
					.run(
						AnswerCodePlan.make({
							id: $.props.session,
							ask,
							decision,
							note: note === "" ? null : note,
						}).pipe(
							Command.match({
								onSuccess: () =>
									HostAsksMessage.Answered({
										ask,
										failed: false,
										text:
											decision === "reject"
												? "Turned down: the agent was told."
												: "Approved: it goes on.",
									}),
								onFailure: (why) => HostAsksMessage.Answered({ ask, failed: true, text: why }),
							}),
						),
					)
			},
			Submitted: ({ ask }) => {
				const answer = answerOf($.model.chosen[ask] ?? [], $.model.said[ask] ?? "")
				// one answer is sent once: nothing while it is on its way
				if (answer === "" || $.model.outcome?._tag === "Pending") {
					return $.model
				}
				return $.evolve({ outcome: pending(ask) })
					.emit(HostAsksEvents.Answering())
					.run(
						AnswerCodeQuestion.make({ id: $.props.session, ask, answer }).pipe(
							Command.match({
								onSuccess: () =>
									HostAsksMessage.Answered({
										ask,
										failed: false,
										text: "Answered: the agent was told.",
									}),
								onFailure: (why) => HostAsksMessage.Answered({ ask, failed: true, text: why }),
							}),
						),
					)
			},
			Typed: ({ ask, why }) => $.evolve({ why: { ...$.model.why, [ask]: why } }),
			Picked: ({ ask, allow }) => {
				const why = ($.model.why[ask] ?? "").trim()
				return $.evolve({ outcome: pending(ask) })
					.emit(HostAsksEvents.Answering())
					.run(
						AnswerCodeAsk.make({
							id: $.props.session,
							ask,
							allow,
							why: allow || why === "" ? null : why,
						}).pipe(
							Command.match({
								onSuccess: () =>
									HostAsksMessage.Answered({
										ask,
										failed: false,
										text: allow ? "Allowed: it goes on." : "Denied: the agent was told.",
									}),
								onFailure: (why) => HostAsksMessage.Answered({ ask, failed: true, text: why }),
							}),
						),
					)
			},
			Answered: ({ ask, failed, text }) =>
				$.evolve({ outcome: failed ? refused(ask, text) : accepted(ask) }).emit(
					failed ? HostAsksEvents.Refused() : HostAsksEvents.Answered(),
				),
		}),
	view: (h, model) => {
		const read = Option.getOrUndefined(AsyncResult.value(h.queries.asks))
		// the agent's request for its person to take its browser over has a card of its own, beside the browser
		const asks: ReadonlyArray<CodeAsk> = (read?.asks ?? []).filter(
			(ask) => ask.tool !== HANDOFF_TOOL,
		)
		// An answer that was refused once what it answered is no longer asked (its turn moved on, or
		// someone answered first): its card is gone, and why it was refused is still said.
		const late =
			model.outcome?._tag === "Refused" && !asks.some((ask) => ask.id === model.outcome?.request)
				? model.outcome.reason
				: null
		if (read === undefined || asks.length === 0) {
			return late === null
				? h.div.attrs({ hidden: "" })
				: h.p.attrs({ role: "status", ...sx(styles.late) }).children(late)
		}
		// the agent as a sentence starts with it, and as one names it further on
		const agent = h.props.agent ?? "The agent"
		const named = h.props.agent ?? "the agent"
		const person = nameOf(peopleOf(h.queries.people), read.owner)
		/**
		 * The agent's question: its words quoted as the agent's, its choices to take, a field for words
		 * of one's own, and one Answer. Escape folds it away; only the session's owner answers.
		 */
		const questionCard = (ask: CodeAsk, question: QuestionAsked) => {
			const taken = model.chosen[ask.id] ?? []
			const sending = model.outcome?._tag === "Pending" && model.outcome.request === ask.id
			const many = question.many === true
			if (model.folded.includes(ask.id)) {
				return h.div
					.key(`ask:${ask.id}`)
					.attrs(sx(styles.ask))
					.children(
						Button(h, { size: "sm", emphasis: "outline" })
							.on("click", HostAsksMessage.Folded({ ask: ask.id, folded: false }))
							.children(`Show ${named}'s question`),
					)
			}
			return h.div
				.key(`ask:${ask.id}`)
				.attrs({ role: "group", "aria-label": `A question from ${named}`, ...sx(styles.ask) })
				.on("keydown", ({ key, composing }) =>
					key === "Escape" && !composing
						? HostAsksMessage.Folded({ ask: ask.id, folded: true })
						: undefined,
				)
				.children(
					h.p.attrs(sx(styles.askedBy)).children(`${agent} asks:`),
					h.blockquote.attrs(sx(styles.quote)).children(question.question),
					read.answerable
						? [
								(question.choices ?? []).length > 0 &&
									h.div
										.attrs({
											role: many ? "group" : "radiogroup",
											"aria-label": many ? "Choose any" : "Choose one",
											...sx(styles.choices),
										})
										.children(
											...(question.choices ?? []).map((choice) =>
												Button(h, {
													size: "sm",
													emphasis: taken.includes(choice) ? "solid" : "outline",
												})
													.key(`choice:${ask.id}:${choice}`)
													.attrs({
														role: many ? "checkbox" : "radio",
														"aria-checked": taken.includes(choice) ? "true" : "false",
													})
													.on("click", HostAsksMessage.Chose({ ask: ask.id, choice, many }))
													.children(choice),
											),
										),
								h.form
									.attrs(sx(styles.answerRow))
									.on("submit", HostAsksMessage.Submitted({ ask: ask.id }), {
										preventDefault: true,
									})
									.children(
										Input(h, { size: "sm" })
											.attrs({
												type: "text",
												"aria-label": `Your answer to ${named}`,
												placeholder:
													(question.choices ?? []).length > 0
														? "Or in your own words"
														: "Your answer",
												maxlength: "2000",
												autocomplete: "off",
											})
											.value(model.said[ask.id] ?? "")
											.on("input", ({ value }) =>
												HostAsksMessage.Said({ ask: ask.id, text: value }),
											),
										Button(h, { size: "sm", tone: "accent", type: "submit" })
											.disabled(sending || answerOf(taken, model.said[ask.id] ?? "") === "")
											.children("Answer"),
									),
							]
						: h.p.attrs(sx(styles.late)).children(`Only ${person} can answer: it's their session`),
				)
		}
		/**
		 * The plan its agent proposed, in its words: Approve, Approve with changes (the words typed),
		 * or Not this (the words typed, if any, say why). Only the session's owner decides.
		 */
		const planCard = (ask: CodeAsk, plan: string) => {
			const sending = model.outcome?._tag === "Pending" && model.outcome.request === ask.id
			const note = (model.said[ask.id] ?? "").trim()
			return h.div
				.key(`ask:${ask.id}`)
				.attrs({ role: "group", "aria-label": `A plan from ${named}`, ...sx(styles.ask) })
				.children(
					h.p.attrs(sx(styles.askedBy)).children(`${agent} proposes this plan and waits:`),
					h.blockquote.attrs(sx(styles.quote, styles.plan)).children(Prose(h, plan)),
					read.answerable
						? [
								Input(h, { size: "sm" })
									.attrs({
										type: "text",
										"aria-label": `Changes to the plan, or why not, told to ${named}`,
										placeholder: "Changes to make (for Approve with changes), or why not",
										maxlength: "2000",
										autocomplete: "off",
									})
									.value(model.said[ask.id] ?? "")
									.on("input", ({ value }) => HostAsksMessage.Said({ ask: ask.id, text: value })),
								h.div.attrs(sx(styles.answerRow)).children(
									Button(h, { size: "sm", tone: "accent" })
										.disabled(sending)
										.on("click", HostAsksMessage.Decided({ ask: ask.id, decision: "approve" }))
										.children("Approve"),
									Button(h, { size: "sm", emphasis: "outline" })
										.disabled(sending || note === "")
										.on("click", HostAsksMessage.Decided({ ask: ask.id, decision: "changes" }))
										.children("Approve with changes"),
									Button(h, { size: "sm", emphasis: "outline" })
										.disabled(sending)
										.on("click", HostAsksMessage.Decided({ ask: ask.id, decision: "reject" }))
										.children("Not this"),
								),
							]
						: h.p.attrs(sx(styles.late)).children(`Only ${person} can decide: it's their session`),
				)
		}
		return h.section
			.attrs({
				"aria-label": read.answerable
					? "Waiting for your approval"
					: `Waiting for ${person}'s approval`,
				...sx(styles.list),
			})
			.children(
				late !== null && h.p.attrs({ role: "status", ...sx(styles.late) }).children(late),
				...asks.map((ask) => {
					const proposed = ask.tool === PROPOSE_PLAN_TOOL ? proposedPlanOf(ask.input) : undefined
					if (proposed !== undefined) {
						return planCard(ask, proposed)
					}
					const question = ask.tool === ASK_TOOL ? questionOf(ask.input) : undefined
					if (question !== undefined) {
						return questionCard(ask, question)
					}
					return h.div
						.key(`ask:${ask.id}`)
						.attrs(sx(styles.ask))
						.children(
							Approval(h, {
								key: `approval:${ask.id}`,
								props: {
									id: ask.id,
									title: `${agent} wants to ${doingOf(ask.tool).wants}`,
									fields: [
										{ label: doingOf(ask.tool).label, value: readingOf(ask.input), kind: "code" },
									],
									digest: ask.id,
									actor: { id: h.props.session, name: agent, kind: "agent" },
									choices: CHOICES,
									can: read.answerable ? ["answer"] : [],
									whoMayAnswer: `Only ${person}: it's their session`,
									state: { _tag: "Pending" },
									listed: true,
									// the title names who asks
									askedAbove: true,
									outcome: model.outcome,
								},
								onEmit: only({
									RequestedPick: ({ choice }) =>
										HostAsksMessage.Picked({ ask: ask.id, allow: choice === "allow" }),
								}),
							}),
							read.answerable &&
								Input(h, { size: "sm" })
									.attrs({
										type: "text",
										"aria-label": `Why not, told to ${named} with a Deny`,
										placeholder: "Why not (optional, sent with Deny)",
										maxlength: "2000",
										autocomplete: "off",
									})
									.value(model.why[ask.id] ?? "")
									.on("input", ({ value }) => HostAsksMessage.Typed({ ask: ask.id, why: value })),
						)
				}),
			)
	},
})
