import type { Issue, Status } from "./Issues.ts"
import type { Message } from "./Messages.ts"

// What a coding session started from an issue is told of it, and what starting
// it does to the issue. Read when the session is asked for and again when its
// run starts: the same words both times, from the board as it stands.

/** The most of the issue a session is told: title, description and thread together. */
export const ISSUE_BRIEF_MOST = 8000

/** The statuses a session's start moves on to in progress; one further along stays. */
export const NOT_STARTED: ReadonlyArray<Status> = ["triage", "backlog", "todo"]

/** What the brief reads of the board. */
export interface IssueBriefFrom {
	readonly issue: Issue
	/** The issue's key, as KIR-12. */
	readonly key: string
	/** Its thread's standing messages, oldest first. */
	readonly thread: ReadonlyArray<Message>
	/** Who started the session, as the app names them. */
	readonly startedBy: string
	/** A member's or contact's name, or the address itself. */
	readonly nameOf: (author: string) => string
	/** The issue's fields whose words are from outside ("created" for what it was made with). */
	readonly outsideFields: ReadonlyArray<string>
	/** Which of these messages hold words from outside. */
	readonly outsideAmong: (ids: ReadonlyArray<string>) => ReadonlySet<string>
}

export interface IssueBrief {
	readonly text: string
	/** Some of what it tells is from outside: the session that is told it is too. */
	readonly outside: boolean
	/** Something was left out or cut short to fit. */
	readonly cut: boolean
}

/** The last `most` characters of `text`, after "…" when it is cut. */
const lastOf = (text: string, most: number) => {
	const chars = Array.from(text)
	return chars.length <= most ? text : `…${chars.slice(chars.length - most + 1).join("")}`
}

/** The first `most` characters of `text`, then "…" when it is cut. */
const firstOf = (text: string, most: number) => {
	const chars = Array.from(text)
	return chars.length <= most ? text : `${chars.slice(0, Math.max(0, most - 1)).join("")}…`
}

const lengthOf = (text: string) => Array.from(text).length

/**
 * The issue as the session is told it: its key and title, its description, and
 * the latest of its thread, at most ISSUE_BRIEF_MOST characters of those
 * together, the newest messages kept. It says when something was left out,
 * and asks for the issue's key in a pull request, which links the two until
 * the code host tells Kira itself.
 */
export const issueBriefOf = (from: IssueBriefFrom): IssueBrief => {
	const { issue, key } = from
	let left = ISSUE_BRIEF_MOST - lengthOf(issue.title)
	const description = firstOf(issue.description, Math.max(0, left))
	const descriptionCut = description !== issue.description
	left -= lengthOf(description)
	// newest first, while they fit; the newest is cut to fit rather than left out
	const told: Array<string> = []
	const toldIds: Array<string> = []
	for (const message of from.thread.toReversed()) {
		const line = `${from.nameOf(message.author)}: ${message.body}`
		if (lengthOf(line) + 1 <= left) {
			told.unshift(line)
			toldIds.push(message.id)
			left -= lengthOf(line) + 1
			continue
		}
		if (told.length === 0 && left > 200) {
			told.unshift(lastOf(line, left - 1))
			toldIds.push(message.id)
		}
		break
	}
	const leftOut = from.thread.length - toldIds.length
	const messageCut = toldIds.length > 0 && told[0]?.startsWith("…") === true
	const missing = [
		descriptionCut ? "its description is cut short" : "",
		leftOut === 0
			? ""
			: `${leftOut === 1 ? "an earlier message is" : `${leftOut} earlier messages are`} left out`,
		messageCut ? "its latest message is cut short" : "",
	].filter((part) => part !== "")
	const cut = missing.length > 0
	const outside =
		from.outsideFields.some(
			(field) => field === "title" || field === "description" || field === "created",
		) || from.outsideAmong(toldIds).size > 0
	const text = [
		`This session works on the issue ${key}, "${issue.title}", in Kira, the team's tracker. ${from.startedBy} started it from the issue.`,
		`If you open a pull request for this work, put "Fixes ${key}" in its body.`,
		description === "" ? "" : `The issue's description:\n${description}`,
		told.length === 0 ? "" : `Its thread, latest last:\n${told.join("\n")}`,
		missing.length === 0
			? ""
			: `Not all of the issue fit here: ${missing.join("; ")}. Read ${key} in Kira for the rest.`,
	]
		.filter((part) => part !== "")
		.join("\n\n")
	return { text, outside, cut }
}
