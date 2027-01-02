import { noteOf } from "./SentWith.ts"
import type { KiraNote } from "./SentWith.ts"

// A turn on the agent service ends by itself after ten minutes or 64 tool calls, with the session
// left open. A person's long work should not wait for them to type "continue", so kira says it for
// them, once per capped turn, and a few times in a row at most: then it needs them.

/**
 * What kira says to an agent whose turn ended at the service's cap. It is kira's, not a person's:
 * it goes with CARRY_ON_NOTE, and a feed shows that line and no bubble.
 */
export const CARRY_ON =
	"Your last turn ended at the service's limit, not because you were done. Carry on from where you stopped."

/** The words a feed shows in its place. */
export const CARRIED_ON_WORDS = "Carried on by itself"

/** What goes with it, by which it is known for kira's. */
export const CARRY_ON_NOTE = noteOf("carried-on", CARRIED_ON_WORDS)

/** What kira says to an agent on a machine once its person's plan can be used again, when they asked it to. */
export const PLAN_IS_BACK =
	"Your last turn stopped because the plan you run on had nothing left, not because you were done. It can be used again now. Carry on from where you stopped."

/** How many turns in a row a code session is carried on without its person saying anything. */
export const CODE_CARRY_ON_MOST = 20

/** The same for a bot's conversation. */
export const BOT_CARRY_ON_MOST = 10

/** What kira says to a bot whose model gave out, once it runs on a backup: with `backupNote`. */
export const WENT_OVER =
	"The model you ran on didn't answer, so your last turn was not finished. You run on another one now. Do what you were last asked, from the first step that is not done."

/** What a conversation shows in its place: which model gave out, and which answers now. */
export const backupNote = ({ was, model }: { readonly was: string; readonly model: string }) =>
	noteOf("backup", `${modelName(was)} didn't answer. On ${modelName(model)} for an hour`)

/** A model's own name in words, without the provider or route it is reached by: "GPT-5.5", "Model 2". */
export const modelName = (id: string): string => {
	const words = (id.split("/").at(-1) ?? id)
		.replaceAll(/(\d)-(\d)/gu, "$1.$2")
		.split("-")
		.map((word) => (word === "gpt" ? "GPT" : word.charAt(0).toUpperCase() + word.slice(1)))
	return words[0] === "GPT" && words[1] !== undefined
		? [`GPT-${words[1]}`, ...words.slice(2)].join(" ")
		: words.join(" ")
}

/**
 * Whether a message was kira's carrying on, on the same model or a backup, not a person's: by its
 * note, or, for one sent before messages carried one, by being exactly that text.
 */
export const isCarryOn = (message: {
	readonly text: string
	readonly kira?: KiraNote | null | undefined
}): boolean =>
	message.kira?.kind === "carried-on" ||
	message.kira?.kind === "backup" ||
	message.text === CARRY_ON

/**
 * The errors the service gives when a turn ends at its cap: its limit of tool calls, or of time. A
 * turn that ended after repeated model errors says `retries_exhausted` too, but with another
 * error before it, and is not carried on: that one a person must look at.
 */
export const CAP_ERRORS: ReadonlySet<string> = new Set(["tool_limit", "model_request_timeout"])

/**
 * Whether an error of the service is its model not answering (a refused or failed request, an
 * unavailable model), as against its own limits (CAP_ERRORS) and what the agent did wrong.
 */
export const isModelError = (kind: string | null | undefined): boolean =>
	kind !== null && kind !== undefined && kind.startsWith("model_") && !CAP_ERRORS.has(kind)

/** What the service says of a provider's answer: "OpenAI returned 503: …", or "OpenAI request failed". */
const PROVIDER_STATUS = / returned (\d{3})\b/u
const UNREACHED = / request failed\b/u
/** Said of a request that is itself at fault, by a provider that gave no status. */
const OF_THE_REQUEST = /context|token|too (?:long|large)|invalid|unsupported/iu

/**
 * Whether a turn's error says its model gave out: down, silent, over its rate or its quota, or
 * retired. Another model may answer then. Anything else would fail there too, or is a person's to
 * put right: a refusal, a request the provider would not take, a key it did not accept.
 */
export const modelGaveOut = (kind: string, said: string): boolean => {
	switch (kind) {
		case "model_overloaded_error":
		case "model_rate_limited_error":
		case "model_stream_idle":
		case "billing_error":
		case "model_retired":
			return true
		case "model_request_failed_error": {
			const status = PROVIDER_STATUS.exec(said)?.[1]
			return status === undefined
				? UNREACHED.test(said) && !OF_THE_REQUEST.test(said)
				: status === "404" || status === "408" || status.startsWith("5")
		}
		default:
			return false
	}
}

/** What a person is told of a reply the model did not give. */
export const MODEL_DID_NOT_ANSWER = "The model service didn't answer. Try again."

/**
 * Whether a turn is under way once this event of a session has been told; null for one that says
 * nothing of it. A Stop counts only while one is: pressed as an answer ends, it stopped nothing.
 */
export const underWayAfter = (type: string, stopped: string | null | undefined): boolean | null => {
	switch (type) {
		case "user.message":
		case "session.status_running":
			return true
		// at rest on a yes, it goes on once that comes
		case "session.status_idle":
			return stopped === "requires_action"
		case "session.status_terminated":
			return false
		default:
			return null
	}
}

/** Whether a turn was under way before the first of these, a session's events with the newest first. */
export const wasUnderWay = (
	before: ReadonlyArray<{ readonly type: string; readonly stopped: string | null | undefined }>,
): boolean => {
	for (const { type, stopped } of before) {
		const stood = underWayAfter(type, stopped)
		if (stood !== null) {
			return stood
		}
	}
	// a long turn's start is further back than was read
	return true
}
