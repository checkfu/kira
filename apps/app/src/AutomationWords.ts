import { AGAIN, RETRY, standingOf } from "@kira/board/Automations"
import type { Automation, EndedHow, Standing } from "@kira/board/Automations"
import type { Actor } from "./Issue.ts"
import { actorName } from "./kira/Selectors.ts"
import type { Glyph } from "./ui/uicontext/components/domain/Glyph.ts"
import { signal, status as statusColor } from "./ui/uicontext/components/tokens.stylex.ts"

// An automation's standing and a run's ending, in words: said the same on every screen.

/** Where an automation stands: the board's answer, or worked out the same way from one before it. */
export const standing = (automation: Automation): Standing =>
	automation.standing ?? standingOf(automation)

/** Its standing in words: which version runs, that it is failing, or that none does. */
export const standingWords = (automation: Automation): string => {
	const now = standing(automation)
	switch (now._tag) {
		case "Archived":
			return "Archived"
		case "Off":
			return "Off"
		case "On":
			return `On · version ${now.version}`
		case "Failing":
			return `Failing · ${now.inRow} in a row`
	}
}

/** Its standing as the dot before its name says it. */
export const standingDot = (automation: Automation): "on" | "off" | "failing" => {
	const now = standing(automation)
	return now._tag === "On" ? "on" : now._tag === "Failing" ? "failing" : "off"
}

/** How a run ended, in a word. */
export const ENDED: Readonly<Record<EndedHow, string>> = {
	done: "Done",
	failed: "Failed",
	stopped: "Stopped",
	over_budget: "Over budget",
}

/**
 * The bot an automation runs as, and for whom: "Ben via Rex", the same on its row and its page. One
 * with no bot is whoever turns it on, or the person who did.
 */
export const runsAsWords = (actors: ReadonlyArray<Actor>, bot: string): string =>
	bot === ""
		? "whoever turns it on"
		: actorName(actors, { by: bot, kind: bot.includes("@") ? "person" : "agent" })

/** A state's mark, as an issue's status ring reads: on its page and in the list. */
export const ringOf = (tag: Standing["_tag"], label: string): Glyph => {
	switch (tag) {
		case "On":
			return { _tag: "Ring", color: signal.success, progress: 1, mark: "check", label }
		case "Failing":
			return { _tag: "Ring", color: signal.danger, progress: 1, mark: "cross", label }
		case "Off":
			return { _tag: "Ring", color: statusColor.backlog, progress: 0, dashed: true, label }
		case "Archived":
			return { _tag: "Ring", color: statusColor.canceled, progress: 1, mark: "slash", label }
	}
}

/** A run's number, from its id: "a1.3" is 3. */
export const numberOf = (run: string): string => run.slice(run.lastIndexOf(".") + 1)

/** The run one was made from, when it is a retry or a run again, in words; else null. */
export const madeFrom = (
	triggerKey: string,
): { readonly words: string; readonly number: string } | null => {
	if (triggerKey.startsWith(RETRY)) {
		const number = numberOf(triggerKey)
		return { words: `Retry of #${number}`, number }
	}
	if (triggerKey.startsWith(AGAIN)) {
		// "again:<run>:<the asker's key>"
		const number = numberOf(triggerKey.slice(AGAIN.length).split(":")[0] ?? "")
		return { words: `#${number} again`, number }
	}
	return null
}

/**
 * What its reader may do with a run that is over, as the board has it: go on with it ("retry"),
 * which is for the person it was for, or only have it again from the start. A try is its tester's,
 * and any other run is had again by the person the automation runs as now.
 */
export const goesOn = (
	run: { readonly dry: boolean; readonly forPerson: string },
	me: string | undefined,
	runsAsReader: boolean,
): "retry" | "again" | "none" => {
	const theirs = run.forPerson.toLowerCase() === me
	return run.dry ? (theirs ? "retry" : "none") : !runsAsReader ? "none" : theirs ? "retry" : "again"
}
