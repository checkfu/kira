import { ABOUT_SESSION } from "@kira/board/CodeFeed"
import { SAID_PICTURES_MOST } from "@kira/wire/Machine"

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

/** What Kira tells an agent of its session: each message says so first, so a feed can leave it out. */
export const aboutPieces = (text: string): ReadonlyArray<string> =>
	text === ""
		? []
		: piecesOf(text, MESSAGE_MOST - ABOUT_SESSION.length).map((piece) => `${ABOUT_SESSION}${piece}`)

/** The most a turn's words and pictures may hold together, as JSON with the pictures in base64. */
const SEEN_MOST = 1_500_000
/** Room left for what the host puts around each of them: more than it counts. */
const AROUND = 1024

/**
 * Which of the files given to a session its agent can be shown in its first message: the pictures, in
 * the order they were given, as many as the host takes in one and as fit beside the words. `picture` is
 * a picture's size in bytes. One that is left out is still among the session's files.
 */
export const seenAtFirst = (
	files: ReadonlyArray<{ readonly file: string; readonly picture?: number | null | undefined }>,
	texts: ReadonlyArray<string>,
): ReadonlyArray<string> => {
	let room = SEEN_MOST - AROUND - new TextEncoder().encode(JSON.stringify(texts.join("\n"))).length
	const seen: Array<string> = []
	for (const { file, picture } of files) {
		const takes = 4 * Math.ceil((picture ?? 0) / 3) + AROUND
		if (picture !== undefined && picture !== null && takes <= room) {
			room -= takes
			seen.push(file)
		}
	}
	return seen.slice(0, SAID_PICTURES_MOST)
}

/**
 * A session's first messages, which the host reads as one turn: what Kira tells its agent, what its
 * person asks, and what it is given to work on after that.
 */
export const openingOf = (opening: {
	readonly about?: string | undefined
	readonly text: string
	readonly given?: string | undefined
}): ReadonlyArray<string> => {
	const asked = piecesOf(opening.text)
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
