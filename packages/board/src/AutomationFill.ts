import { hiddenOutput, hidesUnder, SECRET_SHOWN } from "./AutomationGraph.ts"
import type { Definition, Step, TraceStep } from "./Automations.ts"
import { refusal } from "./Refused.ts"
import { SECRET_PATH } from "./WebHeaders.ts"
import { Option, Schema } from "effect"
import { isList, isRecord } from "./JsonValues.ts"

type Json = Schema.Json

// What a run was given, read again: the body its trigger brought, each step's text with that body
// and the steps before it filled in, and the same body handed to a new run. Checkfu keeps no
// step's filled-in input, so kira fills the text the same way, from what it holds, and leaves
// written as it is anything it can't know. Credentials are hidden by name before anything is filled.

const readJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Json))
/** What was delivered: its JSON as a value, or text that is not JSON as it came. */
export const bodyOf = (delivered: string): Json =>
	Option.getOrElse(readJson(delivered), () => delivered)

/**
 * What a run is started with, its trigger's body on the host: what was delivered, field by field,
 * so `{{trigger.body.title}}` reads as a person writes it, and whole as `body`; then kira's own
 * fields, last, so nothing delivered can say it is a different run or came from inside.
 */
export const runInput = (
	run: {
		readonly id: string
		readonly automation: string
		readonly cause: Json
		readonly forPerson: string
		readonly outside: boolean
	},
	delivered: string | null,
) => {
	const body = delivered === null ? null : bodyOf(delivered)
	const fields: Readonly<Record<string, Json>> = isRecord(body) ? body : {}
	return {
		...fields,
		run: run.id,
		automation: run.automation,
		cause: run.cause,
		for: run.forPerson,
		outside: run.outside,
		...(body === null ? {} : { body }),
	}
}

/** A place in a value by its keys, as Checkfu reads a path: nothing where a key is missing. */
export const at = (value: Json | undefined, keys: ReadonlyArray<string>): Json | undefined =>
	keys.reduce<Json | undefined>(
		(here, key) => (isList(here) ? here[Number(key)] : isRecord(here) ? here[key] : undefined),
		value,
	)

/**
 * A step's text filled in from the trigger's body and what the steps before it gave back, as the
 * host fills it: text as it is, any other value as JSON, a missing one as nothing. A path into
 * what kira does not hold (a loop's item, a step this run has no output of) stays as written.
 */
export const fillText = (
	text: string,
	from: {
		readonly trigger: Json | null
		readonly outputs: ReadonlyMap<string, Json>
		/** in a loop: the item it is at, and its place, from 0 */
		readonly item?: { readonly value: Json; readonly index: number } | undefined
	},
	/** what a path that is not held becomes; left out, it stays as it was written */
	missing?: string,
): string =>
	// one never closed is matched too, and left as it is: the words after it are read once
	text.replaceAll(/\{\{([^}]+)(\}\})?/gu, (whole, path: string, closed?: string) => {
		if (closed === undefined) {
			return whole
		}
		if (SECRET_PATH.test(path)) {
			return SECRET_SHOWN
		}
		const [root, ...keys] = path.trim().split(".")
		const [step = "", field, ...rest] = keys
		// a loop's item and its place stand beside the trigger's body, and only inside the loop
		const ofItem = root === "trigger" && (step === "item" || step === "index")
		const known = ofItem
			? from.item !== undefined
			: root === "trigger"
				? from.trigger !== null
				: root === "nodes" && field === "output" && from.outputs.has(step)
		if (!known) {
			return missing ?? whole
		}
		const value =
			root === "trigger"
				? at(
						ofItem
							? { item: from.item?.value ?? null, index: from.item?.index ?? null }
							: { body: from.trigger },
						keys,
					)
				: at(from.outputs.get(step), rest)
		return value === undefined || value === null
			? ""
			: typeof value === "string"
				? value
				: JSON.stringify(value)
	})

/** The kinds whose words the host does not fill: a script is handed the values, not filled. */
const UNFILLED: ReadonlySet<Step["kind"]> = new Set([
	"code",
	"wait",
	"sub",
	"parallel",
	"transform",
])

/**
 * Each step run, with its words filled in from what came before it. `null` where there is nothing
 * to fill, or the step is none of the version's.
 */
export const filledIn = (
	definition: Definition,
	ran: ReadonlyArray<TraceStep>,
	trigger: Json | null,
	wordsOf: (step: Step) => string | null,
): ReadonlyArray<string | null> => {
	const outputs = new Map<string, Json>()
	const body = trigger === null ? null : hiddenOutput(trigger)
	/** The item one time of a loop was for, where the loop's list can be read again. */
	const itemOf = (step: TraceStep) => {
		const loop = step.within === null ? undefined : definition.steps[step.within]
		if (step.item === null || loop?.kind !== "loop") {
			return undefined
		}
		const items = Option.getOrUndefined(readJson(fillText(loop.items, { trigger: body, outputs })))
		const index = step.item.at - 1
		const value = isList(items) ? items[index] : undefined
		return value === undefined ? undefined : { value, index }
	}
	return ran.map((step) => {
		const wrote = definition.steps[step.step]
		const words = wrote === undefined || UNFILLED.has(wrote.kind) ? null : wordsOf(wrote)
		const filled =
			words === null ? null : fillText(words, { trigger: body, outputs, item: itemOf(step) })
		// one time of a loop is no step to read from later: the loop itself is
		if (step.output !== null && step.item === null) {
			outputs.set(step.step, hiddenOutput(step.output))
		}
		return filled === words ? null : filled
	})
}

/** What a run started with, for its person to read and change: all of it, credentials hidden. */
export const inputWords = (input: string | null): string | null => {
	if (input === null || input.trim() === "") {
		return null
	}
	return Option.match(readJson(input), {
		onNone: () => input,
		onSome: (value) => JSON.stringify(hiddenOutput(value), null, 2),
	})
}

/** A changed body with each ‹secret› that still stands where one was hidden put back. */
const withSecrets = (changed: Json, was: Json | undefined): Json =>
	isList(changed)
		? changed.map((each, index) =>
				// a list that grew or shrank no longer says which was which
				withSecrets(each, isList(was) && was.length === changed.length ? was[index] : undefined),
			)
		: isRecord(changed)
			? Object.fromEntries(
					Object.entries(changed).map(([key, each]) => {
						const before = isRecord(was) ? was[key] : undefined
						return [
							key,
							each === SECRET_SHOWN && before !== undefined && hidesUnder(key)
								? before
								: withSecrets(each, before),
						]
					}),
				)
			: changed

/**
 * The body for a run again with changes: the words a person left, as JSON, with what was hidden
 * from them put back. Refused when it is no JSON (unless what started the run was none either), or
 * when a ‹secret› stands where none was hidden, which would be sent as that word.
 */
export const changedInput = (words: string, was: string | null): string | null => {
	if (words.trim() === "") {
		return null
	}
	const before = was === null ? undefined : bodyOf(was)
	const read = readJson(words)
	if (Option.isNone(read)) {
		if (was !== null && Option.isNone(readJson(was))) {
			return words
		}
		throw refusal("BadInput", "That isn't JSON. Check its quotes, commas and brackets.")
	}
	const changed = withSecrets(read.value, before)
	const text = JSON.stringify(changed)
	if (text.includes(SECRET_SHOWN)) {
		throw refusal(
			"BadInput",
			`${SECRET_SHOWN} stands where nothing was hidden. Write its value, or take it out.`,
		)
	}
	return text
}
