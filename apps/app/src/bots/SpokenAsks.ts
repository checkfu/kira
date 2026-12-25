import type { Approval as HeldCommand } from "@kira/board/Approvals"
import { askedFor } from "@kira/board/ApprovalWords"
import type { Connection } from "@kira/board/Connections"
import type { HeldCall } from "@kira/wire/BotApi"
import { Option, Schema } from "effect"
import type { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { detailsOf } from "../ApprovalCards.ts"
import { askWords } from "./Asks.ts"
import { stillOpen } from "../StillOpen.ts"

// What waits for a person's yes, as a call with the bot can put it to them. Only what the server says
// may be answered `aloud`, and only what can be read out whole: nothing is allowed by voice that was
// not said. Anything else is answered on the screen.

/** One thing that waits, with every word a yes to it is given for. */
export const SpokenAsk = UiSchema.TaggedEnum({
	/** a call to a connected app, which the agent service holds */
	Call: { id: Schema.String, says: Schema.String },
	/** one of kira's own commands, which the board holds */
	Command: {
		id: Schema.String,
		says: Schema.String,
		command: Schema.String,
		shown: Schema.String,
	},
})
export type SpokenAsk = typeof SpokenAsk.Type

type Named = Pick<Connection, "id" | "server" | "label">

/** As much as a person can keep in mind of what is only read to them. */
const SAID_MOST = 400
/** Marks and scripts a voice may skip without a word, so what was heard would not be all of it. */
const SAYABLE = /^[\p{Script=Latin}0-9\s.,:;!?'"“”‘’()\-–—…·_/@&%+#$€£]*$/u

const saidWhole = (words: string): string | null =>
	words.length <= SAID_MOST && SAYABLE.test(words) ? words : null

const Fields = Schema.fromJsonString(
	Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Finite, Schema.Boolean])),
)

/** A held call's words, null where they can't all be said: what it would send is read field by field. */
const ofCall = (ask: HeldCall, connections: ReadonlyArray<Named>): SpokenAsk | null => {
	const fields = Option.getOrUndefined(Schema.decodeOption(Fields)(ask.input))
	const { goesTo, title } = askWords(ask, connections)
	if (ask.aloud !== true || fields === undefined || goesTo === null) {
		return null
	}
	const says = saidWhole(
		[
			title,
			`Goes to: ${goesTo.replace(/^https:\/\//u, "")}`,
			...Object.entries(fields).map(([name, value]) => `${name}: ${value}`),
		].join("\n"),
	)
	return says === null ? null : SpokenAsk.Call({ id: ask.id, says })
}

const ofCommand = (approval: HeldCommand): SpokenAsk | null => {
	const { command, id, shown } = approval
	const says = saidWhole(`${askedFor(approval)}\n${detailsOf(approval)}`)
	return approval.aloud !== true || says === null
		? null
		: SpokenAsk.Command({ id, says, command, shown })
}

/** Something that waits, and how a call can ask for it: null for what only the screen can. */
export interface Waiting {
	readonly id: string
	readonly ask: SpokenAsk | null
}

interface Read {
	readonly asks: AsyncResult.AsyncResult<{ readonly asks: ReadonlyArray<HeldCall> }, unknown>
	readonly approvals: AsyncResult.AsyncResult<ReadonlyArray<HeldCommand>, unknown>
	readonly connections: AsyncResult.AsyncResult<ReadonlyArray<Named>, unknown>
	readonly me: AsyncResult.AsyncResult<{ readonly email: string }, unknown>
}

/**
 * What waits for this person in their conversation with a bot: while its turn rests on a yes, what
 * the agent service holds; once it is over, what kira's board does, as the conversation's cards show
 * it. Nothing, until it is read.
 */
export const waitingFor = (
	bot: string,
	standing: "working" | "asking" | "over" | undefined,
	read: Read,
): ReadonlyArray<Waiting> => {
	if (standing === "asking") {
		const connections = Option.getOrUndefined(stillOpen(read.connections))
		return connections === undefined
			? []
			: Option.match(stillOpen(read.asks), {
					onNone: () => [],
					onSome: ({ asks }) => asks.map((ask) => ({ id: ask.id, ask: ofCall(ask, connections) })),
				})
	}
	const me = Option.getOrUndefined(stillOpen(read.me))?.email
	return standing === "over"
		? Option.getOrElse(stillOpen(read.approvals), () => []).flatMap((approval) =>
				approval.state === "asked" && approval.bot === bot && approval.for === me
					? [{ id: approval.id, ask: ofCommand(approval) }]
					: [],
			)
		: []
}

/** The last words of each question put aloud: no answer, should the microphone catch their end. */
const LISTENING = "I am listening."

/** The question as it is read out. `again`, where what was said to it was no answer. */
export const askAloud = (name: string, { says }: SpokenAsk, again: boolean): string =>
	`${again ? "That was not an answer I know." : `${name} is waiting for your yes.`}\n${says}\nSay allow or deny. ${LISTENING}`

/** What was heard, said back: only a yes to this sends it. */
export const repeatAloud = (yes: boolean): string =>
	`You said ${yes ? "allow" : "deny"}. Say yes to ${yes ? "allow" : "deny"} it, or no to hear it again. ${LISTENING}`

const plainly = (heard: string) =>
	heard
		.toLowerCase()
		.replaceAll("’", "'")
		.replaceAll(/[^\p{L}\p{N}' ]+/gu, " ")
		.replaceAll(/\s+/gu, " ")
		.trim()

const ALLOWS: ReadonlySet<string> = new Set([
	"yes",
	"allow",
	"allow it",
	"yes allow it",
	"approve",
	"approve it",
	"yes approve it",
])
const DENIES: ReadonlySet<string> = new Set([
	"no",
	"deny",
	"deny it",
	"no deny it",
	"don't allow it",
	"do not allow it",
])

/** What a person answered, by all they said and nothing less: null where it is no plain answer. */
export const answerIn = (heard: string): boolean | null => {
	const words = plainly(heard)
	return ALLOWS.has(words) ? true : DENIES.has(words) ? false : null
}

/** Whether what they said to the repeated answer is the second yes. */
export const isYes = (heard: string): boolean => plainly(heard) === "yes"
