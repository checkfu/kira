import { standingOf } from "@kira/board/Automations"
import type { Automation, EndedHow, Standing } from "@kira/board/Automations"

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
