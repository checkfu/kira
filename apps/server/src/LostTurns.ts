import { isCarryOn } from "@kira/board/CarryOn"
import { aboutWords, isAbout } from "@kira/board/CodeFeed"
import type { KiraNote } from "@kira/board/SentWith"
import { MESSAGE_MOST } from "./HostMessages.ts"

// The agent service keeps nothing of a turn that did not end by itself: one its person stopped, one
// that reached a limit, one whose model failed. Not what was asked, not what was done. SEEN on a real
// deployment: a session carried on after 64 tool calls answered "I can't see what the last task was".
// So the next message to such a session brings an account of it, as a block of its own in that same
// message: one is never without the other, and no feed shows it, since it is not what its person said.

/** How an account begins, by which it is known for Kira's. */
export const LOST =
	"[From Kira: your last turn was stopped or reached a limit, and you remember nothing of it. This is what it was.]"

/** An event of a session, as an account reads it. */
export interface LostEvent {
	readonly seq: number
	readonly type: string
	/** a message's words, or what a tool was called with, in a line */
	readonly text: string
	readonly tool: string | null
	/** on a call that failed: what it answered, such as which steps a script had made before it stopped */
	readonly failed?: string | undefined
	/** a message Kira wrote by itself: what it is */
	readonly kira?: KiraNote | null
	/** on the end of a turn: why it ended */
	readonly stopped: string | null
}

/** The turns the service dropped: the events between its last turn that ended by itself and its last end. */
export interface LostSpan {
	readonly after: number
	readonly until: number
	readonly asked: ReadonlyArray<LostEvent>
}

/**
 * The dropped turns at the end of a session, from its messages, its stops and how it stood, the
 * newest first. None when the last turn ended by itself, rests on a yes, or never was, or when a
 * message was sent since, which brought the account.
 */
export const lostSpan = (events: ReadonlyArray<LostEvent>): LostSpan | null => {
	const last = events.findIndex((event) => event.type === "session.status_idle")
	const end = events[last]
	if (end === undefined || end.stopped === "requires_action") {
		return null
	}
	// something was said since: the account went with that
	if (events.slice(0, last).some((event) => event.type === "user.message")) {
		return null
	}
	/** Whether the turn that ended here is still the agent's to remember. */
	const kept = (at: number): boolean => {
		if (events[at]?.stopped !== "end_turn") {
			return false
		}
		// one its person stopped says `end_turn` too: it is told by the stop before its end
		const before = events.slice(at + 1)
		const turn = before.findIndex((event) => event.type === "session.status_idle")
		return !before
			.slice(0, turn === -1 ? before.length : turn)
			.some((event) => event.type === "user.interrupt")
	}
	const keptAt = events.findIndex(
		(event, at) => at >= last && event.type === "session.status_idle" && kept(at),
	)
	if (keptAt === last) {
		return null
	}
	const lost = events.slice(last, keptAt === -1 ? events.length : keptAt)
	return {
		after: events[keptAt]?.seq ?? 0,
		until: end.seq,
		asked: lost.filter((event) => event.type === "user.message" && event.text !== "").toReversed(),
	}
}

const cut = (text: string, most: number): string =>
	text.length <= most ? text : `${text.slice(0, Math.max(0, most - 1))}…`

const inLine = (text: string): string => text.replaceAll(/\s+/gu, " ").trim()

/** What a script answers when it stops names each call it made: the same call many times over is counted. */
const counted = (text: string): string =>
	text.replaceAll(
		// from the start of a word: from each letter of a long one, it would take time by the square of it
		/(?<![\w.-])([\w.-]+ \(\w+\))(?:, \1)+/gu,
		(run, call: string) => `${call} x ${run.split(", ").length}`,
	)

/** The most characters of one call's line. */
const CALL_MOST = 200
/**
 * The same for the last call, and for what a failed one answered. SEEN on a real deployment: a bot
 * put seventy commands in one script, told only its first 200 characters, and began again at the first.
 */
const LAST_MOST = 1500
/** Less room than this holds no account worth sending. */
const ROOM_LEAST = 400

/**
 * What to tell the agent of its dropped turns, in at most `room` characters: what its session is
 * about, what it was asked, what it did (`did`, the newest first) and what it said last. What was
 * asked comes first for room, and the newest calls before the older.
 */
export const accountOf = (
	{ after, until, asked }: LostSpan,
	did: ReadonlyArray<LostEvent>,
	room: number,
): string | null => {
	const most = Math.min(room, MESSAGE_MOST) - LOST.length - 200
	if (most < ROOM_LEAST) {
		return null
	}
	const about = asked
		.filter(isAbout)
		.map((event) => aboutWords(event.text))
		.join("\n\n")
	const words = asked
		.filter((event) => !isAbout(event) && !isCarryOn(event))
		.map((event) => event.text)
		.join("\n\n")
	const within = did.filter((event) => event.seq > after && event.seq < until)
	const said = within.find((event) => event.type === "agent.message" && event.text !== "")
	const parts = [
		about === "" ? "" : `About this session:\n${cut(about, Math.floor(most / 4))}`,
		// SEEN on a real deployment: told only what it was asked, a bot obeyed a "stop" it still remembered
		words === ""
			? ""
			: `What you were asked, after everything you remember, so it stands over anything earlier:\n${cut(words, Math.floor(most / 3))}`,
		said === undefined ? "" : `What you said last:\n${cut(said.text, Math.floor(most / 8))}`,
	].filter((part) => part !== "")
	let left = most - parts.reduce((sum, part) => sum + part.length + 2, 0)
	const calls = within.filter((event) => event.tool !== null)
	const lines: Array<string> = []
	for (const call of calls) {
		const most = lines.length === 0 ? LAST_MOST : CALL_MOST
		const failed =
			call.failed === undefined
				? ""
				: `\n  It failed, answering: ${cut(counted(inLine(call.failed)), most)}`
		const line = `- ${call.tool}: ${cut(inLine(call.text), most)}${failed}`
		if (line.length + 1 > left) {
			break
		}
		left -= line.length + 1
		lines.push(line)
	}
	const older = calls.length - lines.length
	const done =
		lines.length === 0
			? []
			: [
					`What you did, oldest first${older === 0 ? "" : `, after ${older} or more before these`}:\n${lines.toReversed().join("\n")}`,
				]
	return [
		LOST,
		...parts,
		...done,
		"What you changed is as you left it. Look before you do a step again, and go on from the first one not done. A turn has room for 64 tool calls, and each call a script makes counts as one: don't start over a script that can't end within it.",
	].join("\n\n")
}
