import { FORM_KINDS } from "./AutomationFormShape.ts"
import type { FormKind, FormStep } from "./AutomationFormShape.ts"

/** What a new step of each kind is named, by what it does: a bot step is "Ask a bot". */
const NAMED = {
	agent: "ask_a_bot",
	chat: "chat",
	tool: "app_action",
	web: "web",
	code: "code",
	wait: "wait",
	end: "end",
	act: "act",
	if: "if",
	decide: "decide",
	approve: "approve",
	loop: "loop",
	sub: "run_automation",
	transform: "format",
	filter: "filter",
	parallel: "at_once",
} as const satisfies Record<FormKind, string>

/** What a new bot step was named before it was named for what it does; drafts saved then keep it. */
const BOT_NAMED_BEFORE = "bot"

/**
 * Whether a step's id is only what its kind names a new step, "ask_a_bot" or "web_2": it was never
 * given a name of its own.
 */
export const unnamed = (id: string, kind: string): boolean => {
	const form = FORM_KINDS.find((each) => each === kind)
	const named =
		form === undefined
			? null
			: form === "agent"
				? `(${NAMED[form]}|${BOT_NAMED_BEFORE})`
				: NAMED[form]
	return named !== null && new RegExp(`^${named}(_\\d+)?$`, "u").test(id)
}

/** A name for a new step of a kind that no step has yet: "web", then "web_2". */
export const freshId = (steps: ReadonlyArray<FormStep>, kind: FormKind): string => {
	const named = NAMED[kind]
	const taken = new Set(steps.map((step) => step.id))
	if (!taken.has(named)) {
		return named
	}
	let n = 2
	while (taken.has(`${named}_${n}`)) {
		n += 1
	}
	return `${named}_${n}`
}

export const WHAT_STARTED_IT = "{{trigger.body}}"

/** A step's name as a person reads it: "draft_reply" is "Draft reply". */
export const nameWords = (id: string): string => {
	const words = id.replaceAll("_", " ")
	return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * A step's id from the name a person writes, kept to what a definition takes, and not another
 * step's: "Draft reply" is draft_reply. A space typed at the end stays, so the next word can follow.
 */
export const idFrom = (name: string, others: ReadonlyArray<FormStep>, kind: FormKind): string => {
	const written = name
		.toLowerCase()
		.replaceAll(/[^a-z0-9]+/gu, "_")
		.replace(/^[^a-z]+/u, "")
		.slice(0, 36)
	const id = written === "" ? NAMED[kind] : written
	const taken = new Set(others.map((each) => each.id))
	if (!taken.has(id)) {
		return id
	}
	let n = 2
	while (taken.has(`${id}_${n}`)) {
		n += 1
	}
	return `${id}_${n}`
}

export const TEXT_FIELDS = ["prompt", "url", "body", "script", "input", "result"] as const

export const refTo = (id: string) => new RegExp(`(\\{\\{\\s*nodes\\.)${id}(\\.|\\s*\\}\\})`, "gu")

/** A step with what it takes from one step taken from that step under its new id. */
export const withRefsTo = (step: FormStep, from: string, to: string): FormStep => ({
	...step,
	...Object.fromEntries(
		TEXT_FIELDS.map((field) => [field, step[field].replaceAll(refTo(from), `$1${to}$2`)]),
	),
	headers: step.headers.map((row) => ({
		...row,
		value: row.value.replaceAll(refTo(from), `$1${to}$2`),
	})),
})
