import { hiddenOutput } from "@kira/board/AutomationGraph"
import { NOTIFY_USUAL } from "@kira/board/AutomationTells"
import { STEP_WORDS } from "@kira/board/AutomationOrder"
import type { Definition } from "@kira/board/Automations"
import { hiddenHeader, SECRET_SHOWN } from "@kira/board/WebHeaders"
import { Schema } from "effect"
import { atOnceWords, busyWords, waitingWords } from "./AutomationPaceFields.ts"
import { stepCalled } from "./AutomationSteps.ts"
import { capitalized } from "./ScheduleWords.ts"
import { isRecord } from "@kira/board/JsonValues"

// What one version of an automation has that another does not, step by step: which steps are only in
// one, and in a step both have, each thing it holds that differs, as it was and as it is. A step is
// the same one when it has the same id; its place in the flow is said by where the steps lead.

/** One thing that differs: as the other version has it, and as this one does; null where it has none. */
export interface Differs {
	readonly label: string
	readonly was: string | null
	readonly now: string | null
}

interface StepDiffers {
	readonly name: string
	/** what it is called, as the version that has it says */
	readonly called: string
	readonly how: "added" | "removed" | "changed"
	/** for one both have: what is different in it */
	readonly fields: ReadonlyArray<Differs>
}

export interface VersionDiffers {
	/** what is not a step: what starts it, who it runs as, what it may spend, who is told */
	readonly about: ReadonlyArray<Differs>
	readonly steps: ReadonlyArray<StepDiffers>
}

/** How the parts that are not a step are said, by the page that knows names. */
interface DefinitionWords {
	readonly trigger: (trigger: Definition["trigger"]) => string
	readonly bot: (bot: string) => string
	readonly money: (cents: number) => string
}

type Step = Definition["steps"][string]
const Fields = Schema.Record(Schema.String, Schema.Json)
type Fields = typeof Fields.Type

/** A step's fields as they are stored: one that is left out is not there. */
const fieldsOf = (step: Step): Fields =>
	Schema.decodeSync(Schema.fromJsonString(Fields))(JSON.stringify(step))

/** A step's fields as a person says them; one not here is said by its own name. */
const LABELS = new Map(
	Object.entries({
		kind: "Kind",
		prompt: "What it asks",
		bot: "Bot",
		connection: "App",
		tool: "Action",
		command: "Action",
		input: "Input",
		url: "Address",
		script: "Code",
		next: "Then",
		failed: "If it fails",
		yes: "On a yes",
		no: "On a no",
		each: "For each item",
		otherwise: "Otherwise",
		paths: "Answers",
		max: "At most",
	}),
)

/** The fields that hold the step a run goes to next. */
const LEADS: ReadonlySet<string> = new Set(["next", "failed", "yes", "no", "each", "otherwise"])

/** A value as text that is the same for the same value, whatever order its keys were written in. */
const canonical = (
	value: Schema.Json | Definition["trigger"] | undefined,
	space?: number,
): string =>
	JSON.stringify(
		value ?? null,
		(_key, each: Schema.Json) =>
			isRecord(each)
				? Object.fromEntries(Object.entries(each).toSorted(([a], [b]) => (a < b ? -1 : 1)))
				: each,
		space,
	)

/** A step's fields with anything named like a credential put out of sight, as its page has it. */
const shownOf = (fields: Fields): Fields =>
	Object.fromEntries(
		Object.entries(fields).map(([key, value]) => [
			key,
			key === "headers" && isRecord(value)
				? Object.fromEntries(
						Object.entries(value).map(([name, held]) => [
							name,
							typeof held === "string" && !hiddenHeader(name, held) ? held : SECRET_SHOWN,
						]),
					)
				: hiddenOutput(value),
		]),
	)

const labelOf = (key: string): string =>
	LABELS.get(key) ?? capitalized(key.replaceAll(/[A-Z]/gu, (letter) => ` ${letter.toLowerCase()}`))

