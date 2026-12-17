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

/** How many turns in a row a code session is carried on without its person saying anything. */
export const CODE_CARRY_ON_MOST = 20

/** The same for a bot's conversation. */
export const BOT_CARRY_ON_MOST = 10

/**
 * Whether a message was kira's carrying on, not a person's: by its note, or, for one sent before
 * messages carried one, by being exactly that text.
 */
export const isCarryOn = (message: {
	readonly text: string
	readonly kira?: KiraNote | null | undefined
}): boolean => message.kira?.kind === "carried-on" || message.text === CARRY_ON

/**
 * The errors the service gives when a turn ends at its cap: its limit of tool calls, or of time. A
 * turn that ended after repeated model errors says `retries_exhausted` too, but with another
 * error before it, and is not carried on: that one a person must look at.
 */
export const CAP_ERRORS: ReadonlySet<string> = new Set(["tool_limit", "model_request_timeout"])
