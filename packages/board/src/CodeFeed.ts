import * as Schema from "effect/Schema"

/**
 * What a Code session's live feed carries, from Kira's server to the screen: each thing that happened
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
})
export type CodeChange = typeof CodeChange.Type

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
	/** for an edit or a write: what it did to its file */
	change: Schema.optional(Schema.NullOr(CodeChange)),
})
export type CodeEvent = typeof CodeEvent.Type

export const CodeFeedItem = Schema.Union([
	Schema.TaggedStruct("Event", { event: CodeEvent }),
	/** the reply so far, while the agent writes it; the Event with the same id replaces it */
	Schema.TaggedStruct("Preview", { id: Schema.String, text: Schema.String }),
])
export type CodeFeedItem = typeof CodeFeedItem.Type

/**
 * The last line of a feed the host would not give: the host's status, or 0 when it gave none.
 * Said, not hidden as a feed that simply ended, so whoever follows it knows to ask less often.
 */
export const CodeFeedBroke = Schema.TaggedStruct("Broke", { status: Schema.Int })
export type CodeFeedBroke = typeof CodeFeedBroke.Type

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
 * how many edits or writes made it so. A call whose result was an error
 * changed nothing, and is left out.
 */
export const changedFiles = (events: ReadonlyArray<CodeEvent>, root?: string) => {
	const failed = new Set(
		events
			.filter((event) => event.type.endsWith("tool_result") && event.isError)
			.flatMap((event) => (event.toolId === null ? [] : [event.toolId])),
	)
	const counts = new Map<string, number>()
	let more = false
	let size = 0
	for (const event of events) {
		const change = event.change
		if (
			change === undefined ||
			change === null ||
			(event.toolId !== null && failed.has(event.toolId)) ||
			(event.id !== "" && failed.has(event.id))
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