/** A field's value as a person reads it: a step by what it is called, words as they are, the rest as JSON. */
const said = (
	definition: Definition,
	words: DefinitionWords,
	key: string,
	value: Schema.Json | undefined,
): string | null => {
	if (value === undefined) {
		return null
	}
	if (LEADS.has(key)) {
		return typeof value === "string" && definition.steps[value] !== undefined
			? capitalized(stepCalled(definition, value))
			: value === null
				? "The run ends"
				: String(value)
	}
	if (key === "bot" && typeof value === "string") {
		return words.bot(value)
	}
	return typeof value === "string" ? value : canonical(value, 2)
}

const stepDiffers = (
	was: Definition,
	now: Definition,
	before: Step,
	after: Step,
	words: DefinitionWords,
): ReadonlyArray<Differs> => {
	const [from, to] = [fieldsOf(before), fieldsOf(after)]
	const [fromShown, toShown] = [shownOf(from), shownOf(to)]
	return [...new Set([...Object.keys(from), ...Object.keys(to)])].flatMap((key) => {
		if (canonical(from[key]) === canonical(to[key])) {
			return []
		}
		return key === "kind"
			? [
					{
						label: labelOf(key),
						was: capitalized(STEP_WORDS[before.kind]),
						now: capitalized(STEP_WORDS[after.kind]),
					},
				]
			: [
					{
						label: labelOf(key),
						was: said(was, words, key, fromShown[key]),
						now: said(now, words, key, toShown[key]),
					},
				]
	})
}

/** Which ends are told and where, in words; a channel by its id, as the definition has it. */
const toldWords = (definition: Definition): string => {
	const { on, to } = definition.notify ?? NOTIFY_USUAL
	// an older version's inbox tells nobody: a run's end is no inbox news
	return on.length === 0 || to.kind !== "channel"
		? "Nobody"
		: `${on.map((end) => end.replace("_", " ")).join(", ")}, in channel ${to.channel}`
}

const differs = (label: string, before: string, after: string): ReadonlyArray<Differs> =>
	before === after ? [] : [{ label, was: before, now: after }]

const first = (definition: Definition) => capitalized(stepCalled(definition, definition.start))

const limit = (definition: Definition) =>
	definition.errorLimit === undefined
		? "The usual number of failed runs in a row"
		: `${definition.errorLimit} failed ${definition.errorLimit === 1 ? "run" : "runs"} in a row`

/** What is different in `now` from `was`. */
export const versionDiffers = (
	was: Definition,
	now: Definition,
	words: DefinitionWords,
): VersionDiffers => {
	const [startsWas, startsNow] = [words.trigger(was.trigger), words.trigger(now.trigger)]
	const [rawWas, rawNow] = [canonical(was.trigger, 2), canonical(now.trigger, 2)]
	const names = [...new Set([...Object.keys(now.steps), ...Object.keys(was.steps)])]
	return {
		about: [
			...(rawWas === rawNow
				? []
				: startsWas === startsNow
					? // the same in words, and not the same: shown as it is written
						differs("What starts it", rawWas, rawNow)
					: differs("What starts it", startsWas, startsNow)),
			...(was.start === now.start ? [] : differs("First step", first(was), first(now))),
			...differs("Asks", words.bot(was.bot), words.bot(now.bot)),
			...differs("Budget a run", words.money(was.budget), words.money(now.budget)),
			...differs("Turned off after", limit(was), limit(now)),
			...differs("Told", toldWords(was), toldWords(now)),
			...differs("Runs at once", atOnceWords(was), atOnceWords(now)),
			...differs("Waiting", waitingWords(was), waitingWords(now)),
			...differs("When one comes while it is busy", busyWords(was), busyWords(now)),
		],
		steps: names.flatMap((name): ReadonlyArray<StepDiffers> => {
			const [before, after] = [was.steps[name], now.steps[name]]
			if (after === undefined) {
				return before === undefined
					? []
					: [{ name, called: stepCalled(was, name), how: "removed", fields: [] }]
			}
			if (before === undefined) {
				return [{ name, called: stepCalled(now, name), how: "added", fields: [] }]
			}
			const fields = stepDiffers(was, now, before, after, words)
			return fields.length === 0
				? []
				: [{ name, called: stepCalled(now, name), how: "changed", fields }]
		}),
	}
}
