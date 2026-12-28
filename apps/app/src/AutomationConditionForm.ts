import type { EventOn } from "@kira/board/AutomationEvents"
import { OPERATORS, takesValue } from "@kira/board/Conditions"
import type { ConditionValue, Operator } from "@kira/board/Conditions"
import { fieldAsked, FIELDS, operatorsFor } from "@kira/board/FieldWords"
import type { FieldWords, Holds } from "@kira/board/FieldWords"
import { stillToGive } from "@kira/board/UnpickedConditions"
import type { FieldKind } from "@kira/board/DataTables"
import { cellHolds } from "@kira/board/RowEvents"
import type { FormCondition } from "./AutomationForm.ts"
import { dayFromIso } from "./Dates.ts"
import { isIsoDate } from "./ui/uicontext/components/dates/DateMath.ts"

// One condition in the builder, as its field has it: a field picked brings an operator and a value
// that fit what it holds, and a value picked or typed is kept as the kind of value the board keeps.

/** The values of an "is one of" picked by name: no id and no status has a comma in it. */
export const pickedIn = (value: ConditionValue): ReadonlyArray<string> =>
	String(value ?? "")
		.split(",")
		.flatMap((part) => (part.trim() === "" ? [] : [part.trim()]))

/** What a condition still waits for ("pick a person"), as the board asks it; undefined once given. */
export const waitsFor = (
	on: EventOn,
	{ field, op, value, incompleteDate }: FormCondition,
	/** a table's columns, where the page knows them */
	columns: ReadonlyArray<FieldWords> = [],
): string | undefined =>
	incompleteDate === true
		? "pick a day"
		: stillToGive(
				fieldAsked(on, field, columns).words.holds,
				op,
				op === "in" ? pickedIn(value) : value,
			)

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

/** What a field holds: a row's column by its kind, which only the page that read its table knows. */
const holdsOf = (on: EventOn, field: string, column: FieldKind | undefined): Holds =>
	column === undefined ? fieldAsked(on, field).words.holds : cellHolds(column)

/** A field asked about with nothing picked: compared as it was before, where that fits what it holds. */
const asking = (on: EventOn, field: string, as?: Operator, column?: FieldKind): FormCondition => {
	const holds = holdsOf(on, field, column)
	const operators = operatorsFor(holds)
	const op = operators.find((each) => each === as) ?? operators[0] ?? "is"
	return { field, op, value: op === "in" ? "" : unpicked(holds) }
}

/** A condition just added: the first field its record is asked about. */
export const newCondition = (on: EventOn): FormCondition =>
	// a row's table has its own picker
	asking(on, FIELDS[on].find((each) => each.offered && each.field !== "table_id")?.field ?? "")

/** A condition after one of its parts is changed. */
export const conditionWith = (
	on: EventOn,
	condition: FormCondition,
	part: "field" | "op" | "value",
	text: string | null,
	/** the kind of column the field is, after the change: a table's is not known here */
	column?: FieldKind,
): FormCondition => {
	if (text === null) {
		return { ...condition, value: "", incompleteDate: true }
	}
	const holds = holdsOf(on, condition.field, column)
	switch (part) {
		case "field":
			return text === condition.field ? condition : asking(on, text, condition.op, column)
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
			return takesValue(op) ? { ...condition, op, value } : { field: condition.field, op, value }
		}
		case "value":
			return {
				field: condition.field,
				op: condition.op,
				value: condition.op === "in" ? text : valueRead(holds, text),
			}
	}
}
