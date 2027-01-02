import * as Schema from "effect/Schema"
import { AttachedName } from "./Attached.ts"
import { KiraNote, SentFile } from "./SentWith.ts"

/**
 * What a Code session's live feed carries, from kira's server to the screen: each thing that happened
 * in the session (`Event`), and pieces of the reply the agent is still writing (`Preview`). The
 * server reads them from the agent's host and passes them on in this shape, so the screen never
 * depends on the host's.
 */

/** The most of one text of a change the feed carries; `cut` says when there was more. */
export const CHANGE_TEXT_MOST = 20_000

/**
 * What an edit or a write did to a file, as its agent asked for it: each edit's
 * text before and after, or (`whole`) the file's whole new text. Not a diff of
 * any branch: what the agent did in this session.
 */
export const CodeChange = Schema.Struct({
	path: Schema.String,
	edits: Schema.Array(Schema.Struct({ before: Schema.String, after: Schema.String })),
	/** a write: the one edit's after is the whole file, its before unknown */
	whole: Schema.Boolean,
	/** some text was longer than CHANGE_TEXT_MOST and is cut there */
	cut: Schema.Boolean,
	/**
	 * Which telling of its call's changes this is a part of, where the agent said other changes than before:
	 * the newest telling is all that the call changes (`toldChanges`). None is the first.
	 */
	telling: Schema.optionalKey(Schema.Int),
})
export type CodeChange = typeof CodeChange.Type

/**
 * Where a tool call stands with the yes its session's person gives, on the events that say so:
 * the call that stopped to ask (`asked`), the person's answer (`allowed` or `denied`, a denial's
 * reason in the event's text), and the result of a call that was denied (`denied`). A call that
 * ran without asking, and everything from a host that does not say, carries none.
 */
export const CodeGate = Schema.Literals(["asked", "allowed", "denied"])
export type CodeGate = typeof CodeGate.Type

/** The most characters of either: more than a machine shows of an ask, and far under what a row takes. */
const ASK_WHOLE_MOST = 40_000
/** The most changes an ask carries, and the most characters of them, all together. */
export const ASK_CHANGES_MOST = 50
export const ASK_CHANGES_TEXT_MOST = 100_000
/** An ask as its person reads it. */
export const AskWhole = Schema.Struct({
	title: Schema.String.check(Schema.isMaxLength(ASK_WHOLE_MOST)),
	input: Schema.String.check(Schema.isMaxLength(ASK_WHOLE_MOST)),
	/** all that a yes would change in files, as the agent last said it; none from a connector of before */
	changes: Schema.optional(Schema.Array(CodeChange).check(Schema.isMaxLength(ASK_CHANGES_MOST))),
	/** how many more changes there are than these */
	moreChanges: Schema.optional(Schema.Int),
})
export type AskWhole = typeof AskWhole.Type

/**
 * What an agent that is not in a terminal asks its person, and the ways they may answer: each way
 * is the agent's own (`id`, `name`) and the kind of answer it is, so the page words and orders them
 * the same for every agent.
 */
export const AgentAsk = Schema.Struct({
	id: Schema.String.check(Schema.isMaxLength(200)),
	choices: Schema.Array(
		Schema.Struct({
			id: Schema.String.check(Schema.isMaxLength(200)),
			name: Schema.String.check(Schema.isMaxLength(200)),
			kind: Schema.Literals(["allow_once", "allow_always", "reject_once", "reject_always"]),
		}),
	).check(Schema.isMaxLength(8)),
	/** the folder the call names, where that isn't the one its session is in */
	folder: Schema.optional(Schema.String),
	/**
	 * All that a yes would run or change, where the event's own words do not say it all.
	 * It is for the session's person, who answers it, and only until the ask is over: SessionEvents.ts
	 * keeps it apart from the event, which everybody may read.
	 */
	whole: Schema.optional(AskWhole),
})
export type AgentAsk = typeof AgentAsk.Type

/** Where a yes would do what is asked, on a computer of its person's: which, what sort of act, and the folder it names, if any. */
export const AskOnMachine = Schema.Struct({
	machine: Schema.String,
	/** the protocol's word for the act: execute, edit, delete, and so on */
	kind: Schema.String,
	folder: Schema.NullOr(Schema.String),
})
export type AskOnMachine = typeof AskOnMachine.Type

/** The kind of an error that says a turn did not go because its person's own plan has nothing left. */
export const PLAN_LIMIT = "plan_limit"

/** The kind of the error in a turn that never began: its session was ended, or put away, while its words waited. */
export const NEVER_BEGUN = "never_begun"

