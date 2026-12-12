import * as Schema from "effect/Schema"

/**
 * What a Code session's live feed carries, from Kira's server to the screen: each thing that happened
 * in the session (`Event`), and pieces of the reply the agent is still writing (`Preview`). The
 * server reads them from the agent's host and passes them on in this shape, so the screen never
 * depends on the host's.
 */

/** One thing that happened in a session. */
export const CodeEvent = Schema.Struct({
	/** its place in the session, counting from 1; the feed resumes after the last one seen */
	seq: Schema.Int,
	id: Schema.String,
	/** user.message, agent.message, agent.tool_use, agent.tool_result, session.status_idle, … */
	type: Schema.String,
	/** ISO time */
	at: Schema.String,
	/** a message's text, a tool call's input in one line, a result's output, an error, or why a turn stopped */
	text: Schema.String,
	/** the tool a call used */
	tool: Schema.NullOr(Schema.String),
	/** the call a tool event belongs to */
	toolId: Schema.NullOr(Schema.String),
	/** what kind of call: read, search, write, execute, web, other */
	kind: Schema.NullOr(Schema.String),
	isError: Schema.Boolean,
	/** for the end of a turn: the tokens it used, in and out */
	tokens: Schema.Int,
})
export type CodeEvent = typeof CodeEvent.Type

export const CodeFeedItem = Schema.Union([
	Schema.TaggedStruct("Event", { event: CodeEvent }),
	/** the reply so far, while the agent writes it; the Event with the same id replaces it */
	Schema.TaggedStruct("Preview", { id: Schema.String, text: Schema.String }),
])
export type CodeFeedItem = typeof CodeFeedItem.Type
