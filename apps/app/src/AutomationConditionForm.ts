import type { EventOn } from "@kira/board/AutomationEvents"
import { OPERATORS, takesValue } from "@kira/board/Conditions"
import type { ConditionValue, Operator } from "@kira/board/Conditions"
import { fieldAsked, FIELDS, operatorsFor } from "@kira/board/FieldWords"
import type { Holds } from "@kira/board/FieldWords"
import type { FormCondition } from "./AutomationForm.ts"
import { dayFromIso } from "./Project.ts"
import { isIsoDate } from "./ui/uicontext/components/dates/DateMath.ts"

// One condition in the builder, as its field has it: a field picked brings an operator and a value
// that fit what it holds, and a value picked or typed is kept as the kind of value the board keeps.

/** The values of an "is one of" picked by name: no id and no status has a comma in it. */
export const pickedIn = (value: ConditionValue): ReadonlyArray<string> =>
	String(value ?? "")
		.split(",")
		.flatMap((part) => (part.trim() === "" ? [] : [part.trim()]))

/** What a control gives back for a field, as the board keeps it. */
const valueRead = (holds: Holds, text: string): ConditionValue => {
	switch (holds._tag) {
		case "Named":
			// nobody, where there may be nobody; else one still to pick
			return text === "" && holds.none !== null ? null : text
		case "Flag":
			return text === "yes"
		case "Number":
			return text.trim() !== "" && Number.isFinite(Number(text)) ? Number(text) : text
		case "Day":
			return isIsoDate(text) ? dayFromIso(text) : null
		case "Moment":
			return isIsoDate(text) ? Date.parse(text) : null
		case "Choice":
		case "Labels":
		case "Mentions":
		case "Text":
			return text
	}
}

/** A field's value before one is picked: yes for a yes or no. */
const unpicked = (holds: Holds): ConditionValue =>
	valueRead(holds, holds._tag === "Flag" ? "yes" : "")

/** A field asked about with nothing picked: compared as it was before, where that fits what it holds. */
const asking = (on: EventOn, field: string, as?: Operator): FormCondition => {
	const { holds } = fieldAsked(on, field).words
	const operators = operatorsFor(holds)
	const op = operators.find((each) => each === as) ?? operators[0] ?? "is"
	return { field, op, value: op === "in" ? "" : unpicked(holds) }
}

/** A condition just added: the first field its record is asked about. */
export const newCondition = (on: EventOn): FormCondition =>
	asking(on, FIELDS[on].find((each) => each.offered)?.field ?? "")

/** A condition after one of its parts is changed. */
export const conditionWith = (
	on: EventOn,
	condition: FormCondition,
	part: "field" | "op" | "value",
	text: string,
): FormCondition => {
	const { holds } = fieldAsked(on, condition.field).words
	switch (part) {
		case "field":
			return text === condition.field ? condition : asking(on, text, condition.op)
		case "op": {
			const op = OPERATORS.find((each) => each === text)
			if (op === undefined) {
				return condition
			}
			// one value and a list of them are kept apart, and "is empty" keeps none: each starts from
			// what was picked, where there is one
			const [first] = condition.op === "in" ? pickedIn(condition.value) : []
			const value =
				op === "in" || (condition.op !== "in" && takesValue(condition.op))
					? condition.value
					: first === undefined
						? unpicked(holds)
						: valueRead(holds, first)
			return { ...condition, op, value }
		}
		case "value":
			return { ...condition, value: condition.op === "in" ? text : valueRead(holds, text) }
	}
}
