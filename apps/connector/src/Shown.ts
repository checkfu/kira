import { SHOWN_MOST } from "@kira/wire/MachineApi"
import type { Read } from "./Core.ts"

/**
 * What a session's terminal showed, as kira keeps it once the terminal is gone: the end of
 * its screen and the history above it, as text. The core gives it,
 * so nothing here taps the terminal's stream; this cuts it to what kira keeps of one.
 */

/** How many lines of history above the screen are asked of the core: more than fit in what is kept. */
export const SHOWN_LINES = 5000

const utf8 = new TextEncoder()
const text = new TextDecoder()

/**
 * The end of what a terminal showed: all of it when it is no more than `most` bytes,
 * else its last whole lines that fit. One line longer than that gives its end, on a
 * whole letter. Nothing when all it showed is blank.
 */
export const shownEnd = (shown: string, most: number = SHOWN_MOST): string => {
	if (shown.trim() === "") {
		return ""
	}
	const bytes = utf8.encode(shown)
	if (bytes.byteLength <= most) {
		return shown
	}
	let from = bytes.byteLength - most
	// never in the middle of a letter: a byte that continues one is skipped
	while (from < bytes.byteLength && ((bytes[from] ?? 0) & 0xc0) === 0x80) {
		from += 1
	}
	const end = text.decode(bytes.subarray(from))
	// from the first whole line, unless what is left is one line
	const line = end.indexOf("\n")
	return bytes[from - 1] === 0x0a || line === -1 ? end : end.slice(line + 1)
}

/** Why part of what a terminal showed is not in what was read of it; null when all of it is. */
const missing = (read: Read): string | null => {
	if (read.complete !== false) {
		return null
	}
	switch (read.why) {
		case "working": {
			return "[Only the screen: the lines above it cannot be read while its agent works.]"
		}
		case "blocked": {
			return "[Only the screen: the lines above it cannot be read while its agent waits for an answer.]"
		}
		case "error": {
			return "[Only the screen: the lines above it cannot be read after its agent hit an error.]"
		}
		default: {
			return "[Some of what it showed may be missing.]"
		}
	}
}

/**
 * What kira keeps of a reading: its end, and above it a line that says so when part of what the
 * terminal showed is missing from it. The line counts towards what is kept.
 */
export const keptOf = (read: Read, most: number = SHOWN_MOST): string => {
	const note = missing(read)
	if (note === null) {
		return shownEnd(read.text, most)
	}
	const end = shownEnd(read.text, most - utf8.encode(note).byteLength - 1)
	return end === "" ? "" : `${note}\n${end}`
}
