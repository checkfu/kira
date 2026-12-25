import { Schema } from "effect"
import { Id } from "./Values.ts"

// Who hears how an automation's runs end: the channel a definition names, or nobody. A run's end is
// no inbox news: a failing run shows on the automation, and one turned off for failing is told in
// the inbox (KIR-107, KIR-1045).

/** The ends of a run that can be told. A stop is a person's own doing: they know. */
export const ToldEnd = Schema.Literals(["failed", "over_budget", "done"])
export type ToldEnd = typeof ToldEnd.Type

/** Where they are told: a channel everyone reads. An older version's inbox tells nobody. */
export const ToldTo = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("inbox") }),
	Schema.Struct({ kind: Schema.Literal("channel"), channel: Id }),
])
export type ToldTo = typeof ToldTo.Type

export const Notify = Schema.Struct({
	on: Schema.Array(ToldEnd).check(Schema.isMaxLength(3)),
	to: ToldTo,
}).annotate({
	description:
		'Which ends of a run are told in a channel: on is any of "failed", "over_budget" and "done" (none tells nobody); to is {kind:"channel", channel:"<a channel\'s id>"}, never a direct conversation ({kind:"inbox"} tells nobody). Left out, nothing is told: a failing run shows on the automation, and one turned off for failing is told in the inbox.',
})
export type Notify = typeof Notify.Type

/** What a definition that says nothing means: nothing is told. */
export const NOTIFY_USUAL: Notify = { on: [], to: { kind: "inbox" } }

/** How long a step waits for a person's yes before they are reminded: four hours of the day it has. */
export const WAITING_LONG = 4 * 60 * 60 * 1000

/** A reason as the end of a sentence: without the full stop it may come with. */
const asEnd = (why: string): string => why.trim().replace(/(?<![.\s])[.\s]+$/u, "")

/** The step a reason opens with, as the runners write it: "set_it: That isn't here." */
const STEP_OPENING = /^([a-z][a-z0-9_]*): (.+)$/su

/** Where and why a run failed, after "Run 1 failed": " at Set it: That isn't here.", never a step's id. */
const failedWords = (why: string): string => {
	const [, step, said] = STEP_OPENING.exec(why.trim()) ?? []
	if (step === undefined || said === undefined) {
		return `. ${asEnd(why)}.`
	}
	const words = step.replaceAll("_", " ")
	return ` at ${words.charAt(0).toUpperCase()}${words.slice(1)}: ${asEnd(said)}.`
}

/** How a run ended, in a sentence that stands after the automation's name. */
export const endWords = (run: {
	readonly number: number
	readonly how: ToldEnd
	/** the step that failed and what it said, when the host said */
	readonly why: string | null
	/** in cents */
	readonly budget: number
}): string => {
	switch (run.how) {
		case "failed":
			return run.why === null || run.why.trim() === ""
				? `Run ${run.number} failed.`
				: `Run ${run.number} failed${failedWords(run.why)}`
		case "over_budget":
			return `Run ${run.number} was stopped: it went over its budget of $${(run.budget / 100).toFixed(2)}, which counts what its bot steps spend too.`
		case "done":
			return `Run ${run.number} is done.`
	}
}

/** A title as a link's words: what would end the link early is left out. */
const linkWords = (title: string): string => title.replaceAll(/[[\]\\]/gu, "")

/**
 * The same, as a message in a channel: the automation named, and its run linked. What a step said may hold
 * words from outside: they name nobody there, and draw no link, picture or code.
 */
export const endMessage = (
	automation: { readonly id: string; readonly title: string },
	run: number,
	words: string,
) =>
	`[${linkWords(automation.title)}](/automation/${automation.id}/run/${run}): ${words.replaceAll("@", "＠").replaceAll(/[[\]\\`]/gu, "")}`
