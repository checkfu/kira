// A turn on the agent service ends by itself after ten minutes or 64 tool calls, with the session
// left open. A person's long work should not wait for them to type "continue", so Kira says it for
// them, once per capped turn, and a few times in a row at most: then it needs them.

/**
 * What Kira says to an agent whose turn ended at the service's cap. It is Kira's, not a person's:
 * a feed shows it as a quiet line, never as a bubble, because it is exactly this text.
 */
export const CARRY_ON =
	"Your last turn ended at the service's limit, not because you were done. Carry on from where you stopped."

/** The words a feed shows in its place. */
export const CARRIED_ON_WORDS = "Carried on by itself"

/** How many turns in a row a code session is carried on without its person saying anything. */
export const CODE_CARRY_ON_MOST = 20

/** The same for a bot's conversation. */
export const BOT_CARRY_ON_MOST = 10

/** Whether a message was Kira's carrying on, not a person's. */
export const isCarryOn = (text: string): boolean => text === CARRY_ON

/**
 * The errors the service gives when a turn ends at its cap: its limit of tool calls, or of time. A
 * turn that ended after repeated model errors says `retries_exhausted` too, but with another
 * error before it, and is not carried on: that one a person must look at.
 */
export const CAP_ERRORS: ReadonlySet<string> = new Set(["tool_limit", "model_request_timeout"])