const Tokens = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))

/** What a turn's model requests read and wrote, in tokens: no token is in two of them. */
export const TurnTokens = Schema.Struct({
	/** read in full, what was put in the cache with it */
	input: Tokens,
	output: Tokens,
	/** read from the cache */
	cached: Tokens,
	/** the model that did most of it; null where that is not said */
	model: Schema.NullOr(Schema.String.check(Schema.isMaxLength(200))),
})
export type TurnTokens = typeof TurnTokens.Type

/** How much of its model's context a session fills, in tokens; `size` is null where nobody says it. */
export const ContextUse = Schema.Struct({ used: Tokens, size: Schema.NullOr(Tokens) })
export type ContextUse = typeof ContextUse.Type

/** One thing that happened in a session. */
export const CodeEvent = Schema.Struct({
	/** its place in the session, counting from 1; the feed resumes after the last one seen */
	seq: Schema.Int,
	id: Schema.String,
	/** user.message, agent.message, agent.thinking, agent.tool_use, agent.tool_result, session.status_idle, … */
	type: Schema.String,
	/** ISO time */
	at: Schema.String,
	/** a message's text, a tool call's input in one line, a result's output, an error, or why a turn stopped */
	text: Schema.String,
	/** the tool a call used */
	tool: Schema.NullOr(Schema.String),
	/** the call a tool event belongs to */
	toolId: Schema.NullOr(Schema.String),
	/** for a call a helper of the agent made: the call that started the helper, by its `toolId` */
	parent: Schema.optional(Schema.String),
	/** for a PLAN_LIMIT error: when the plan can be used again, where its agent says so */
	resets: Schema.optional(Schema.NullOr(Schema.Int)),
	/** for a command left running in the background: its result is that it started, and nobody says when it ends */
	background: Schema.optional(Schema.Literal(true)),
	/** what kind of call: read, search, write, execute, web, other; of an error, the host's name for it */
	kind: Schema.NullOr(Schema.String),
	isError: Schema.Boolean,
	/** for the end of a turn: the tokens it used, in and out */
	tokens: Schema.Int,
	/** for the end of a turn of an agent on a machine: the same tokens by kind, where it says them */
	spent: Schema.optional(Schema.NullOr(TurnTokens)),
	/** and how much of its context the session fills then */
	context: Schema.optional(Schema.NullOr(ContextUse)),
	/** for an edit or a write: what it did to its file */
	change: Schema.optional(Schema.NullOr(CodeChange)),
	/** for a call that asked, the answer it got, and a denied call's result: where the yes stands */
	gate: Schema.optional(Schema.NullOr(CodeGate)),
	/** for a call that asked: which ask it is and the ways to answer it; an agent in a terminal says none */
	ask: Schema.optional(Schema.NullOr(AgentAsk)),
	/** for a message kira wrote by itself: what it is, read from what was sent with it and never from its words */
	kira: Schema.optional(Schema.NullOr(KiraNote)),
	/** the pictures a person sent that were not kept as files, so none can be shown: how many */
	pictures: Schema.optional(Schema.Int),
	/** the files a person sent with a message: they are no part of its words */
	files: Schema.optional(Schema.Array(SentFile)),
	/** what kira read for a message that named it (Attached.ts): by what named it and its title, never its words */
	attached: Schema.optional(Schema.Array(AttachedName)),
})
export type CodeEvent = typeof CodeEvent.Type

/**
 * How each message began that told an agent of its session (its project, its issue, the changes to
 * review), before such a message carried a note of its own (SentWith.ts): sessions from then are
 * still read. The host reads all the first messages as one turn.
 */
export const ABOUT_SESSION = "[From Kira, about this session]\n\n"

/** Whether a message tells an agent of its session, and is not its person's. */
export const isAbout = (event: {
	readonly text: string
	readonly kira?: KiraNote | null | undefined
}): boolean => event.kira?.kind === "about" || event.text.startsWith(ABOUT_SESSION)

/** What such a message says. */
export const aboutWords = (text: string): string =>
	text.startsWith(ABOUT_SESSION) ? text.slice(ABOUT_SESSION.length) : text

/** A session's first messages, which are one turn: from the first said to the agent's first act. */
const openingOf = (events: ReadonlyArray<CodeEvent>) => {
	const from = events.findIndex((event) => event.type === "user.message")
	const after = events.findIndex((event, at) => at > from && event.type !== "user.message")
	const until = after === -1 ? events.length : after
	return { from, until, opening: from === -1 ? [] : events.slice(from, until) }
}

