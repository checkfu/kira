import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { MadeBy } from "./Pictures.ts"

// Every file a bot saved for its person as an output, over their conversations with it: what the
// server answers, and what the page's Library lists.

/** The conversation something is from, as a row names and links it. */
const From = {
	chat: Schema.String,
	/** the conversation's title */
	title: Schema.String,
	/** whose it is with */
	bot: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
}

export const BotLibrary = Schema.Struct({
	/** newest first; one saved again unchanged is listed once, from when it was first saved */
	files: Schema.Array(
		Schema.Struct({
			...From,
			id: Schema.String,
			name: Schema.String,
			size: Schema.Int,
			/** which of the conversation's runs it was saved by: 1 is the first, 0 a picture kira had made */
			turn: Schema.Int,
			/** on a picture a model made */
			made: Schema.optional(MadeBy),
			at: Schema.Finite,
		}),
	),
	/** what the agent service did not save, and why: a whole run's has no path */
	skipped: Schema.Array(
		Schema.Struct({
			...From,
			path: Schema.NullOr(Schema.String),
			reason: Schema.String,
			turn: Schema.Int,
		}),
	),
	/** the conversations whose files could not be read, or not all of them: never shown as none */
	unread: Schema.Array(Schema.Struct({ ...From, why: Schema.String })),
	/** how many of the conversations the agent service no longer has, and their files with them */
	gone: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
	/** where the next conversations start; null when these are the last */
	next: Schema.NullOr(Schema.Int),
})
export type BotLibrary = typeof BotLibrary.Type
