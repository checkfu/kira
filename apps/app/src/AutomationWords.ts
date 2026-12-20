import { runLifeOf, standingOf, versionOn } from "@kira/board/Automations"
import type {
	Automation,
	AutomationRun,
	Pause,
	Definition,
	EndedHow,
	RunFrom,
	RunLife,
	Standing,
} from "@kira/board/Automations"
import type { Actor } from "./Issue.ts"
import { actorName } from "./kira/Selectors.ts"
import type { Glyph } from "./ui/uicontext/components/domain/Glyph.ts"
import { signal, status as statusColor } from "./ui/uicontext/components/tokens.stylex.ts"

// An automation's standing and a run's ending, in words: said the same on every screen.

/** Where an automation stands: the board's answer, or worked out the same way from one before it. */
export const standing = (automation: Automation): Standing =>
	automation.standing ?? standingOf(automation)

/** The version that is on, as its standing says; null while it is off or archived. */
export const onVersion = (automation: Automation): number | null =>
	versionOn(standing(automation), automation.live)

/** Whether it is put away, as its standing says. */
export const archivedNow = (automation: Automation): boolean =>
	standing(automation)._tag === "Archived"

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
		case "TriggerRemoved":
			return "Off · this trigger was removed"
	}
}

/** Its standing in words while the workspace's automations may be paused: one on is said to wait. */
export const standingIn = (automation: Automation, pause: Pause | undefined): string => {
	const words = standingWords(automation)
	const now = standing(automation)._tag
	return pause?._tag === "Paused" && (now === "On" || now === "Failing")
		? `${words} · paused for the workspace`
		: words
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

/** Where a run is: the board's answer, or worked out the same way from one before it. */
export const lifeOf = (run: Pick<AutomationRun, "state" | "endedHow" | "life">): RunLife =>
	run.life ??
	runLifeOf({
		state: run.state,
		endedHow: run.endedHow,
		waitingOn: null,
		stopBy: null,
		filteredAt: null,
	})

/** How a run ended, in a word: a filter's end is done, filtered out. */
export const endedWords = (life: Extract<RunLife, { readonly _tag: "Ended" }>): string =>
	life.how === "filtered" ? "Filtered out" : ENDED[life.how]

/** Where a run is, in a word or two. */
export const lifeWords = (life: RunLife): string => {
	switch (life._tag) {
		case "Queued":
			return "Queued"
		case "Running":
			return "Running"
		case "Waiting":
			return "Waiting"
		case "Stopping":
			return "Stopping"
		case "Ended":
			return endedWords(life)
	}
}

/** The bot an automation runs as, and for whom: "Ben via Rex", the same on its row and its page. */
export const runsAsWords = (actors: ReadonlyArray<Actor>, bot: string): string =>
	// a draft is kept before one is picked. SEEN: "Runs as via a bot"
	bot === "" ? "nobody yet" : actorName(actors, { by: bot, kind: "agent" })

/** A state's mark, as an issue's status ring reads: on its page and in the list. */
export const ringOf = (tag: Standing["_tag"], label: string): Glyph => {
	switch (tag) {
		case "On":
			return { _tag: "Ring", color: signal.success, progress: 1, mark: "check", label }
		case "Failing":
			return { _tag: "Ring", color: signal.danger, progress: 1, mark: "cross", label }
		case "Off":
			return { _tag: "Ring", color: statusColor.backlog, progress: 0, dashed: true, label }
		case "TriggerRemoved":
			return { _tag: "Ring", color: statusColor.backlog, progress: 0, dashed: true, label }
		case "Archived":
			return { _tag: "Ring", color: statusColor.canceled, progress: 1, mark: "slash", label }
	}
}

/** A run's number, from its id: "a1.3" is 3. */
export const numberOf = (run: string): string => run.slice(run.lastIndexOf(".") + 1)

/** The run one was made from, when it is a retry or a run again, in words; else null. */
export const madeFrom = (
	from: RunFrom | null,
): { readonly words: string; readonly number: string } | null => {
	if (from === null) {
		return null
	}
	const number = numberOf(from.of)
	switch (from._tag) {
		case "Retry":
			return { words: `Retry of #${number}`, number }
		case "Again":
			return { words: `#${number} again`, number }
	}
}

/**
 * What a retry of this workflow does twice, in words, or null when nothing. kira does nothing of its
 * own twice, but a web request in a loop carries nothing to tell its receiver that it came before.
 */
export const retrySendsAgain = (steps: Definition["steps"] | undefined): string | null =>
	Object.values(steps ?? {}).some((step) => {
		const each = step.kind === "loop" ? steps?.[step.each] : undefined
		return each?.kind === "web" && each.method !== "GET"
	})
		? "If it failed in a loop of web requests, Retry sends all of that loop's requests again."
		: null

/**
 * What may be done with a run that is over, as the board has it: gone on with ("retry"), while the
 * automation runs as the person it was for, or only had again from the start. A try of a version
 * that is not on is for that version's person alone.
 */
export const goesOn = (
	run: { readonly dry: boolean; readonly forPerson: string; readonly version: number },
	me: string | undefined,
	detail: {
		readonly automation: { readonly live: number | null }
		readonly runsAs: string | null
	},
): "retry" | "again" | "none" => {
	const ranFor = run.forPerson.toLowerCase()
	return run.dry && run.version !== detail.automation.live
		? ranFor === me
			? "retry"
			: "none"
		: ranFor === detail.runsAs?.toLowerCase()
			? "retry"
			: "again"
}
