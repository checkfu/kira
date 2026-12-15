import { noteOf, sentWithBlock } from "@kira/board/SentWith"
import type { KeptWith, SentWith } from "@kira/board/SentWith"

// The host takes messages of a length, and refuses one that is longer, the same way each time it is
// sent. So a long one goes as several, here and nowhere else.

/** The most characters (UTF-16 code units) the host takes in one message. */
export const MESSAGE_MOST = 16_384
/**
 * The least a message holds when more of its text follows. High enough that the longest prompt Kira
 * takes (100,000 characters) is seven messages: the host takes eight events at a time.
 */
const MESSAGE_LEAST = 14_400

/** Where to cut a text that is too long: after a paragraph, else a line, else a word, else anywhere. */
const cutOf = (text: string, most: number): number => {
	const least = Math.min(MESSAGE_LEAST, most - 1)
	for (const end of ["\n\n", "\n", " "]) {
		const at = text.lastIndexOf(end, most - end.length) + end.length
		if (at >= least) {
			return at
		}
	}
	// never through the middle of a character that takes two units
	return /[\uD800-\uDBFF]/u.test(text.charAt(most - 1)) ? most - 1 : most
}

/** A text as the messages it goes in, in order: put together again they are the text, unchanged. */
export const piecesOf = (text: string, most = MESSAGE_MOST): ReadonlyArray<string> => {
	const pieces: Array<string> = []
	let rest = text
	while (rest.length > most) {
		const at = cutOf(rest, most)
		pieces.push(rest.slice(0, at))
		rest = rest.slice(at)
	}
	return [...pieces, rest]
}

/** One message to a session: its words, and what goes with them when it is not only a person's. */
export interface HostMessage {
	readonly text: string
	readonly sent: SentWith | null
}

/** A text as the messages it goes in, each carrying what is sent with it and no longer than the host takes. */
export const messagesOf = (
	text: string,
	sent: SentWith | null = null,
): ReadonlyArray<HostMessage> =>
	piecesOf(text, MESSAGE_MOST - (sent === null ? 0 : sentWithBlock(sent).length)).map(
		(piece, index) => ({
			text: piece,
			// files go once, with the first
			sent: index === 0 || sent?.kira !== undefined ? sent : null,
		}),
	)

const ABOUT: SentWith = { kira: noteOf("about", "What Kira told it first") }

/** What Kira tells an agent of its session: each message carries a note that says so. */
export const aboutPieces = (text: string): ReadonlyArray<HostMessage> =>
	text === "" ? [] : messagesOf(text, ABOUT)

/** What a session begins with. */
interface Opening {
	/** what Kira tells its agent first */
	readonly about?: string | undefined
	readonly text: string
	/** what goes with `text` when it is not only a person's words */
	readonly sent?: SentWith | undefined
	readonly given?: string | undefined
}

/**
 * A session's first messages, which the host reads as one turn: what Kira tells its agent, what its
 * person asks, and what it is given to work on after that.
 */
export const openingOf = (opening: Opening): ReadonlyArray<HostMessage> => {
	const asked = messagesOf(opening.text, opening.sent ?? null)
	// said to the agent, and by it a feed knows the pieces for one prompt: see withOneOpening
	const long =
		asked.length === 1
			? ""
			: `What your person asks is long, so it comes as ${asked.length} messages, one after the other.`
	return [
		...aboutPieces([opening.about ?? "", long].filter((part) => part !== "").join("\n\n")),
		...asked,
		...aboutPieces(opening.given ?? ""),
	]
}

/** What was kept for a first message, as `openingOf` takes it. */
export const keptOpening = ({ about, ...sent }: KeptWith): Pick<Opening, "about" | "sent"> => ({
	...(about === undefined ? {} : { about }),
	// a person's own first words with no files go with nothing
	...(sent.kira === undefined && sent.files === undefined ? {} : { sent }),
})
