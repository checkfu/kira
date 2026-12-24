import type { ConditionValue, Operator } from "./Conditions.ts"
import type { Holds, NamedKind } from "./FieldWords.ts"

// A condition whose field is asked about and whose value was never given. Compared with nothing
// picked it never holds, or always does, and nothing would say why: the builder says so on its line
// and does not write it, and a version saved with one can't be turned on. All three ask here.

const PICK = {
	person: "pick a person",
	bot: "pick a bot",
	actor: "pick somebody",
	project: "pick a project",
	label: "pick a label",
	channel: "pick a channel",
	table: "pick a table",
	issue: "pick an issue",
	doc: "pick a doc",
	automation: "pick an automation",
	cycle: "pick a cycle",
	place: "pick a channel or an issue",
} as const satisfies Readonly<Record<NamedKind, string>>

/** What a field that holds this is given. */
const toGive = (holds: Holds): string => {
	switch (holds._tag) {
		case "Named":
			return PICK[holds.of]
		case "Labels":
			return PICK.label
		case "Mentions":
			return PICK.actor
		case "Choice":
			return "pick one"
		case "Day":
		case "Moment":
			return "pick a day"
		case "Number":
			return "write a number"
		case "Flag":
		case "Text":
			return "write the words"
	}
}

const isMany = (
	value: ConditionValue | ReadonlyArray<ConditionValue> | undefined,
): value is ReadonlyArray<ConditionValue> => Array.isArray(value)

const isBlank = (value: ConditionValue) => typeof value === "string" && value.trim() === ""

/**
 * What is still to be given to a condition ("pick a person"); undefined once it has its value. Is
 * and is not compare with nothing at all where `null` says so, and with no words in a text: those
 * ask whether it is empty.
 */
export const stillToGive = (
	holds: Holds,
	op: Operator,
	value: ConditionValue | ReadonlyArray<ConditionValue> | undefined,
): string | undefined => {
	switch (op) {
		case "isEmpty":
		case "isNotEmpty":
			return undefined
		case "in":
			return isMany(value) && value.some((each) => !isBlank(each)) ? undefined : toGive(holds)
		case "is":
		case "isNot":
			return value === "" && holds._tag !== "Text" ? toGive(holds) : undefined
		default:
			return value === undefined || value === null || isBlank(String(value))
				? toGive(holds)
				: undefined
	}
}