/** What kira told a session's agent as it began, or null when it told it nothing. */
export const aboutSession = (events: ReadonlyArray<CodeEvent>): string | null => {
	const about = openingOf(events).opening.filter(isAbout)
	return about.length === 0 ? null : about.map((event) => aboutWords(event.text)).join("\n\n")
}

/**
 * The events with a session's first messages as the one its person sent: what kira told the agent
 * is left out (`aboutSession` has it), and a prompt that went in several is put together, under the
 * first one's id. A session from before ABOUT_SESSION has one first message, left as it is.
 */
export const withOneOpening = (events: ReadonlyArray<CodeEvent>): ReadonlyArray<CodeEvent> => {
	const { from, until, opening } = openingOf(events)
	const asked = opening.filter((event) => !isAbout(event))
	const first = asked[0]
	// nothing of kira's among them: each is a message of its own, as its person sent it
	if (first === undefined || asked.length === opening.length) {
		return events
	}
	return [
		...events.slice(0, from),
		{ ...first, text: asked.map((event) => event.text).join("") },
		...events.slice(until),
	]
}

/**
 * How a tool call went, from everything the session's events say of it. One that stopped to ask
 * and has no answer yet has not run (`Waiting`); one its person denied never ran (`Denied`, with
 * the reason they gave, or none). Neither is a failure, and neither changed anything.
 */
export type CallState =
	| { readonly _tag: "Waiting" }
	| { readonly _tag: "Denied"; readonly why: string }
	| { readonly _tag: "Running" }
	| { readonly _tag: "Failed"; readonly result: CodeEvent }
	| { readonly _tag: "Succeeded"; readonly result: CodeEvent }

const isResult = (event: CodeEvent) => event.type.endsWith("tool_result")

/**
 * What the agent service tells an agent when its machine's setup did not finish: it is put in front of
 * the output of the first command run on the machine afterwards, and nowhere else. A person is shown it
 * as a notice of its own, since a session that "works" with half its packages is not what they asked for.
 */
