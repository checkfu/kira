import { isPictureFile, readPaths, readSentWith, withPaths } from "@kira/board/SentWith"
import { CHANGE_TEXT_MOST, CodeEvent } from "@kira/board/CodeFeed"
import type { CodeChange, CodeGate } from "@kira/board/CodeFeed"
import { FORM_TOOL, saidOfReply, serverFormOf } from "@kira/board/ServerForms"
import type { ServerForm } from "@kira/board/ServerForms"
import { inputSaid } from "@kira/wire/ToolInput"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { isLost } from "./LostTurns.ts"
import type { LostEvent } from "./LostTurns.ts"
import { TOLD } from "./ToldWith.ts"

/**
 * A session's events as the host stores them, and how kira reads them: the decoders (`StoredEvent`,
 * the streamed previews) and the one shape they come out as (`CodeEvent`, `CodeFeedItem`). Nothing
 * here calls the host, so each decoder can be read and tested on its own.
 */

const Block = Schema.Struct({ type: Schema.String, text: Schema.optional(Schema.String) })

/** The most of a no's reason the feed carries. */
export const DENY_REASON_SHOWN = 2000

/** One thing mounted in a session: what kira reads of it. */
export const HostResource = Schema.Struct({
	type: Schema.String,
	file_id: Schema.optional(Schema.String),
	mount_path: Schema.optional(Schema.String),
})

/** One event of a session as the host stores it: what kira reads of it. */
export const StoredEvent = Schema.Struct({
	id: Schema.String,
	seq: Schema.Int,
	type: Schema.String,
	created_at: Schema.optional(Schema.String),
	content: Schema.optional(Schema.Union([Schema.String, Schema.Array(Block)])),
	name: Schema.optional(Schema.String),
	tool_kind: Schema.optional(Schema.NullOr(Schema.String)),
	input: Schema.optional(Schema.Unknown),
	tool_use_id: Schema.optional(Schema.String),
	mcp_tool_use_id: Schema.optional(Schema.String),
	/** on a call of a connected server's tool: which server */
	mcp_server_name: Schema.optional(Schema.NullOr(Schema.String)),
	is_error: Schema.optional(Schema.NullOr(Schema.Boolean)),
	/** on a tool call: "ask" when it stopped for its person's yes before running */
	evaluated_permission: Schema.optional(Schema.NullOr(Schema.String)),
	/** on a plan tool's result: the call it answers */
	custom_tool_use_id: Schema.optional(Schema.String),
	/** on a tool result: set ("blocked") when the call never ran because its person said no */
	rejected: Schema.optional(Schema.NullOr(Schema.String)),
	/** on a person's answer to an ask: "allow" or "deny" */
	result: Schema.optional(Schema.NullOr(Schema.String)),
	/** on a person's yes: what they changed the call to, which ran in place of what was asked */
	edited_input: Schema.optional(Schema.Unknown),
	/** on a person's no: the reason they gave */
	deny_message: Schema.optional(Schema.NullOr(Schema.String)),
	error: Schema.optional(
		Schema.NullOr(
			Schema.Struct({
				message: Schema.optional(Schema.String),
				type: Schema.optional(Schema.String),
			}),
		),
	),
	stop_reason: Schema.optional(
		Schema.NullOr(
			Schema.Struct({
				type: Schema.String,
				/** what a turn that stopped to ask waits on: the tool calls that want a yes */
				event_ids: Schema.optional(Schema.Array(Schema.String)),
			}),
		),
	),
	usage: Schema.optional(
		Schema.NullOr(
			Schema.Struct({
				input_tokens: Schema.optional(Schema.Int),
				output_tokens: Schema.optional(Schema.Int),
				cache_read_input_tokens: Schema.optional(Schema.Int),
				cache_creation_input_tokens: Schema.optional(Schema.Int),
			}),
		),
	),
})

const PreviewStart = Schema.Struct({
	type: Schema.Literal("event_start"),
	event: Schema.Struct({ id: Schema.String, type: Schema.String }),
})

const PreviewDelta = Schema.Struct({
	type: Schema.Literal("event_delta"),
	event_id: Schema.String,
	delta: Schema.Struct({
		content: Schema.optional(Schema.Struct({ text: Schema.optional(Schema.String) })),
	}),
})

const StreamData = Schema.Union([PreviewStart, PreviewDelta, StoredEvent])
export const readStreamData = Schema.decodeUnknownOption(Schema.fromJsonString(StreamData))

/** The fields of a tool call's input that say, in a line, what it did. */
const ToolInput = Schema.Struct({
	command: Schema.optional(Schema.Unknown),
	cmd: Schema.optional(Schema.Unknown),
	path: Schema.optional(Schema.String),
	file_path: Schema.optional(Schema.String),
	pattern: Schema.optional(Schema.String),
	query: Schema.optional(Schema.String),
	url: Schema.optional(Schema.String),
})
const decodeToolInput = Schema.decodeUnknownOption(ToolInput)

