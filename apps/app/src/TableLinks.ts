import type { CellValue, DataRow, LinkPlace, RowFound, TableField } from "@kira/board/DataTables"
import { namesAnIssueHere } from "@kira/board/Issues"
import { recordsNamed } from "./Naming.ts"
import type { NamingReads } from "./Naming.ts"
import { placeHref } from "./routes.ts"
import type { PropertyOption } from "./ui/uicontext/components/Property.ts"

// A table's link cell, as the page shows it and takes it: one record of the workspace (an issue, a
// doc, a project, a row of a table), picked by name from what "@" offers where words are written,
// and read from its key or its address where one is pasted. The grid holds it as one word,
// "issue issue_1"; the board keeps its type and id.

type Link = Extract<CellValue, { readonly type: string }>

/** A link in words, by what it points at. */
export type LinkWords = (link: Link) => string

/** A link as the grid's word for it. */
export const linkWord = (link: { readonly type: string; readonly id: string }): string =>
	`${link.type} ${link.id}`

const WORD = /^(issue|project|doc|row|table) (\S+)$/u
const ADDRESS = /^(?:https?:\/\/[^/\s]+)?\/(issue|project|doc|row|table)\/([^/\s?#]+)/u
const typeOf = (text: string | undefined): Link["type"] | undefined =>
	(["issue", "project", "doc", "row", "table"] as const).find((type) => type === text)

/**
 * What a picked, typed or pasted text links to: the grid's own word, an issue's key with or without
 * its title after it (as a copied cell has it), or a record's address. An issue by its key is kept
 * by its id, which the board finds. Undefined for words that name nothing.
 */
export const linkRead = (text: string, prefix: string): Link | undefined => {
	const words = text.trim()
	const [, kind, id] = WORD.exec(words) ?? ADDRESS.exec(words) ?? []
	const type = typeOf(kind)
	if (type !== undefined && id !== undefined) {
		// an address names an issue by its key: another workspace's is no issue here
		const key = type === "issue" && /^[a-z]{1,5}-\d+$/iu.test(id)
		return key && !namesAnIssueHere(id, prefix) ? undefined : { type, id }
	}
	const key = /^[a-z]{1,5}-\d+(?=\s|$)/iu.exec(words)?.[0]
	return key !== undefined && namesAnIssueHere(key, prefix) ? { type: "issue", id: key } : undefined
}

/** What each kind is called where its name isn't read yet. */
const CALLED: Readonly<Record<Link["type"], string>> = {
	issue: "An issue",
	project: "A project",
	doc: "A doc",
	row: "A row",
	table: "A table",
}

/** A link in words: an issue by its key and title, anything else by its title, or that it is gone. */
export const linkSaid = (link: Link, places: ReadonlyArray<LinkPlace>, prefix: string): string => {
	const place = places.find((each) => each.type === link.type && each.id === link.id)
	if (place === undefined) {
		return CALLED[link.type]
	}
	if (place.title === null) {
		return `${CALLED[link.type]} that is gone`
	}
	const title = place.title.trim() === "" ? "Untitled" : place.title
	return place.number === null ? title : `${prefix}-${place.number} ${title}`
}

/** A link's own page; undefined while its record isn't read, and once it is gone. */
export const linkHref = (
	link: Link,
	places: ReadonlyArray<LinkPlace>,
	prefix: string,
): string | undefined => {
	const place = places.find((each) => each.type === link.type && each.id === link.id)
	return place === undefined || place.title === null
		? undefined
		: placeHref(prefix, {
				type: place.type,
				id: place.id,
				number: place.number,
				title: place.title,
				...(place.kind === undefined ? {} : { kind: place.kind }),
			})
}

/** What a link column offers now: the records its rows link already, then those the letters typed name. */
export const linkOptions = (
	field: TableField,
	rows: ReadonlyArray<DataRow>,
	reads: NamingReads,
	found: ReadonlyArray<RowFound>,
	query: string | null,
	prefix: string,
): ReadonlyArray<PropertyOption> => {
	const held = rows.flatMap((row): ReadonlyArray<PropertyOption> => {
		const value = row.cells[field.id]
		if (typeof value !== "object" || value === null) {
			return []
		}
		const href = linkHref(value, row.links, prefix)
		return [
			{
				value: linkWord(value),
				label: linkSaid(value, row.links, prefix),
				...(href === undefined ? {} : { href }),
				// a record already linked is offered only where the letters typed find it below
				offered: false,
			},
		]
	})
	const named = [
		...recordsNamed(reads, query).map((record): PropertyOption => ({
			value: linkWord(record),
			label: record.label,
		})),
		...found.flatMap((row): ReadonlyArray<PropertyOption> =>
			row.archived
				? []
				: [
						{
							value: linkWord({ type: "row", id: row.id }),
							label: `${row.title} · ${row.tableTitle}`,
						},
					],
		),
	]
	const byValue = new Map(held.map((option) => [option.value, option]))
	for (const option of named) {
		byValue.set(option.value, { ...option, ...byValue.get(option.value), offered: true })
	}
	return [...byValue.values()]
}
