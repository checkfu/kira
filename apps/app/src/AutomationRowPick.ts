import type { ColumnWords } from "@kira/board/RowEvents"
import { columnIn } from "@kira/board/RowEvents"
import { columnsFor } from "./AutomationNames.ts"
import type { Names } from "./AutomationNames.ts"
import type { FormCondition, FormTrigger } from "./AutomationForm.ts"

// Which table a row is in and which of its columns changes, picked beside the event. The table is
// kept as a condition and the column as the field that changes, as a definition written by hand
// keeps them.

/** A change of any cell of a row, as the event "A row's cells change" keeps it. */
export const ANY_COLUMN = "cells"

const isTable = (condition: FormCondition): boolean =>
	condition.field === "table_id" && condition.op === "is"

const ofColumn = (condition: FormCondition): boolean =>
	columnIn(condition.field.replace(/^was\./u, "")) !== undefined

/** The table a row's start is in, "" for any; null for a start that is not on a row. */
export const tablePicked = (trigger: Pick<FormTrigger, "on" | "conditions">): string | null =>
	trigger.on === "row" ? String(trigger.conditions.find(isTable)?.value ?? "") : null

/** The condition that keeps the table picked; undefined while any will do. */
export const tablePickedBy = (
	trigger: Pick<FormTrigger, "on" | "conditions">,
): FormCondition | undefined =>
	(tablePicked(trigger) ?? "") === "" ? undefined : trigger.conditions.find(isTable)

/** The columns of the table picked, in words; none until one is. */
export const columnsIn = (
	trigger: Pick<FormTrigger, "on" | "conditions">,
	names: Names,
): ReadonlyArray<ColumnWords> => columnsFor(names, tablePicked(trigger) ?? "")

/** The trigger with another table picked: what it asked of the last one's columns goes with it. */
export const pickTable = (trigger: FormTrigger, id: string): FormTrigger => {
	if (id === tablePicked(trigger)) {
		return trigger
	}
	const kept = trigger.conditions.filter((each) => !isTable(each) && !ofColumn(each))
	return {
		...trigger,
		whenField: columnIn(trigger.whenField) === undefined ? trigger.whenField : ANY_COLUMN,
		conditions: id === "" ? kept : [{ field: "table_id", op: "is", value: id }, ...kept],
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