/** What a call ran, all of it; or the file, words or address it was about, alone: its row's name. */
const inputLine = (input: unknown): string => {
	const read = Option.getOrUndefined(decodeToolInput(input))
	const about =
		read === undefined || read.command !== undefined || read.cmd !== undefined
			? undefined
			: (read.path ?? read.file_path ?? read.pattern ?? read.query ?? read.url)
	return about ?? inputSaid(input)
}

/** The inputs of an edit or a write, in the shapes coding agents give them. */
const ChangeInput = Schema.Struct({
	path: Schema.optional(Schema.String),
	file_path: Schema.optional(Schema.String),
	/** a write: the whole file */
	content: Schema.optional(Schema.String),
	edits: Schema.optional(
		Schema.Array(
			Schema.Struct({
				oldText: Schema.optional(Schema.String),
				newText: Schema.optional(Schema.String),
				old_string: Schema.optional(Schema.String),
				new_string: Schema.optional(Schema.String),
			}),
		),
	),
	oldText: Schema.optional(Schema.String),
	newText: Schema.optional(Schema.String),
	old_string: Schema.optional(Schema.String),
	new_string: Schema.optional(Schema.String),
})
const decodeChangeInput = Schema.decodeUnknownOption(ChangeInput)

/**
 * What a tool call did to a file, when its input is an edit or a write: each
 * text at most CHANGE_TEXT_MOST characters. Null for any other call.
 */
export const changeOf = (input: unknown): CodeChange | null =>
	Option.match(decodeChangeInput(input), {
		onNone: () => null,
		onSome: (i) => {
			const path = i.path ?? i.file_path
			if (path === undefined) {
				return null
			}
			const pairs =
				i.edits?.map((edit) => ({
					before: edit.oldText ?? edit.old_string,
					after: edit.newText ?? edit.new_string,
				})) ??
				(i.oldText !== undefined || i.old_string !== undefined
					? [{ before: i.oldText ?? i.old_string, after: i.newText ?? i.new_string }]
					: undefined)
			const whole = pairs === undefined
			const raw =
				pairs ?? (i.content === undefined ? undefined : [{ before: "", after: i.content }])
			if (
				raw === undefined ||
				raw.some((edit) => edit.before === undefined || edit.after === undefined)
			) {
				return null
			}
			let cut = false
			const capped = (text: string) => {
				if (text.length <= CHANGE_TEXT_MOST) {
					return text
				}
				cut = true
				return text.slice(0, CHANGE_TEXT_MOST)
			}
			const edits = raw.map((edit) => ({
				before: capped(edit.before ?? ""),
				after: capped(edit.after ?? ""),
			}))
			return { path, edits, whole, cut }
		},
	})

/**
 * A message's words, and the note with it when kira wrote it. What kira tells the agent of turns it
 * lost, or beside the words (ToldWith.ts), is a block of its own too, and is in neither.
 */
export const saidIn = (content: (typeof StoredEvent.Type)["content"]) => {
	if (content === undefined || typeof content === "string") {
		return {
			text: content ?? "",
			plain: content ?? "",
			pictures: 0,
			kira: null,
			files: [],
			attached: [],
		}
	}
	const { sent, words } = readSentWith(
		content.flatMap((block) => (block.type === "text" ? [block.text ?? ""] : [])),
	)
	// the last block is always the person's, whatever it begins with
	const own = words
		.filter((each, index) => index === words.length - 1 || !(isLost(each) || each.startsWith(TOLD)))
		.join("")
	// files sent before a message carried them are named under its words
	const said = sent === null ? readPaths(own) : { text: own, files: sent.files ?? [] }
	const pictures = content.filter((block) => block.type === "image").length
	return {
		// with the picture count written into it, for what is told to an agent; `plain` is the person's words
		text: withPictures(said.text, pictures),
		plain: said.text,
		pictures,
		kira: sent?.kira ?? null,
		files: said.files,
		attached: (sent?.attached ?? []).map(({ name, title }) => ({ name, title })),
	}
}
export const textOf = (content: (typeof StoredEvent.Type)["content"]) => saidIn(content).text

/** A message for the agent to be told of again: with where its files are, which it is to find. */
const toldAgain = (content: (typeof StoredEvent.Type)["content"]) => {
	const { text, kira, files } = saidIn(content)
	return {
		text: withPaths(
			text,
			files.map((file) => file.path),
		),
		kira,
	}
}

/** Words said in a session: whose, when on the host's clock, and whether the bot lost the turn they began. */
export interface SessionWords {
	readonly by: "person" | "bot" | "kira"
	readonly text: string
	readonly at: number
	readonly lost: boolean
}

