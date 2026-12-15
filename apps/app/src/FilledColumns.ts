import type { Item } from "./ui/uicontext/components/RecordList.core.ts"

/**
 * The columns that say something: one named in `whenFilled` is left out while no row has a value for
 * it. SEEN at 1440: a list of automations with nothing spent and nothing scheduled gave three blank
 * columns their room, cut "Last run" to "Not ru…" beside them, and ran its last column off the screen.
 */
export const filledColumns = <Column extends { readonly key: string }>(
	columns: ReadonlyArray<Column>,
	whenFilled: ReadonlyArray<string>,
	records: ReadonlyArray<Pick<Item, "values">>,
): ReadonlyArray<Column> =>
	columns.filter(
		({ key }) =>
			!whenFilled.includes(key) ||
			records.some(({ values }) => (values[key] ?? null) !== null && values[key] !== ""),
	)
