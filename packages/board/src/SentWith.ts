import { Effect, Option, Schema } from "effect"
import { ATTACHED_NOTICE, AttachedItems } from "./Attached.ts"
import type { AttachedItem } from "./Attached.ts"
import type { Sql } from "./Sql.ts"

// What goes to an agent with a message's words and is not among them: that kira wrote it, not the
// agent's person; and the files its person sent with it, by where the agent finds each. The agent service keeps a message's content and nothing else, so this is a text
// block of its own, the first in the message. A person cannot write one: what they say is always one
// block, so a message that begins like this and has no words after it is their own.

/** A message kira wrote by itself: what it is for, and the line a conversation shows in its place. */
export const KiraNote = Schema.Struct({
	/** one of KIRA_NOTES; any string, so a page from before a new one still reads the message */
	kind: Schema.String,
	line: Schema.String,
})
export type KiraNote = typeof KiraNote.Type

/**
 * Every kind of message kira writes by itself: what it tells an agent of its session as it begins; a
 * turn carried on after the service's cap; one carried on by a backup model; what came of work a bot handed on, or of a coding session
 * it started; a task's run, a watch's and an automation chat step's; what was written on a pull
 * request; the comments made in kira on a session's changes, put together; its owner's press on
 * Merge; a turn taken in a group, on another bot's word; work another bot hands over; an issue given
 * to it; messages that name it; and what a connected app asked it.
 */
export const KIRA_NOTES = [
	"about",
	"carried-on",
	"backup",
	"handed-back",
	"code-stopped",
	"task",
	"automation",
	"watch",
	"pull",
	"comments",
	"merge",
	"group-turn",
	"handed",
	"delegated",
	"named",
	"asked",
] as const
type KiraNoteKind = (typeof KIRA_NOTES)[number]

/** A note of a kind this code knows: what it writes, and all it reads of a message. */
export const KnownNote = Schema.Struct({ ...KiraNote.fields, kind: Schema.Literals(KIRA_NOTES) })
export type KnownNote = typeof KnownNote.Type

/** The longest line a note shows: the words it stands for are read by opening it. */
export const NOTE_LINE_MOST = 120

/** A note, its line on one line and no longer than a line is. */
export const noteOf = (kind: KiraNoteKind, line: string): KnownNote => {
	const one = line.replaceAll(/\s+/gu, " ").trim()
	return {
		kind,
		line: one.length <= NOTE_LINE_MOST ? one : `${one.slice(0, NOTE_LINE_MOST - 1).trimEnd()}…`,
	}
}

/** Where an agent finds the files its person sends it, read only. */
export const UPLOADS = "/mnt/session/uploads"

/** The most files one message is sent with: as many as a session may start with. */
const FILES_SENT_MOST = 20

/** A file sent with a message: what its person sees of it, and where the agent finds it. */
export const SentFile = Schema.Struct({
	name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(255)),
	/** in bytes; not known of one sent before it was kept */
	size: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
	path: Schema.String.check(
		Schema.isPattern(new RegExp(`^${UPLOADS}/`, "u")),
		Schema.isMaxLength(1024),
	),
})
export type SentFile = typeof SentFile.Type
export const SentFiles = Schema.Array(SentFile).check(Schema.isMaxLength(FILES_SENT_MOST))

/** Whether a sent file is a picture a person can be shown, by its name's ending. */
export const isPictureFile = (name: string): boolean =>
	/\.(?:png|jpe?g|gif|webp|avif)$/iu.test(name)

/** What is sent with a message's words. */
export const SentWith = Schema.Struct({
	/** set when kira wrote them */
	kira: Schema.optionalKey(KnownNote),
	files: Schema.optionalKey(SentFiles),
	/** what kira read of the issues, docs and designs the message names, for the agent (Attached.ts) */
	attached: Schema.optionalKey(AttachedItems),
	/** says to the agent that `attached` is data: written whenever it is */
	notice: Schema.optionalKey(Schema.String),
})
export type SentWith = typeof SentWith.Type

/** What is sent with a message, with what kira read of what it names: none leaves it as it was. */
export const withAttached = (sent: SentWith, items: ReadonlyArray<AttachedItem>): SentWith =>
	items.length === 0 ? sent : { ...sent, attached: items, notice: ATTACHED_NOTICE }

/** What is kept for a message that is yet to be sent: the first of a chat or a session. */
export const KeptWith = Schema.Struct({
	...SentWith.fields,
	/** what kira tells the agent before it, in a message of its own: the group it speaks in */
	about: Schema.optionalKey(Schema.String),
})
export type KeptWith = typeof KeptWith.Type

/** The column that holds it, as JSON: null, or anything this code cannot read, is a person's plain words. */
export const KeptWithColumn = Schema.NullOr(Schema.fromJsonString(KeptWith)).pipe(
	Schema.catchDecoding(() => Effect.succeedSome(null)),
)
/** It as the column holds it. */
export const keptJson = Schema.encodeSync(Schema.fromJsonString(KeptWith))
/** The same read strictly, for a rehearsal: what the column takes for plain words throws here. */
export const readKept = Schema.decodeUnknownSync(Schema.fromJsonString(KeptWith))

/** Keeps it with the first message of a chat or a session just made. */
export const keepWith = (sql: Sql, session: string, kept: KeptWith): void => {
	sql.run("UPDATE code_sessions SET sent_with = ? WHERE id = ?", keptJson(kept), session)
}

const MARK = "[From Kira, with this message] "
const AsJson = Schema.fromJsonString(SentWith)
const read = Schema.decodeUnknownOption(AsJson)
const write = Schema.encodeSync(AsJson)

/** The block that goes first in the message. */
export const sentWithBlock = (sent: SentWith): string => `${MARK}${write(sent)}\n\n`

/**
 * A message's text blocks as what was sent with it and the words: nothing was when the first block is
 * not kira's, or when nothing follows it. One that is kira's and cannot be read (a kind from a newer
 * release) leaves the words plain, and is still not among them.
 */
export const readSentWith = (
	blocks: ReadonlyArray<string>,
): { readonly sent: SentWith | null; readonly words: ReadonlyArray<string> } => {
	const [first = "", ...words] = blocks
	return words.length > 0 && first.startsWith(MARK)
		? { sent: Option.getOrNull(read(first.slice(MARK.length))), words }
		: { sent: null, words: blocks }
}

/**
 * A message's words with where each file is written under them: how files were sent before a message
 * carried them beside its words, and how they go back to a box with words that are taken back.
 */
export const withPaths = (text: string, paths: ReadonlyArray<string>): string =>
	paths.length === 0
		? text
		: `${text}${text.trim() === "" ? "" : "\n\n"}${PATHS}${paths.map((path) => `- ${path}`).join("\n")}`
const PATHS = "Attached:\n"
const WITH_PATHS = new RegExp(`(?:^|\\n\\n)${PATHS}((?:- ${UPLOADS}/[^\\n]+(?:\\n|$))+)$`, "u")

/** Such words read again: what its person wrote, and the files named under it. */
export const readPaths = (
	text: string,
): { readonly text: string; readonly files: ReadonlyArray<SentFile> } => {
	const found = WITH_PATHS.exec(text)
	return found === null
		? { text, files: [] }
		: {
				text: text.slice(0, found.index),
				files: (found[1] ?? "")
					.trimEnd()
					.split("\n")
					.map((line) => line.slice(2))
					.map((path) => ({ name: path.slice(path.lastIndexOf("/") + 1), path })),
			}
}