/** An event as an account of lost turns reads it; `failed` is what a call that failed answered. */
export const lostEventOf = (event: typeof StoredEvent.Type, failed?: string): LostEvent => ({
	seq: event.seq,
	type: event.type,
	...(event.type === "session.error"
		? { text: event.error?.message ?? "", kind: event.error?.type ?? null }
		: event.name === undefined
			? toldAgain(event.content)
			: { text: inputLine(event.input) }),
	tool: event.name ?? null,
	failed,
	stopped: event.stop_reason?.type ?? null,
})

/** A message's words, then how many pictures came with it: what a transcript can show of them. */
export const withPictures = (text: string, pictures: number) =>
	pictures === 0
		? text
		: `${text}${text === "" ? "" : "\n\n"}(${pictures === 1 ? "a picture" : `${pictures} pictures`})`

/**
 * Where a tool call stands with its person's yes, on the events that say so: a call the host
 * stopped to ask about, the person's answer, and the result of a call they denied. A call that
 * ran unasked, and every event of a host that does not say, has none.
 */
const gateOf = (event: typeof StoredEvent.Type, isCall: boolean): CodeGate | null => {
	if (isCall) {
		return event.evaluated_permission === "ask" ? "asked" : null
	}
	if (event.type === "user.tool_confirmation") {
		return event.result === "allow" ? "allowed" : event.result === "deny" ? "denied" : null
	}
	return event.type.endsWith("tool_result") &&
		event.rejected !== undefined &&
		event.rejected !== null
		? "denied"
		: null
}

/**
 * The form a connected server asks to have filled in, where a call stopped for one. The service sends
 * it as a call of a custom tool, as kira's own tools are, but names the server: no name a server
 * gives its tool makes it one of kira's.
 */
export const formOf = (event: typeof StoredEvent.Type): ServerForm | undefined =>
	event.type === "agent.custom_tool_use" &&
	event.mcp_server_name !== undefined &&
	event.mcp_server_name !== null
		? serverFormOf(event.name ?? "a tool", event.input)
		: undefined

/** A host's event as kira's feed carries it. */
export const codeEventOf = (event: typeof StoredEvent.Type): CodeEvent => {
	const isCall =
		event.type === "agent.tool_use" ||
		event.type === "agent.mcp_tool_use" ||
		event.type === "agent.custom_tool_use"
	const gate = gateOf(event, isCall)
	const form = formOf(event)
	// what a person filled in is for the server that asked: the feed says only that it was answered
	const replied =
		event.type === "user.custom_tool_result" ? saidOfReply(textOf(event.content)) : undefined
	const said =
		event.type === "user.message"
			? saidIn(event.content)
			: { plain: "", pictures: 0, kira: null, files: [], attached: [] }
	const { kira, files, attached } = said
	// a picture a person sent is shown as the file it was kept as (isPictureFile); one that was not
	// kept can only be counted: no placeholder is put among their words
	const unkept = Math.max(
		0,
		said.pictures - files.filter((file) => isPictureFile(file.name)).length,
	)
	return CodeEvent.make({
		seq: event.seq,
		id: event.id,
		type: event.type,
		at: event.created_at ?? "",
		text: isCall
			? form === undefined
				? inputLine(event.input)
				: form.parts.map(({ message }) => message).join("\n\n")
			: event.type === "session.error"
				? (event.error?.message ?? event.error?.type ?? "Something went wrong.")
				: event.type === "session.status_idle"
					? (event.stop_reason?.type ?? "")
					: event.type === "user.tool_confirmation"
						? // a no's reason, as its person wrote it; a yes says what the call was changed to, if it was
							event.edited_input === undefined
							? (event.deny_message ?? "").slice(0, DENY_REASON_SHOWN)
							: inputLine(event.edited_input)
						: event.type === "user.message"
							? said.plain
							: (replied ?? textOf(event.content)),
		tool: form === undefined ? (event.name ?? null) : FORM_TOOL,
		toolId: event.tool_use_id ?? event.mcp_tool_use_id ?? event.custom_tool_use_id ?? null,
		// an edit or a write: what it did, for the session's changes
		...(isCall && form === undefined ? { change: changeOf(event.input) } : {}),
		...(gate === null ? {} : { gate }),
		...(kira === null ? {} : { kira }),
		...(unkept === 0 ? {} : { pictures: unkept }),
		...(files.length === 0 ? {} : { files }),
		...(attached.length === 0 ? {} : { attached }),
		// an error's is the host's name for it: by that a turn at the host's limit is told from a failure
		kind: event.type === "session.error" ? (event.error?.type ?? null) : (event.tool_kind ?? null),
		isError: event.is_error === true,
		tokens:
			(event.usage?.input_tokens ?? 0) +
			(event.usage?.output_tokens ?? 0) +
			(event.usage?.cache_read_input_tokens ?? 0) +
			(event.usage?.cache_creation_input_tokens ?? 0),
	})
}
