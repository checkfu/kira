import { Option, Schema } from "effect"

// What goes to an agent with a message's words and is not among them: that Kira wrote it, not the
// agent's person. The agent service keeps a message's content and nothing else, so this is a text
// block of its own, the first in the message. A person cannot write one: what they say is always one
// block, so a message that begins like this and has no words after it is their own.

/** A message Kira wrote by itself: what it is for, and the line a conversation shows in its place. */
export const KiraNote = Schema.Struct({
	/** one of KIRA_NOTES; any string, so a page from before a new one still reads the message */
	kind: Schema.String,
	line: Schema.String,
})
export type KiraNote = typeof KiraNote.Type

/**
 * Every kind of message Kira writes by itself: what it tells an agent of its session as it begins; a
 * turn carried on after the service's cap; what came of work a bot handed on, or of a coding session
 * it started; a task's run and a watch's; what was written on a pull request; its owner's press on
 * Merge; and a turn taken in a group, on another bot's word.
 */
export const KIRA_NOTES = [
	"about",
	"carried-on",
	"handed-back",
	"code-stopped",
	"task",
	"watch",
	"pull",
	"merge",
	"group-turn",
] as const
export type KiraNoteKind = (typeof KIRA_NOTES)[number]

/** The longest line a note shows: the words it stands for are read by opening it. */
export const NOTE_LINE_MOST = 120

/** A note, its line on one line and no longer than a line is. */
export const noteOf = (kind: KiraNoteKind, line: string): KiraNote => {
	const one = line.replaceAll(/\s+/gu, " ").trim()
	return {
		kind,
		line: one.length <= NOTE_LINE_MOST ? one : `${one.slice(0, NOTE_LINE_MOST - 1).trimEnd()}…`,
	}
}

/** What is sent with a message's words. */
export const SentWith = Schema.Struct({ kira: KiraNote })
export type SentWith = typeof SentWith.Type

const MARK = "[From Kira, with this message] "
const AsJson = Schema.fromJsonString(SentWith)
const read = Schema.decodeUnknownOption(AsJson)
const write = Schema.encodeSync(AsJson)

/** The block that goes first in the message. */
export const sentWithBlock = (sent: SentWith): string => `${MARK}${write(sent)}\n\n`

/**
 * A message's text blocks as what was sent with it and the words: nothing was when the first block is
 * not Kira's, or when nothing follows it.
 */
export const readSentWith = (
	blocks: ReadonlyArray<string>,
): { readonly sent: SentWith | null; readonly words: ReadonlyArray<string> } => {
	const [first = "", ...words] = blocks
	const sent =
		words.length > 0 && first.startsWith(MARK)
			? Option.getOrNull(read(first.slice(MARK.length)))
			: null
	return sent === null ? { sent, words: blocks } : { sent, words }
}
