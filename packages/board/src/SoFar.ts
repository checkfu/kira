import type { CodeEvent } from "./CodeFeed.ts"
import { isAbout } from "./CodeFeed.ts"

// A conversation told in words, for an agent that was not in it: the turns before the one a new
// session was made from. Any agent can read it, whatever kept the first one's own memory.

/** The most characters of it: enough for the last few turns, and a small part of what an agent can hold. */
const SO_FAR_MOST = 24_000
/** The most of one message of an earlier turn, which is told short. */
const SHORT_MOST = 400
/** The most files named in one turn. */
const FILES_MOST = 20

interface ToldTurn {
	readonly asked: string
	readonly answered: ReadonlyArray<string>
	readonly files: ReadonlyArray<string>
}

const cut = (text: string, most: number) =>
	text.length <= most ? text : `${text.slice(0, most).replace(/[\uD800-\uDBFF]$/u, "")} [cut]`

const turnsIn = (events: ReadonlyArray<CodeEvent>): ReadonlyArray<ToldTurn> => {
	const turns: Array<{ asked: string; answered: Array<string>; files: Set<string> }> = []
	for (const event of events) {
		if (event.type === "user.message") {
			if (!isAbout(event)) {
				turns.push({ asked: event.text.trim(), answered: [], files: new Set() })
			}
			continue
		}
		const turn = turns.at(-1)
		if (event.type === "agent.message" && event.text.trim() !== "") {
			turn?.answered.push(event.text.trim())
		}
		if (event.change !== undefined && event.change !== null) {
			turn?.files.add(event.change.path)
		}
	}
	return turns.map((turn) => ({ ...turn, files: [...turn.files] }))
}

const filesLine = (files: ReadonlyArray<string>) =>
	files.length === 0
		? []
		: [
				`Files changed: ${files.slice(0, FILES_MOST).join(", ")}${files.length > FILES_MOST ? ` and ${files.length - FILES_MOST} more` : ""}`,
			]
const whole = ({ asked, answered, files }: ToldTurn) =>
	[
		`Person: ${asked}`,
		...(answered.length === 0 ? [] : [`Agent: ${answered.join("\n\n")}`]),
		...filesLine(files),
	].join("\n\n")
const short = ({ asked, files }: ToldTurn) =>
	[`Person: ${cut(asked, SHORT_MOST)}`, ...filesLine(files)].join("\n")

/**
 * The conversation of some events, oldest first: the newest turns whole, those before them as what
 * the person said and the files that changed, and the oldest left out and counted once there is no
 * room. Empty where nothing was said.
 */
export const soFar = (events: ReadonlyArray<CodeEvent>, most = SO_FAR_MOST): string => {
	const newest = turnsIn(events).toReversed()
	const told: Array<string> = []
	let left = most
	let shortening = false
	for (const [index, turn] of newest.entries()) {
		const full = whole(turn)
		// a quarter is kept for the turns told short
		shortening ||= full.length > left - most / 4
		// the last thing said is always told, as much of it as there is room for
		const words = !shortening ? full : index === 0 ? cut(full, most) : short(turn)
		if (index > 0 && words.length > left) {
			break
		}
		told.push(words)
		left -= words.length
	}
	const out = newest.length - told.length
	return [
		...(out === 0 ? [] : [`(${out} earlier ${out === 1 ? "turn is" : "turns are"} left out)`]),
		...told.toReversed(),
	].join("\n\n")
}

/**
 * A conversation told after the one it went on from: that one's words first, or their end where there is
 * no room for all of them.
 */
export const after = (before: string | null, now: string, most = SO_FAR_MOST): string => {
	const room = most - now.length
	if (before === null || room < SHORT_MOST) {
		return now
	}
	const kept =
		before.length <= room
			? before
			: `(the beginning is left out)\n\n${before.slice(-room).replace(/^[\uDC00-\uDFFF]/u, "")}`
	return now === "" ? kept : `${kept}\n\n${now}`
}

/**
 * Said to the agent of a session that goes on from another, ahead of its first words: `inItsFolder`, in
 * that one's own folder, or somewhere else.
 */
export const goesOnNote = (told: string, inItsFolder: boolean): string =>
	[
		`[From kira, not your person: this session goes on from an earlier one, which another agent may have worked in. ${
			inItsFolder
				? "You are in its folder and on its branch, with its files as it left them: what was not committed still is not."
				: "You are in a folder of your own, so of its files you have only what your folder was begun from."
		} The conversation until then is below, for you to know what was done. Answer only the message after it.]`,
		told,
		"[That is the end of the earlier conversation. Your person's message follows.]",
	].join("\n\n")
