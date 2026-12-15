import type { EventOn } from "@kira/board/AutomationEvents"
import { startedWords } from "@kira/board/FieldWords"
import { cellPath } from "@kira/board/RowEvents"
// The {{…}} in a step's text, drawn as chips while it is edited. The text a step keeps is the same
// {{…}} as ever; a chip is one stop for the arrow keys and Backspace, and copy and paste give the raw
// text. Only a token Kira knows is a chip: any other stays text. This is the pure part: where the text
// splits, where a caret is, and what a key does at a chip.

/** A token as it is written. */
const TOKEN = /\{\{([^{}]+)\}\}/gu

/** The text runs of a value and the chips between them: always one more run than chips. */
export interface Runs {
	readonly texts: ReadonlyArray<string>
	readonly pills: ReadonlyArray<string>
}

/** A token Kira knows, said in words; nothing for one it does not know. */
export type Said = (token: string) => string | undefined

/** The value split at each token that `said` knows; any other token stays in its run. */
export const runsOf = (value: string, said: Said): Runs => {
	const texts: Array<string> = []
	const pills: Array<string> = []
	let run = ""
	let at = 0
	for (const match of value.matchAll(TOKEN)) {
		const [token] = match
		if (said(token) === undefined) {
			continue
		}
		texts.push(run + value.slice(at, match.index))
		pills.push(token)
		run = ""
		at = match.index + token.length
	}
	texts.push(run + value.slice(at))
	return { texts, pills }
}

/** The runs and chips as the value they came from. */
export const valueOf = ({ texts, pills }: Runs): string =>
	texts.map((text, at) => text + (pills.at(at) ?? "")).join("")

/** Where run `at` starts in the whole value. */
export const offsetOf = ({ texts, pills }: Runs, at: number): number =>
	texts
		.slice(0, at)
		.reduce((sum, text, each) => sum + text.length + (pills.at(each)?.length ?? 0), 0)

/** A caret in a value's runs: the run it is in, and how far into it. */
export interface RunCaret {
	readonly run: number
	readonly at: number
}

/** The run and the place in it for a caret in the whole value: a caret inside a chip goes after it. */
export const locate = (runs: Runs, caret: number): RunCaret => {
	let start = 0
	for (const [each, text] of runs.texts.entries()) {
		const end = start + text.length
		if (caret <= end) {
			return { run: each, at: Math.max(0, caret - start) }
		}
		const after = end + (runs.pills.at(each)?.length ?? 0)
		if (caret < after) {
			return { run: each + 1, at: 0 }
		}
		start = after
	}
	return { run: runs.texts.length - 1, at: runs.texts.at(-1)?.length ?? 0 }
}

/** What a key does at the edge of a run beside a chip. */
export type Pressed =
	| { readonly _tag: "Edited"; readonly value: string; readonly caret: number }
	| { readonly _tag: "Stepped"; readonly run: number; readonly at: number }

/** A chip taken out: the runs on either side join, and the caret is where they met. */
export const without = (runs: Runs, pill: number): Pressed | undefined => {
	const { texts, pills } = runs
	const before = texts.at(pill)
	const after = texts.at(pill + 1)
	if (before === undefined || after === undefined || pills.at(pill) === undefined) {
		return undefined
	}
	return {
		_tag: "Edited",
		value: valueOf({
			texts: [...texts.slice(0, pill), before + after, ...texts.slice(pill + 2)],
			pills: pills.filter((_, each) => each !== pill),
		}),
		caret: offsetOf(runs, pill) + before.length,
	}
}

/**
 * A key at the caret `at` of run `run`: Backspace at a run's start and Delete at its end take the chip
 * beside it, and the arrows step over it into the next run. Nothing for any other press, which the
 * field takes as it is.
 */
export const pressed = (runs: Runs, run: number, key: string, at: number): Pressed | undefined => {
	const text = runs.texts.at(run) ?? ""
	if (key === "Backspace" && at === 0 && run > 0) {
		return without(runs, run - 1)
	}
	if (key === "Delete" && at === text.length && run < runs.pills.length) {
		return without(runs, run)
	}
	if (key === "ArrowLeft" && at === 0 && run > 0) {
		return { _tag: "Stepped", run: run - 1, at: runs.texts.at(run - 1)?.length ?? 0 }
	}
	if (key === "ArrowRight" && at === text.length && run < runs.pills.length) {
		return { _tag: "Stepped", run: run + 1, at: 0 }
	}
	return undefined
}

const BODY = /^\{\{trigger\.body((?:\.[^.{}\s]+)*)\}\}$/u
/** A loop's item, whole or a field of it, and its place in the loop's list. */
const ITEM = /^\{\{trigger\.item((?:\.[^.{}\s]+)*)\}\}$/u
const PLACE = "{{trigger.index}}"
const OUTPUT = /^\{\{nodes\.([^.{}\s]+)\.output((?:\.[^.{}\s]+)*)\}\}$/u

/**
 * A token said in words: what started the run or a field of it, what a step gave back or a field
 * of it, or a loop's item or its place; nothing for any other, and for a step the draft does not have. `named` says a step's id in
 * words, nothing for a step that is not there.
 */
export const tokenWords = (
	token: string,
	named: (step: string) => string | undefined,
	/** the type of record that starts the run, whose fields are said by name */
	on?: EventOn,
): string | undefined => {
	const body = BODY.exec(token)
	if (body !== null) {
		const path = (body.at(1) ?? "").split(".").slice(1)
		const [field] = path
		return field === undefined
			? "What started it"
			: path.length === 1
				? startedWords(on, field)
				: cellPath(on, path).join(" › ")
	}
	const item = ITEM.exec(token)
	if (item !== null) {
		return ["The item", ...(item.at(1) ?? "").split(".").slice(1)].join(" › ")
	}
	if (token === PLACE) {
		return "Its place in the list"
	}
	const output = OUTPUT.exec(token)
	if (output !== null) {
		const step = named(output.at(1) ?? "")
		if (step === undefined) {
			return undefined
		}
		const path = (output.at(2) ?? "").split(".").slice(1)
		return [step, ...path].join(" › ")
	}
	return undefined
}

/** The value as a line of words: each token Kira knows is said as its chip says it. */
export const spokenOf = (value: string, said: Said): string =>
	value.replaceAll(TOKEN, (token) => said(token) ?? token)
