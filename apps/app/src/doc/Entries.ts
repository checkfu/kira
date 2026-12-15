import type { DataTable } from "@kira/board/DataTables"
import type { DocListed } from "@kira/board/Docs"

// Docs and tables are one list, wherever it is drawn: the sidebar, Docs' own page and a project's
// docs. Each level holds both, oldest first, the order the board lists docs in. Docs hold docs and
// tables; a table holds its rows, which are on its own page.

/** One thing in the list: a doc, or a table. */
export type Entry =
	| { readonly _tag: "Doc"; readonly doc: DocListed }
	| { readonly _tag: "Table"; readonly table: DataTable }

/** What the list says of either: its id, its name and when it was made and changed. */
export const factsOf = (entry: Entry) => (entry._tag === "Doc" ? entry.doc : entry.table)

/** The docs and tables read, as one list, oldest first. */
export const entriesOf = (
	docs: ReadonlyArray<DocListed>,
	tables: ReadonlyArray<DataTable>,
): ReadonlyArray<Entry> =>
	[
		...docs.map((doc): Entry => ({ _tag: "Doc", doc })),
		...tables.map((table): Entry => ({ _tag: "Table", table })),
	].toSorted((a, b) => factsOf(a).createdAt - factsOf(b).createdAt)

/** What sits under each place: the top (null), and each doc ("doc:<id>"). */
export const entriesUnder = (entries: ReadonlyArray<Entry>) => {
	const under = new Map<string | null, Array<Entry>>()
	for (const entry of entries) {
		const { home } = factsOf(entry)
		const inside = under.get(home) ?? []
		inside.push(entry)
		under.set(home, inside)
	}
	return under
}
