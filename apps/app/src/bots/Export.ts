import { CARRIED_ON_WORDS, isCarryOn } from "@kira/board/CarryOn"
import { runCardOf } from "@kira/board/ConversationRuns"
import { Schema } from "effect"
import { AppCommand } from "../AppCommand.ts"
import type { Turn } from "../CodeRun.ts"
import { saveFile } from "../Download.ts"

// A conversation with a bot as one markdown file: what its person said and what the bot said, in
// order. It is made from what the person's own page already shows, so it asks nothing of the
// server, and only who may open the page can have it. What the bot's steps ran and printed stays
// out, counted and not quoted: a file is passed on, and output can hold what was not meant to be.

/** The file's name: no separator in it, which a title may have. */
export const exportName = (title: string): string =>
	`${title.replaceAll(/[/\\:]+/gu, "-").trim() || "Conversation"}.md`

/** A time as the file says it: to the minute, the same for whoever reads it. */
const at = (iso: string): string => {
	const time = new Date(iso)
	return Number.isNaN(time.getTime())
		? ""
		: ` (${time.toISOString().slice(0, 16).replace("T", " ")} UTC)`
}

const asked = (prompt: string): string => {
	if (isCarryOn(prompt)) {
		return CARRIED_ON_WORDS
	}
	const run = runCardOf(prompt)
	return run === undefined
		? prompt.trim()
		: [`${run.what}: ${run.title}, ${run.at}`, run.rest.trim()].filter(Boolean).join("\n\n")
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
				`## You${at(turn.startedAt)}`,
				asked(turn.prompt),
				`## ${bot}`,
				...turn.items.flatMap((item) => (item._tag === "Text" ? [item.body.trim()] : [])),
				...(steps === 0
					? []
					: [`_It took ${steps} ${steps === 1 ? "step" : "steps"}, not included here._`]),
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
