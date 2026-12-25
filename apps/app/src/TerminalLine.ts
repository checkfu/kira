import type { ToPage } from "@kira/wire/Machine"
import { MAX_KEYS } from "@kira/wire/Machine"
import { Schema } from "effect"

// What a page's terminal decides about its line, apart from drawing it: how the line stands, what is
// sent of a paste, when to dial again, and where words are found. TerminalView.ts holds the socket.

/** How a page's line to a shell stands. Only an open one is typed into. */
export const Standing = Schema.Union([
	/** it is being made, or the shell was not shown yet */
	Schema.TaggedStruct("Joining", {}),
	Schema.TaggedStruct("Open", {}),
	/** its machine isn't connected */
	Schema.TaggedStruct("Away", {}),
	/** the line to kira broke, and is dialed again */
	Schema.TaggedStruct("Lost", {}),
	Schema.TaggedStruct("Ended", { why: Schema.String }),
])
export type Standing = typeof Standing.Type

export const JOINING: Standing = { _tag: "Joining" }
export const LOST: Standing = { _tag: "Lost" }

/** How the line stands once kira said this. */
export const heard = (standing: Standing, words: ToPage): Standing => {
	if (words._tag === "ended") {
		return { _tag: "Ended", why: words.reason }
	}
	if (words._tag === "opened") {
		return { _tag: "Open" }
	}
	if (!words.online) {
		return { _tag: "Away" }
	}
	return standing._tag === "Open" ? standing : JOINING
}

/** What a person typed, in pieces kira takes: a long paste is several. */
export const inPieces = (typed: Uint8Array<ArrayBuffer>): ReadonlyArray<Uint8Array<ArrayBuffer>> =>
	Array.from({ length: Math.ceil(typed.length / MAX_KEYS) }, (_, at) =>
		typed.subarray(at * MAX_KEYS, (at + 1) * MAX_KEYS),
	)

/** How long a page waits before it dials again, in milliseconds, after so many tries that came to nothing. */
export const waitBefore = (tries: number): number => Math.min(30_000, 1000 * 2 ** tries)

/** A place in the lines of a terminal: the line, and the letter in it, from 0. */
export interface Spot {
	readonly line: number
	readonly at: number
}

const placesIn = (line: string, needle: string): ReadonlyArray<number> => {
	const places: Array<number> = []
	for (let at = line.indexOf(needle); at !== -1; at = line.indexOf(needle, at + needle.length)) {
		places.push(at)
	}
	return places
}

/**
 * Where the text is next (case does not matter): up from the end, as what a person looks for in a
 * terminal is mostly the last of its kind, or down. Past either end it goes on from the other.
 */
export const findNext = (
	lines: ReadonlyArray<string>,
	text: string,
	from: Spot | null,
	way: "up" | "down",
): Spot | null => {
	const needle = text.toLowerCase()
	if (needle === "") {
		return null
	}
	const spots = lines.flatMap((words, line) =>
		placesIn(words.toLowerCase(), needle).map((at): Spot => ({ line, at })),
	)
	const isAfter = (spot: Spot, than: Spot) =>
		spot.line === than.line ? spot.at > than.at : spot.line > than.line
	const next =
		from === null
			? undefined
			: way === "up"
				? spots.findLast((spot) => isAfter(from, spot))
				: spots.find((spot) => isAfter(spot, from))
	return next ?? (way === "up" ? spots.at(-1) : spots[0]) ?? null
}
