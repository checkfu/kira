// What an answered approval says of what came of it ends with the address of what it made, as a
// path ("Started "Fix it" on kira's host: /code/code_1"). A path alone reads as nothing a person
// can press: it is split off, so the page can say the words and offer the page.

/** The words of what was said, and the path at its end that leads to the thing it made. */
export interface SaidWithPath {
	readonly words: string
	readonly path: string | null
}

const ENDS_IN_PATH =
	/^(?<words>.*?)\s*(?<path>\/(?:code|issue|doc|design|whiteboard|table|project|automation|chat)\/[\w-]+)\s*$/su

/** Splits a trailing path off what was said; what ends in none is left whole. */
export const saidWithPath = (said: string): SaidWithPath => {
	const found = ENDS_IN_PATH.exec(said)
	const words = found?.groups?.["words"]
	const path = found?.groups?.["path"]
	return words === undefined || path === undefined ? { words: said, path: null } : { words, path }
}
