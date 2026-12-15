import * as stylex from "@stylexjs/stylex"
import { HANDOFF_TOOL } from "@kira/board/CodeFeed"
import { Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { AnswerCodeAsk, CodeAsks } from "./CodeRun.ts"
import type { CodeAsk } from "./CodeRun.ts"
import { nameOf, People } from "./Kira.ts"
import { peopleOf } from "./kira/Selectors.ts"
import { Approval } from "./ui/uicontext/components/Approval.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"

// What a coding session's agent waits on a yes for, on the agents' host: each tool call it stopped
// to ask about, the tool and a short reading of what it would run, for the session's person to
// allow, or deny with a reason the agent is told. Anyone else sees what it waits on, and whose
// yes it is. The same card a bot's held change is answered with.

const styles = stylex.create({
	list: { display: "flex", flexDirection: "column", gap: 8 },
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

const HostAsksMessage = UiSchema.TaggedEnum({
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
		outcome: Schema.NullOr(Outcome),
	}),
	message: HostAsksMessage,
	events: HostAsksEvents,
	queries: {
		asks: { query: CodeAsks, args: ({ props }) => ({ id: props.session }) },
		people: { query: People, args: () => ({}) },
	},
}).make({
	init: () => ({ why: {}, outcome: null }),
	update: ($, message) =>
		HostAsksMessage.match(message, {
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
		return h.section
			.attrs({
				"aria-label": read.answerable
					? "Waiting for your approval"
					: `Waiting for ${person}'s approval`,
				...sx(styles.list),
			})
			.children(
				late !== null && h.p.attrs({ role: "status", ...sx(styles.late) }).children(late),
				...asks.map((ask) =>
					h.div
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
						),
				),
			)
	},
})
