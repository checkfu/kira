import { Schema } from "effect"
import { AppCommand } from "../AppCommand.ts"
import type { Turn } from "../CodeRun.ts"
import { saveFile } from "../Download.ts"
import { openedBy } from "../KiraSaid.ts"
import { plural } from "../Plural.ts"

// A conversation with a bot as one markdown file: what its person said and what the bot said, in
// order. It is made from what the person's own page already shows, so it asks nothing of the
// server, and only who may open the page can have it. What the bot's steps ran and printed stays
// out, counted and not quoted: a file is passed on, and output can hold what was not meant to be.

/** The file's name: no separator in it, which a title may have. */
export const exportName = (title: string, ending = "md"): string =>
	`${title.replaceAll(/[/\\:]+/gu, "-").trim() || "Conversation"}.${ending}`

/** A time as the file says it: to the minute, the same for whoever reads it. */
const at = (iso: string): string => {
	const time = new Date(iso)
	return Number.isNaN(time.getTime())
		? ""
		: ` (${time.toISOString().slice(0, 16).replace("T", " ")} UTC)`
}

/** What a turn opens with, under who wrote it. */
const asked = (turn: Turn): ReadonlyArray<string> => {
	const opening = openedBy(turn)
	return opening._tag === "Person"
		? [`## You${at(turn.startedAt)}`, opening.words.trim()]
		: [`## kira${at(turn.startedAt)}`, opening.line, opening.words]
}

/** What is said of a turn that did not simply finish; nothing of one that did. */
const ENDED: Record<Turn["state"], string | null> = {
	done: null,
	running: "It was still at work when this file was made.",
	stopped: "It stopped before it finished.",
	failed: "It failed before it finished.",
	asked: "It was waiting for a yes when this file was made.",
	unanswered: "It asked for a yes, and none came.",
}

/** The conversation's words, as markdown. */
export const conversationText = (title: string, bot: string, turns: ReadonlyArray<Turn>): string =>
	[
		`# ${title}`,
		...turns.flatMap((turn) => {
			const steps = turn.items.reduce(
				(sum, item) => sum + (item._tag === "Tools" ? item.calls.length : 0),
				0,
			)
			const ended = ENDED[turn.state]
			return [
				...asked(turn),
				`## ${bot}`,
				...turn.items.flatMap((item) => (item._tag === "Text" ? [item.body.trim()] : [])),
				...(steps === 0 ? [] : [`_It took ${plural(steps, "step")}, not included here._`]),
				...(turn.capped === undefined ? [] : [`_${turn.capped}_`]),
				...(ended === null ? [] : [`_${ended}_`]),
			]
		}),
	]
		.filter((part) => part !== "")
		.join("\n\n") + "\n"

/** Hands the person the file. */
export const ExportConversation = AppCommand.make(
	"kira/ExportConversation",
	{ args: { name: Schema.String, text: Schema.String } },
	({ name, text }) => saveFile(name, "text/markdown", text),
)
