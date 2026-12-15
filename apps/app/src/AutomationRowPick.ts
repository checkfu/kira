import type { ColumnWords } from "@kira/board/RowEvents"
import { columnIn } from "@kira/board/RowEvents"
import { columnsFor } from "./AutomationNames.ts"
import type { Names } from "./AutomationNames.ts"
import type { FormCondition, FormTrigger } from "./AutomationForm.ts"

// Which table a row is in and which of its columns changes, picked beside the event. A definition
// keeps the table as a condition. The form keeps it in its picker alone, so no line under "Only if"
// repeats it: SEEN, another field picked on that line let the table go without a word.

/** A change of any cell of a row, as the event "A row's cells change" keeps it. */
export const ANY_COLUMN = "cells"

const isTable = (condition: FormCondition): boolean =>
	condition.field === "table_id" && condition.op === "is"

/** A start, with the table it names when it is one on rows: an SLA's or a triage rule's names none. */
type MayNameTable = Pick<FormTrigger, "on"> & Partial<Pick<FormTrigger, "table">>

/** A saved trigger's conditions as the form keeps them: its one table apart from the rest. */
export const tableApart = (
	on: FormTrigger["on"],
	conditions: ReadonlyArray<FormCondition>,
): Pick<FormTrigger, "table" | "conditions"> => {
	const at = on === "row" ? conditions.findIndex(isTable) : -1
	const value = conditions[at]?.value
	return typeof value === "string" && value !== ""
		? { table: value, conditions: conditions.filter((_, each) => each !== at) }
		: { table: "", conditions }
}

/** Every condition a trigger is saved with, its table's first. */
export const conditionsWithTable = (
	trigger: Pick<FormTrigger, "on" | "table" | "conditions">,
): ReadonlyArray<FormCondition> =>
	trigger.on === "row" && trigger.table !== ""
		? [{ field: "table_id", op: "is", value: trigger.table }, ...trigger.conditions]
		: trigger.conditions

const ofColumn = (condition: FormCondition): boolean =>
	columnIn(condition.field.replace(/^was\./u, "")) !== undefined

/** The table a row's start is in, "" for any; null for a start that is not on a row. */
export const tablePicked = (trigger: MayNameTable): string | null =>
	trigger.on === "row" ? (trigger.table ?? "") : null

/** The condition that keeps the table picked; undefined while any will do. */
export const tablePickedBy = (
	trigger: Pick<FormTrigger, "on" | "conditions">,
): FormCondition | undefined =>
	(tablePicked(trigger) ?? "") === "" ? undefined : trigger.conditions.find(isTable)

/** The columns of the table picked, in words; none until one is. */
export const columnsIn = (trigger: MayNameTable, names: Names): ReadonlyArray<ColumnWords> =>
	columnsFor(names, tablePicked(trigger) ?? "")

/** The trigger with another table picked: what it asked of the last one's columns goes with it. */
export const pickTable = (trigger: FormTrigger, id: string): FormTrigger => {
	if (id === tablePicked(trigger)) {
		return trigger
	}
	return {
		...trigger,
		table: id,
		whenField: columnIn(trigger.whenField) === undefined ? trigger.whenField : ANY_COLUMN,
		conditions: trigger.conditions.filter((each) => !ofColumn(each)),
		any: trigger.any.filter((each) => !ofColumn(each)),
	}
}

/** Which column is meant, for a start by a row's cells in one table; null where none is picked. */
export const columnChoices = (
	trigger: FormTrigger,
	names: Names,
): ReadonlyArray<readonly [string, string]> | null => {
	const changes =
		trigger.when === "changed" &&
		(trigger.whenField === ANY_COLUMN || columnIn(trigger.whenField) !== undefined)
	if (!changes || (tablePicked(trigger) ?? "") === "") {
		return null
	}
	const columns = columnsIn(trigger, names)
	return [
		[ANY_COLUMN, "in any column"],
		...columns.map(({ field, label }) => [field, label] as const),
		// one not read yet, or retired: the draft keeps it until another is picked
		...(trigger.whenField === ANY_COLUMN || columns.some(({ field }) => field === trigger.whenField)
			? []
			: [[trigger.whenField, "a column"] as const]),
	]
}