const SETUP_FAILED = /^\[The machine's setup (?:failed at|could not start)[^\]]*\]/u

/** Why the machine's setup failed, in the service's words as far as they go, or none where it did not. */
export const setupFailure = (events: ReadonlyArray<CodeEvent>): string | null => {
	for (const event of events) {
		if (event.tool !== null && isResult(event)) {
			const found = SETUP_FAILED.exec(event.text.trimStart())
			if (found !== null) {
				return found[0]
					.slice(1, -1)
					.replace(/\. Its last output:?$/u, ".")
					.trim()
			}
		}
	}
	return null
}
const isAnswer = (event: CodeEvent) => event.type === "user.tool_confirmation"

/**
 * Reads how each tool call of a session went: give it the session's events, then ask it of a
 * call. A result or an answer names its call by `toolId`; a call is known by its `toolId`, or by
 * its own id where the host gave none.
 */
export const callStates = (events: ReadonlyArray<CodeEvent>) => {
	const results = new Map<string, CodeEvent>()
	const answers = new Map<string, CodeEvent>()
	/** the calls asked about: an agent on a machine says a call and its change first, then asks */
	const asked = new Set<string>()
	for (const event of events) {
		if (event.toolId === null) {
			continue
		}
		if (event.gate === "asked") {
			asked.add(event.toolId)
		}
		if (isResult(event)) {
			results.set(event.toolId, event)
		} else if (isAnswer(event)) {
			answers.set(event.toolId, event)
		}
	}
	const about = (from: ReadonlyMap<string, CodeEvent>, call: CodeEvent) =>
		(call.toolId === null ? undefined : from.get(call.toolId)) ??
		(call.id === "" ? undefined : from.get(call.id))
	return (call: CodeEvent): CallState => {
		const result = about(results, call)
		const answer = about(answers, call)
		// a no stands whatever comes after it: an agent may still say how the call it never ran ended
		if (result?.gate === "denied" || answer?.gate === "denied") {
			return { _tag: "Denied", why: answer?.text ?? "" }
		}
		if (result !== undefined) {
			return result.isError ? { _tag: "Failed", result } : { _tag: "Succeeded", result }
		}
		const waits = call.gate === "asked" || (call.toolId !== null && asked.has(call.toolId))
		return waits && answer === undefined ? { _tag: "Waiting" } : { _tag: "Running" }
	}
}

/** What each call ran with where its person changed it before they said yes, by the call's id. */
export const correctedCalls = (events: ReadonlyArray<CodeEvent>): ReadonlyMap<string, string> =>
	new Map(
		events.flatMap((event) =>
			isAnswer(event) && event.gate === "allowed" && event.toolId !== null && event.text !== ""
				? [[event.toolId, event.text] as const]
				: [],
		),
	)

/** Whether a call that went so left its file as it was: it failed, was denied, or still waits on a yes. */
export const changedNothing = (state: CallState) =>
	state._tag === "Failed" || state._tag === "Denied" || state._tag === "Waiting"

/** Reads whether an event's change still stands: not where its call's changes were told again after it. */
export const toldChanges = (events: ReadonlyArray<CodeEvent>) => {
	const newest = new Map<string, number>()
	for (const { toolId, change } of events) {
		if (toolId !== null && change) {
			newest.set(toolId, Math.max(newest.get(toolId) ?? 0, change.telling ?? 0))
		}
	}
	return ({ toolId, change }: CodeEvent): boolean =>
		toolId === null || (change?.telling ?? 0) === (newest.get(toolId) ?? 0)
}

export const CodeFeedItem = Schema.Union([
	Schema.TaggedStruct("Event", { event: CodeEvent }),
	/**
	 * The reply so far, while the agent writes it; the Event with the same id replaces it. Or, for a page
	 * that asked for them, the thoughts so far: their Event may come without the words.
	 */
	Schema.TaggedStruct("Preview", {
		id: Schema.String,
		text: Schema.String,
		thinking: Schema.optionalKey(Schema.Literal(true)),
	}),
])
export type CodeFeedItem = typeof CodeFeedItem.Type

/**
 * The last line of a feed the host would not give: the host's status, or 0 when it gave none.
 * Said, not hidden as a feed that simply ended, so whoever follows it knows to ask less often,
 * or, with `RUN_GONE`, not again.
 */
export const CodeFeedBroke = Schema.TaggedStruct("Broke", { status: Schema.Int })
export type CodeFeedBroke = typeof CodeFeedBroke.Type
/** The status said when the host itself says it does not have the run: no ask again finds it. */
export const RUN_GONE = 410

/** One line of a feed as the server sends it: an item of the run, or that the feed broke. */
export const CodeFeedLine = Schema.Union([...CodeFeedItem.members, CodeFeedBroke])
export type CodeFeedLine = typeof CodeFeedLine.Type

/**
 * A path as the repository has it: the host clones it at its root (Projects'
 * cloneRoot), and a path under there is shown from the repository's top. Any
 * other is left whole.
 */
export const pathIn = (path: string, root: string | undefined): string =>
	root !== undefined && path.startsWith(`${root}/`) && path.length > root.length + 1
		? path.slice(root.length + 1)
		: path

/** The most files a summary of a session's changes names. */
export const CHANGED_PATHS_MOST = 100
/** The most characters of paths a summary of a session's changes holds, all together. */
export const CHANGED_PATHS_TEXT_MOST = 200_000

/**
 * The files a session's events changed, in the order first changed, each with
 * how many edits or writes made it so. A call that failed, was denied, or
 * still waits on a yes changed nothing, and is left out.
 */
export const changedFiles = (events: ReadonlyArray<CodeEvent>, root?: string) => {
	const stateOf = callStates(events)
	const stands = toldChanges(events)
	const counts = new Map<string, number>()
	let more = false
	let size = 0
	for (const event of events) {
		const change = event.change
		if (
			change === undefined ||
			change === null ||
			!stands(event) ||
			changedNothing(stateOf(event))
		) {
			continue
		}
		// a path is text an agent wrote: cut as any feed text is, and the whole kept within bounds
		const path = pathIn(change.path, root).slice(0, CHANGE_TEXT_MOST)
		if (
			!counts.has(path) &&
			(counts.size >= CHANGED_PATHS_MOST || size + path.length > CHANGED_PATHS_TEXT_MOST)
		) {
			more = true
			continue
		}
		if (!counts.has(path)) {
			size += path.length
		}
		counts.set(path, (counts.get(path) ?? 0) + 1)
	}
	return { files: [...counts].map(([path, edits]) => ({ path, edits })), more }
}

/** The tool a hosted coding agent keeps its plan with: kira answers each call at once and shows the latest plan. */
export const PLAN_TOOL = "set_plan"

/** The most steps of a plan that are read, and the most characters of a step. */
export const PLAN_STEPS_MOST = 40
export const PLAN_STEP_MOST = 200

/** One step of an agent's plan. */
export const PlanStep = Schema.Struct({
	text: Schema.String,
	state: Schema.Literals(["todo", "doing", "done"]),
})
export type PlanStep = typeof PlanStep.Type

const PlanInput = Schema.Struct({ steps: Schema.Array(Schema.Unknown) })
const readInput = Schema.decodeUnknownOption(Schema.fromJsonString(PlanInput))
const readStep = Schema.decodeUnknownOption(PlanStep)

/**
 * The agent's plan as its latest call of the plan tool set it: each step as it said it, a step it
 * did not say well left out, and too many or too long cut. None when it has made no plan, or its
 * latest call gave no steps that could be read.
 */
export const planOf = (events: ReadonlyArray<CodeEvent>): ReadonlyArray<PlanStep> | null => {
	const call = events.findLast(
		(event) => event.type === "agent.custom_tool_use" && event.tool === PLAN_TOOL,
	)
	if (call === undefined) {
		return null
	}
	const input = readInput(call.text)
	if (input._tag === "None") {
		return null
	}
	const steps = input.value.steps.flatMap((step) => {
		const read = readStep(step)
		return read._tag === "Some" && read.value.text.trim() !== ""
			? [{ text: read.value.text.trim().slice(0, PLAN_STEP_MOST), state: read.value.state }]
			: []
	})
	return steps.length === 0 ? null : steps.slice(0, PLAN_STEPS_MOST)
}

/** How far a plan is: the steps done, and all of them. */
export const planProgress = (plan: ReadonlyArray<PlanStep>) => ({
	done: plan.filter((step) => step.state === "done").length,
	all: plan.length,
})

/**
 * The tool the host's agent asks its person a question with. kira does not answer it by itself: the
 * session rests on it as on a held command, until its owner answers (or sends a message instead,
 * which skips it).
 */
export const ASK_TOOL = "ask"

/**
 * The tool a "plan first" agent proposes its plan with: markdown, which it then waits on. Its person
 * approves it (the session is given its full tools), approves it with changes, or turns it down.
 */
export const PROPOSE_PLAN_TOOL = "propose_plan"

const ProposedPlan = Schema.Struct({ plan: Schema.String })
const readProposed = Schema.decodeUnknownOption(Schema.fromJsonString(ProposedPlan))

/** A text cut to a length, which then says how much is left out: a person answers by what they can read. */
export const cutSaying = (
	text: string,
	most: number,
	/** how many characters after the text were left out before */
	after = 0,
): string => {
	if (text.length <= most && after === 0) {
		return text
	}
	const kept = text.slice(0, most - 1)
	return `${kept}…\n(${(text.length - kept.length + after).toLocaleString("en")} more characters are not shown)`
}

/** The most characters of a proposed plan that are drawn. */
const PLAN_WORDS_MOST = 12_000

/** A proposed plan as its card draws it, from the call's input as text: the agent's words, cut to length. */
export const proposedPlanOf = (input: string): string | undefined => {
	const read = readProposed(input)
	if (read._tag === "None" || read.value.plan.trim() === "") {
		return undefined
	}
	return cutSaying(read.value.plan.trim(), PLAN_WORDS_MOST)
}

/** What an agent's question to its person says it was asked with. */
export const QuestionAsked = Schema.Struct({
	question: Schema.String,
	choices: Schema.optional(Schema.Array(Schema.String)),
	/** more than one of the choices may be taken */
	many: Schema.optional(Schema.Boolean),
})
export type QuestionAsked = typeof QuestionAsked.Type

const readQuestion = Schema.decodeUnknownOption(Schema.fromJsonString(QuestionAsked))

/** The most characters of a question, and of one choice, that are drawn. */
const QUESTION_WORDS_MOST = 2000
const CHOICE_WORDS_MOST = 200
/** The most choices drawn. */
const CHOICES_MOST = 12

const cut = (text: string, most: number) =>
	text.length > most ? `${text.slice(0, most - 1)}…` : text

/**
 * A question as its card draws it, from the call's input as text: the agent's words, cut to length, and
 * at most a few short choices. None when the input is no question at all.
 */
export const questionOf = (input: string): QuestionAsked | undefined => {
	const read = readQuestion(input)
	if (read._tag === "None" || read.value.question.trim() === "") {
		return undefined
	}
	const choices = (read.value.choices ?? [])
		.map((choice) => choice.trim())
		.filter((choice) => choice !== "")
		.slice(0, CHOICES_MOST)
		.map((choice) => cut(choice, CHOICE_WORDS_MOST))
	return {
		question: cutSaying(read.value.question.trim(), QUESTION_WORDS_MOST),
		...(choices.length === 0 ? {} : { choices }),
		...(read.value.many === true && choices.length > 0 ? { many: true } : {}),
	}
}

/** What an agent's question is answered with when its person sends a message instead. */
export const QUESTION_SKIPPED = "Skipped: see the next message"

/** The tool an agent drives its browser with, and the one it asks its person to take the browser over with. */
const BROWSER_TOOL = "browser"
export const HANDOFF_TOOL = "request_browser_handoff"

/** The agent's calls of these tools: not what came back of them, which can carry the tool's name. */
const callsOf = (events: ReadonlyArray<CodeEvent>, tools: ReadonlyArray<string>) =>
	events.filter(
		(event) =>
			event.type.startsWith("agent.") &&
			!isResult(event) &&
			event.tool !== null &&
			tools.includes(event.tool),
	)

/**
 * Whether the agent's browser has opened: a call of its browser tool went through, or it asked its
 * person to take the browser over and was not told it has none. A call still on its way, or one
 * that failed, opened nothing there is to watch.
 */
export const browserUsed = (events: ReadonlyArray<CodeEvent>): boolean => {
	const stateOf = callStates(events)
	return (
		callsOf(events, [BROWSER_TOOL]).some((call) => stateOf(call)._tag === "Succeeded") ||
		callsOf(events, [HANDOFF_TOOL]).some((call) => {
			const state = stateOf(call)._tag
			return state !== "Failed" && state !== "Denied"
		})
	)
}

/** The tools that need more than the agent service always has, and how their failure says it is not there. */
const LACKS = {
	browser: { tools: [BROWSER_TOOL, HANDOFF_TOOL], says: "This deployment has no browser" },
	pages: {
		tools: ["web_fetch", "web_search"],
		says: "This deployment has no Workers AI binding",
	},
} as const

/** What the agent service has none of, as the agent's own calls were told. */
export interface HostLacks {
	readonly browser: boolean
	/** reading a web page, and searching the web */
	readonly pages: boolean
}

/**
 * What the agent service lacks, read from how the latest call of each tool ended: a conversation
 * goes on after the service is upgraded, and from its next call no longer says so.
 */
export const hostLacks = (events: ReadonlyArray<CodeEvent>): HostLacks => {
	const stateOf = callStates(events)
	const lacks = ({ tools, says }: (typeof LACKS)[keyof typeof LACKS]): boolean => {
		const last = callsOf(events, tools)
			.map(stateOf)
			.findLast((state) => state._tag === "Failed" || state._tag === "Succeeded")
		return last?._tag === "Failed" && last.result.text.includes(says)
	}
	return { browser: lacks(LACKS.browser), pages: lacks(LACKS.pages) }
}

/** The agent's request for its person to take over its browser: the call's id, and what it asks them to do. */
export interface Handoff {
	readonly ask: string
	readonly instructions: string
}

const HandoffInput = Schema.Struct({
	instructions: Schema.optional(Schema.String),
	reason: Schema.optional(Schema.String),
	message: Schema.optional(Schema.String),
})
const readHandoff = Schema.decodeUnknownOption(Schema.fromJsonString(HandoffInput))

/** The most characters of an agent's instructions shown. */
export const HANDOFF_WORDS_MOST = 1000

/**
 * The request for a person to take the browser over that waits for them now: the agent's latest
 * call of the handoff tool that nothing has answered. None when it has asked nothing, or what it
 * asked was answered, denied or never ran.
 */
export const handoffOf = (events: ReadonlyArray<CodeEvent>): Handoff | null => {
	const call = events.findLast(
		(event) => event.tool === HANDOFF_TOOL && event.type.startsWith("agent."),
	)
	if (call === undefined) {
		return null
	}
	// the call waits while the turn rests on a yes and nothing has answered it: a turn that was
	// stopped, or has gone on, no longer asks
	const status = events.findLast((event) => event.type.startsWith("session.status_"))
	const state = callStates(events)(call)._tag
	if (
		status?.type !== "session.status_idle" ||
		status.text !== "requires_action" ||
		(state !== "Waiting" && state !== "Running")
	) {
		return null
	}
	const read = readHandoff(call.text)
	const said =
		read._tag === "Some"
			? (read.value.instructions ?? read.value.reason ?? read.value.message ?? "")
			: call.text
	return { ask: call.id, instructions: said.trim().slice(0, HANDOFF_WORDS_MOST) }
}
