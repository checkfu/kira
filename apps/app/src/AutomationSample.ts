import { Option, Schema } from "effect"
import { isList } from "@kira/board/JsonValues"

// A sample of what a webhook or an email delivers: a person's own words for it, read for the fields
// a step can take, each as the path it is filled in from when a run starts.

/** Most fields a sample offers: a sample is for picking, not for reading in full. */
const FIELDS_MOST = 40

/** How deep into a sample its fields are offered. */
const DEPTH_MOST = 4

const read = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Json))

/** One field of a sample: what is put in a step to take it, and its name in words. */
interface SampleField {
	readonly text: string
	readonly words: string
}

const walk = (
	value: Schema.Json,
	path: ReadonlyArray<string>,
	at_: (path: ReadonlyArray<string>) => SampleField,
): ReadonlyArray<SampleField> => {
	if (path.length > DEPTH_MOST) {
		return []
	}
	if (isList(value)) {
		return value.slice(0, 3).flatMap((each, at) => walk(each, [...path, String(at)], at_))
	}
	if (typeof value === "object" && value !== null) {
		return Object.entries(value).flatMap(([key, each]) => walk(each, [...path, key], at_))
	}
	return path.length === 0 ? [] : [at_(path)]
}

const ofTrigger = (path: ReadonlyArray<string>): SampleField => ({
	text: `{{trigger.body.${path.join(".")}}}`,
	words: `Its ${path.join(" › ")}`,
})

/** The fields of a sample as JSON text; none for text that is not JSON, or not an object. */
export const sampleFields = (sample: string | undefined): ReadonlyArray<SampleField> =>
	sample === undefined || sample.trim() === ""
		? []
		: Option.match(read(sample), {
				onNone: () => [],
				onSome: (value) =>
					typeof value === "object" && value !== null
						? walk(value, [], ofTrigger).slice(0, FIELDS_MOST)
						: [],
			})

/** A text, and where the caret is in it. */
interface TextCaret {
	readonly value: string
	readonly caret: number
}

/**
 * A text with another put in it at a place, as a caret says it, and the caret after it; at the text's
 * end, set off by a space, for a place it has not.
 */
export const inserted = (held: string, caret: number | null, text: string): TextCaret => {
	if (caret === null || caret < 0 || caret > held.length) {
		const value = `${held}${held === "" || held.endsWith(" ") ? "" : " "}${text}`
		return { value, caret: value.length }
	}
	return { value: `${held.slice(0, caret)}${text}${held.slice(caret)}`, caret: caret + text.length }
}

/** A text with another put in it at a place, as a caret says it; at its end for a place it has not. */
export const insertedAt = (held: string, caret: number | null, text: string): string =>
	inserted(held, caret, text).value

/**
 * The fields of what a step gave back, as JSON text, each as the path a later step fills it in from:
 * `{{nodes.<step>.output.<field>}}`, said by the step's number and name.
 */
export const outputFields = (
	step: string,
	said: string,
	output: string | undefined,
): ReadonlyArray<SampleField> =>
	output === undefined || output.trim() === ""
		? []
		: Option.match(read(output), {
				onNone: () => [],
				onSome: (value) =>
					typeof value === "object" && value !== null
						? walk(value, [], (path) => ({
								text: `{{nodes.${step}.output.${path.join(".")}}}`,
								words: `${said}, its ${path.join(" › ")}`,
							})).slice(0, FIELDS_MOST)
						: [],
			})

export const issueOutputs = new Map([
	["output.issue.key", "Issue key"],
	["output.issue.title", "Issue title"],
	["output.issue.url", "Issue link"],
	["output", "Whole result (JSON)"],
])
