import { CELL_TEXT } from "@kira/board/DataTables"
import type { Cells, NewField } from "@kira/board/DataTables"
import { DEPTH } from "@kira/board/Docs"
import { SHOWN_PICTURES } from "@kira/board/Files"
import type { LeftBehind } from "@kira/board/Imports"
import { ADDRESS } from "@kira/board/LinkAddress"
import type {
	Paged,
	TrackerDocument,
	TrackerRow,
	TrackerTable,
	TrackerWritten,
} from "@kira/board/TrackerImport"
import * as Clock from "effect/Clock"
import * as Schema from "effect/Schema"
import * as Effect from "effect/Effect"
import { kindOf, unfit } from "./CarriedFiles.ts"
import type { CarriedFile, Carrying } from "./CarriedFiles.ts"
import { columnOf } from "./ColumnKinds.ts"
import { ATTACHMENT, rowFolders } from "./ExportNames.ts"
import { SourceError } from "./ImportJob.ts"
import type { SourcePage, TrackerSource } from "./ImportJob.ts"
import { listZip } from "./Zip.ts"
import type { KeptBytes, Wanted, ZipError, ZipFile } from "./Zip.ts"

// A document workspace's export: each Markdown page a doc, nested as its folders are, and each
// table of rows (a .csv) a table, with each row's own page on that row. A page sits under the page
// whose folder it is in. Five levels at most: a deeper page goes under its nearest ancestor at the
// fifth, and says where it was. Pages have no author, so their words come in as outside. The
// pictures and files a page shows, or has in its folder, come in on its doc. What stays behind is
// named, with why.

/** A page's id there: the 32-letter id its name ends with, or one made from its path. */
const ID_AT_END = / ([0-9a-f]{32})$/u

/** A stable short id for a path with no id of its own: two FNV-1a hashes, 16 hex letters. */
export const hashOf = (text: string) => {
	let a = 0x81_1c_9d_c5
	let b = 0x01_00_01_93
	for (let index = 0; index < text.length; index += 1) {
		const code = text.charCodeAt(index)
		a = Math.imul(a ^ code, 0x01_00_01_93)
		b = Math.imul(b ^ code, 0x5b_d1_e9_95)
	}
	return `${(a >>> 0).toString(16).padStart(8, "0")}${(b >>> 0).toString(16).padStart(8, "0")}`
}

/** A file's path without its extension: the folder its children are in has the same name. */
const stemOf = (path: string) => {
	const stem = path.replace(/\.(md|csv)$/iu, "")
	// Only an identified table's full sheet has a suffix. A doc or a table can be named Plan_all.
	return /_all\.csv$/iu.test(path) && ID_AT_END.test(stem.slice(0, -4)) ? stem.slice(0, -4) : stem
}

const nameOf = (stem: string) => stem.split("/").at(-1) ?? stem

/** An id here for a stem: its own id if its name ends with one. */
export const idOf = (stem: string) => ID_AT_END.exec(nameOf(stem))?.[1] ?? hashOf(stem)

/** Where a link from a page in `folder` leads, as a path in the export; undefined for one outside it. */
const resolved = (folder: ReadonlyArray<string>, target: string) => {
	const parts = [...folder]
	for (const part of target.split("/")) {
		if (part === "..") {
			if (parts.pop() === undefined) {
				return undefined
			}
		} else if (part !== "." && part !== "") {
			parts.push(part)
		}
	}
	return parts.join("/")
}

/** Pair brackets once per line, even when a link or picture has brackets in its label. */
function* linkTargets(content: string) {
	if (!content.includes("](")) {
		return
	}
	const target = new RegExp(String.raw`\]\((${ADDRESS})\)`, "uy")
	let depth = 0
	for (let at = 0; at < content.length; at += 1) {
		const mark = content[at]
		if (mark === "\\" && content[at + 1] !== "\n") {
			at += 1
		} else if (mark === "\n") {
			depth = 0
		} else if (mark === "[") {
			depth += 1
		} else if (mark === "]" && depth > 0) {
			depth -= 1
			target.lastIndex = at
			const link = target.exec(content)
			if (link !== null) {
				yield link
				at = target.lastIndex - 1
			}
		}
	}
}

/** Where a link leads in the export, as a path; undefined for one that leads out of it. */
const pathOf = (stem: string, target: string) =>
	/^[a-z][a-z0-9+.-]*:|^\/|^#/iu.test(target)
		? undefined
		: resolved(stem.split("/").slice(0, -1), safeDecode(target))

/** A link's address with its escapes read; as written when one is not an escape. */
const safeDecode = (target: string) => {
	try {
		return decodeURIComponent(target)
	} catch {
		return target
	}
}

/** Words safe inside a Markdown link's text: its brackets and marks escaped. */
const linkText = (words: string) => words.replaceAll(/[\\[\]()*_`<>]/gu, (mark) => `\\${mark}`)

/** A title from a name: without the id at its end. */
const titleOf = (stem: string) => nameOf(stem).replace(ID_AT_END, "").trim() || "Untitled"

const text = new TextDecoder("utf-8")

/** The most rows of a table that come in, past its heading; the rest stay behind. */
export const MOST_ROWS = 50_000
/** The most fields of a row that come in. */
export const MOST_COLUMNS = 100

/** A CSV file read: its rows within the caps, and how many rows and fields were past them. */
interface Sheet {
	readonly rows: ReadonlyArray<ReadonlyArray<string>>
	readonly rowsLeft: number
	readonly fieldsLeft: number
}

/** The rows of a CSV file: fields split at commas, quoted fields kept whole, within the caps. */
export const rowsOf = (csv: string): Sheet => {
	const rows: Array<Array<string>> = []
	let row: Array<string> = []
	let field = ""
	let quoted = false
	let rowsLeft = 0
	let fieldsLeft = 0
	const ended = () => {
		row.push(field)
		field = ""
		if (rows.length > MOST_ROWS) {
			rowsLeft += 1
		} else {
			fieldsLeft = Math.max(fieldsLeft, row.length - MOST_COLUMNS)
			rows.push(row.slice(0, MOST_COLUMNS))
		}
		row = []
	}
	const source = csv.replace(/^﻿/u, "")
	for (let index = 0; index < source.length; index += 1) {
		const char = source[index]
		if (quoted) {
			if (char === '"' && source[index + 1] === '"') {
				field += '"'
				index += 1
			} else if (char === '"') {
				quoted = false
			} else {
				field += char
			}
		} else if (char === '"') {
			quoted = true
		} else if (char === ",") {
			row.push(field)
			field = ""
		} else if (char === "\n" || char === "\r") {
			if (char === "\r" && source[index + 1] === "\n") {
				index += 1
			}
			ended()
		} else {
			field += char
		}
	}
	if (field !== "" || row.length > 0) {
		ended()
	}
	return { rows, rowsLeft, fieldsLeft }
}

/** Words as they are compared: a file's name and a cell say the same thing with other spaces. */
const plain = (words: string) => words.replaceAll(/\s+/gu, " ").trim()

/** A row of a table of the export, with an id of its own. */
interface TableRow {
	readonly id: string
	readonly name: string
	/** the folder its docs are in, in an export of ours */
	readonly folder: string
	/** what each column says, by its name, as it is written there */
	readonly said: ReadonlyMap<string, string>
	readonly cells: Cells
}

/** A table of the export as it comes in. */
interface TableRead {
	readonly characters: number
	readonly fields: ReadonlyArray<NewField>
	readonly rows: ReadonlyArray<TableRow>
	/** its rows by name, and the first with each folder: a page of a row's asks for them */
	readonly named: ReadonlyMap<string, ReadonlyArray<TableRow>>
	readonly inFolder: ReadonlyMap<string, TableRow>
	readonly left: ReadonlyArray<LeftBehind>
}

/** Column names as a table takes them: each there, short enough, and unlike the others. */
const columnNames = (heading: ReadonlyArray<string>): ReadonlyArray<string> => {
	const taken = new Set<string>()
	return heading.map((given, at) => {
		const name = plain(given).slice(0, 90).trim() || `Column ${at + 1}`
		let free = name
		for (let next = 2; taken.has(free.toLowerCase()); next += 1) {
			free = `${name} ${next}`
		}
		taken.add(free.toLowerCase())
		return free
	})
}

/**
 * A table's rows read. A row there has no id in a .csv: it is known by its name and which of that
 * name it is, so the same export, or a later one with rows added, brings none in twice.
 */
export const tableIn = (stem: string, csv: string): TableRead => {
	const { rows, rowsLeft, fieldsLeft } = rowsOf(csv)
	const [heading = [], ...body] = rows
	const title = titleOf(stem)
	let width = heading.length
	for (const row of body) {
		if (row.length > width) {
			width = Math.max(width, row.findLastIndex((cell) => cell !== "") + 1)
		}
	}
	const names = columnNames(Array.from({ length: width }, (_, at) => heading[at] ?? ""))
	const columns = names.map((name, at) =>
		columnOf(
			{ id: `c${hashOf(name.toLowerCase())}`, name },
			body.map((row) => row[at] ?? ""),
			at === 0,
		),
	)
	const seen = new Map<string, number>()
	const folderOf = rowFolders()
	let cut = 0
	const read = body.map((row): TableRow => {
		const name = plain(row[0] ?? "") || "Untitled"
		const before = seen.get(name) ?? 0
		seen.set(name, before + 1)
		return {
			id: `${idOf(stem)}-${hashOf(`${before}\n${name}`)}`,
			name,
			folder: folderOf(row[0] ?? ""),
			said: new Map(names.map((column, at) => [column, plain(row[at] ?? "")])),
			cells: Object.fromEntries(
				columns.flatMap(({ field, cellOf }, at) => {
					const value = cellOf(row[at] ?? "")
					if (typeof value === "string" && value.length > CELL_TEXT) {
						cut += 1
						return [[field.id, value.slice(0, CELL_TEXT)]]
					}
					return value === null ? [] : [[field.id, value]]
				}),
			),
		}
	})
	const left = [
		[rowsLeft, `${rowsLeft} rows`, `A table brings in ${MOST_ROWS.toLocaleString("en")} at most.`],
		[fieldsLeft, `${fieldsLeft} columns`, `A table brings in ${MOST_COLUMNS} at most.`],
		[
			cut,
			`the end of ${cut} long cells`,
			`A cell holds ${CELL_TEXT.toLocaleString("en")} characters at most.`,
		],
	] as const
	return {
		characters: csv.length,
		fields: columns.map(({ field }) => field),
		rows: read,
		named: Map.groupBy(read, (row) => row.name),
		inFolder: new Map(read.toReversed().map((row) => [row.folder, row])),
		left: left.flatMap(([count, what, why]) =>
			count > 0 ? [{ what: `${title}: ${what}`, why }] : [],
		),
	}
}

/** The rows a page of a table's folder may be of: those of its name, whose cells it repeats. */
const rowsFor = (table: TableRead, title: string, content: string) => {
	const named = table.named.get(plain(title) || "Untitled") ?? []
	// what its top lines say of the row, each once, up to the first that names no column
	const said = new Map<string, readonly [column: string, value: string]>()
	for (const line of named.length === 0 ? [] : content.split("\n")) {
		const [, column = "", value = ""] = /^([^:]+): (.*)$/u.exec(line) ?? []
		if (named[0]?.said.has(column.trim()) !== true) {
			break
		}
		const cell = [column.trim(), plain(value)] as const
		said.set(cell.join(": "), cell)
	}
	const cells = Array.from(said.values())
	const alike = named.filter((row) =>
		cells.every(([column, value]) => row.said.get(column) === value),
	)
	return alike.length > 0 ? alike : named
}

/** A row's page without the lines at its top that say again what the row's cells hold. */
const withoutCells = (row: TableRead["rows"][number] | undefined, content: string) => {
	const lines = content.split("\n")
	let from = 0
	for (const line of lines) {
		const [, column = "", value = ""] = /^([^:]+): (.*)$/u.exec(line) ?? []
		if (row?.said.get(column.trim()) !== plain(value) || column === "") {
			break
		}
		from += 1
	}
	if (from > 0 && lines[from] === "") {
		from += 1
	}
	return lines.slice(from).join("\n")
}

/** A page's title and words: a first line that is a heading is its title, not its words. */
const pageOf = (stem: string, markdown: string) => {
	const source = markdown.replace(/^﻿/u, "")
	const heading = /^#[ \t]+(.+)(\r?\n|$)/u.exec(source)
	if (heading === null) {
		return { title: titleOf(stem), content: source.replaceAll("\r\n", "\n") }
	}
	// TakeOut adds one blank line after the heading and one newline after the body.
	const [, title = "", newline = ""] = heading
	const rest = source.slice(heading[0].length)
	const body = rest.startsWith(newline) ? rest.slice(newline.length) : rest
	const content = newline && body.endsWith(newline) ? body.slice(0, -newline.length) : body
	return {
		title: title.trim(),
		content: newline === "\r\n" ? content.replaceAll("\r\n", "\n") : content,
	}
}

/** Every file of an export is asked for: pages and tables to be read, all else to be passed on. */
const comesIn: Wanted = (path, comment) =>
	comment !== ATTACHMENT && /\.(?:md|csv)$/iu.test(path) ? true : "carried"

/** What the export's paths alone say of a page or a table: which file it is, and where it goes. */
interface Placed<E> {
	readonly kind: "page" | "table"
	readonly stem: string
	readonly file: ZipFile<E> | undefined
	/** the page it goes under, or for a table the page it goes in */
	readonly parent: string | undefined
	/** the table whose row it is the page of */
	readonly rowOf: string | undefined
	/** the folder in that table's it is in, where it is not in the table's own */
	readonly rowFolder: string | undefined
	/** where it was, for a page too deep to go there */
	readonly was: string | undefined
	/** whether pages or tables go under it */
	readonly holds: boolean
}

/** An export as its paths lay it out. */
interface Layout<E> {
	/** pages and tables, each after what it goes under */
	readonly all: ReadonlyArray<Placed<E>>
	readonly tables: ReadonlyMap<string, ZipFile<E>>
	readonly pages: ReadonlyMap<string, Placed<E>>
	/** every other file, by its path */
	readonly others: ReadonlyMap<string, ZipFile<E>>
	/** those in a page's own folder, by the page */
	readonly beside: ReadonlyMap<string, ReadonlyArray<string>>
	/** those in no page's folder */
	readonly loose: ReadonlyArray<string>
}

/**
 * What finds the nearest folder up from a path that `is` one of the export's own. A folder as long as
 * none of those is not looked for: a path may have thousands.
 */
const nearestOf = (is: ReadonlyMap<string, unknown> | ReadonlySet<string>) => {
	const lengths = new Set(Array.from(is.keys(), (path) => path.length))
	return (path: string): string | undefined => {
		for (let at = path.lastIndexOf("/"); at > 0; at = path.lastIndexOf("/", at - 1)) {
			const above = lengths.has(at) ? path.slice(0, at) : undefined
			if (above !== undefined && is.has(above)) {
				return above
			}
		}
		return undefined
	}
}

/** The pages above a page, and the table whose row the highest is on, if it is. */
interface Chain {
	/** from the highest down, as many as a doc may sit under */
	readonly pages: ReadonlyArray<string>
	/** the one it is right under */
	readonly nearest: string | undefined
	readonly rowOf: string | undefined
}

/** The pages and tables in an export, each after what it goes under. Reads no file. */
const placed = <E>(files: ReadonlyArray<ZipFile<E>>): Layout<E> => {
	const pages = new Map<string, ZipFile<E>>()
	const sheets = new Map<string, { readonly every: boolean; readonly file: ZipFile<E> }>()
	const others = new Map<string, ZipFile<E>>()
	for (const file of files) {
		const path = file.path.replaceAll("\\", "/")
		const lower = path.toLowerCase()
		const stem = stemOf(path)
		if (file.comment === ATTACHMENT) {
			others.set(path, file)
		} else if (lower.endsWith(".md")) {
			pages.set(stem, file)
		} else if (lower.endsWith(".csv")) {
			// of a table's two files, the one with every row wins
			const every = lower.endsWith("_all.csv")
			if (every || sheets.get(stem)?.every !== true) {
				sheets.set(stem, { every, file })
			}
		} else {
			others.set(path, file)
		}
	}
	const stems = new Set([...pages.keys(), ...sheets.keys()])
	const aboveOf = nearestOf(stems)
	const pageAbove = nearestOf(pages)
	const chains = new Map<string, Chain>()
	/** The pages above a page, down from the top or from the row whose page is the highest of them. */
	const chainOf = (stem: string): Chain => {
		const above = aboveOf(stem)
		if (above === undefined || sheets.has(above)) {
			return { pages: [], nearest: undefined, rowOf: above }
		}
		// what is above comes first below, so its own is known
		const its = chains.get(above)
		const higher = its?.pages ?? []
		return {
			pages: higher.length < DEPTH ? [...higher, above] : higher,
			nearest: above,
			rowOf: its?.rowOf,
		}
	}
	const held = new Set(Array.from(stems, aboveOf))
	const all = Array.from(stems, (stem) => ({ stem, depth: stem.split("/").length }))
		.toSorted((a, b) => a.depth - b.depth || a.stem.localeCompare(b.stem))
		.flatMap(({ stem }): ReadonlyArray<Placed<E>> => {
			const its = chainOf(stem)
			chains.set(stem, its)
			const { pages: chain, nearest, rowOf } = its
			// too deep: under the ancestor at the last level a doc may sit
			const deep = chain.length >= DEPTH
			const sheet = sheets.get(stem)?.file
			const page = pages.get(stem)
			return [
				...(page === undefined
					? []
					: [
							{
								kind: "page" as const,
								stem,
								file: page,
								parent: deep
									? chain[DEPTH - 2]
									: // a row's page whose row isn't found goes where its table is
										(nearest ??
										(rowOf === undefined || pages.has(rowOf) ? rowOf : pageAbove(rowOf))),
								rowOf: chain.length === 0 ? rowOf : undefined,
								rowFolder:
									chain.length === 0 && rowOf !== undefined
										? /^(.+?)\//u.exec(stem.slice(rowOf.length + 1))?.[1]
										: undefined,
								was: deep ? nearest : undefined,
								holds: sheet !== undefined || held.has(stem),
							},
						]),
				...(sheet === undefined
					? []
					: [
							{
								kind: "table" as const,
								stem,
								file: sheet,
								// in its own page, or the one it is in the folder of
								parent: page === undefined ? pageAbove(stem) : stem,
								rowOf: undefined,
								rowFolder: undefined,
								was: undefined,
								holds: held.has(stem),
							},
						]),
			]
		})
	const beside = new Map<string, Array<string>>()
	const loose: Array<string> = []
	for (const [path, file] of others) {
		const owner = file.comment === ATTACHMENT ? undefined : aboveOf(path)
		if (owner === undefined || !pages.has(owner)) {
			loose.push(path)
		} else {
			const own = beside.get(owner)
			if (own === undefined) {
				beside.set(owner, [path])
			} else {
				own.push(path)
			}
		}
	}
	return {
		all,
		tables: new Map(Array.from(sheets, ([stem, { file }]) => [stem, file])),
		pages: new Map(
			all.flatMap((each) => (each.kind === "page" ? [[each.stem, each] as const] : [])),
		),
		others,
		beside,
		loose,
	}
}

/** A page file's title and words; a doc with no page of its own has its name and none. */
const pageIn = <E>(stem: string, file: ZipFile<E> | undefined) =>
	file === undefined
		? Effect.succeed({ title: titleOf(stem), content: "" })
		: Effect.map(file.bytes, (bytes) => pageOf(stem, text.decode(bytes)))

/** How many docs one step brings in. */
const PAGE = 100
/** The most bytes of files one step reads for them, past its first doc. */
export const MOST_STEP = 8 * 1024 * 1024
/** An upload's id, as the files routes name it. */
const FILE_ID = /^[A-Za-z0-9_-]{1,64}$/u

/** How many rows of a table one step brings in. */
const ROWS = 500

/** Between steps keep at most one unfinished table. Bound both its text and the objects
 * made for each row and column, even when most of the cells are empty. */
const KEEP_TEXT = 512 * 1024
const KEEP_CELLS = 20_000
interface ContinuedTable {
	readonly key: string
	readonly blob: string
	readonly stem: string
	readonly table: TableRead
}

/** Where a step begins: the page or table, and how many of its files or rows came before. */
const placeOf = (after: string | null) => {
	const [, at, files, rows] = /^(\d+)(?::f(\d+))?(?::r(\d+))?$/u.exec(after ?? "") ?? []
	return { at: Number(at ?? 0), files: Number(files ?? 0), rows: Number(rows ?? 0) }
}

/** The upload's bytes couldn't be read from where they are kept. */
export class UploadUnread extends Schema.TaggedError<
	UploadUnread,
	{ readonly brand: unique symbol }
>()("UploadUnread", {}) {}

/** What the source needs: where an open import's upload is kept, and its bytes from there. */
export interface HeldUpload {
	readonly blobOf: (file: string) => string | undefined
	/** The upload, read a stretch at a time: it may weigh most of what this object may hold. */
	readonly open: (blob: string) => Effect.Effect<KeptBytes<UploadUnread> | null, UploadUnread>
}

/** An upload with files in it, and what brings them in. */
export interface CarryingUpload extends HeldUpload, Carrying {}

/** Why an upload was not read, in a person's words: for now, or for good. */
export const uploadError = (error: UploadUnread | ZipError) =>
	error._tag === "ZipError"
		? new SourceError({ why: error.why, unusable: true })
		: new SourceError({ why: "The upload couldn't be read." })

/** The upload's current blob and the files that are `wanted`, listed again at each step. */
export const uploadedFiles = (held: HeldUpload, key: string, wanted: Wanted) =>
	Effect.gen(function* () {
		const blob = held.blobOf(key)
		const kept = blob === undefined ? null : yield* Effect.mapError(held.open(blob), uploadError)
		if (blob === undefined || kept === null) {
			return yield* new SourceError({ why: "The upload is gone. Upload it again.", unusable: true })
		}
		return { blob, files: yield* Effect.mapError(listZip(kept, wanted), uploadError) }
	})

/** What one step reads of an export, each file once however many pages ask for it. */
const reading = <E>(layout: Layout<E>, continued: ContinuedTable | undefined) => {
	const pages = new Map<string, Effect.Success<ReturnType<typeof pageIn<E>>>>()
	const tables = new Map<string, TableRead>()
	if (continued !== undefined) {
		tables.set(continued.stem, continued.table)
	}
	const pageAt = (stem: string) =>
		Effect.gen(function* () {
			const read = pages.get(stem) ?? (yield* pageIn(stem, layout.pages.get(stem)?.file))
			pages.set(stem, read)
			return read
		})
	const tableAt = (stem: string) =>
		Effect.gen(function* () {
			const file = layout.tables.get(stem)
			const read =
				tables.get(stem) ?? tableIn(stem, file === undefined ? "" : text.decode(yield* file.bytes))
			tables.set(stem, read)
			return read
		})
	const readPage = (page: Placed<E>) =>
		Effect.gen(function* () {
			const { title, content } = yield* pageAt(page.stem)
			if (page.rowOf === undefined) {
				return { title, content, rows: [], bare: false, sure: false }
			}
			const table = yield* tableAt(page.rowOf)
			// a doc in a folder of the row's is on it, whatever the doc is called
			const its = page.rowFolder === undefined ? undefined : table.inFolder.get(page.rowFolder)
			if (its !== undefined) {
				return { title, content, rows: [its], bare: false, sure: true }
			}
			const rows = rowsFor(table, title, content)
			const own = withoutCells(rows[0], content)
			return {
				title,
				content: own,
				rows,
				// a row's page that says nothing the row doesn't is no doc of its own
				bare:
					rows.length > 0 &&
					own.trim() === "" &&
					!page.holds &&
					(layout.beside.get(page.stem) ?? []).length === 0,
				sure: false,
			}
		})
	const found = new Map<string, Effect.Success<ReturnType<typeof readPage>>>()
	/** A page of the export: its words, and the rows it may be the page of. */
	const pageFor = (page: Placed<E>) =>
		Effect.gen(function* () {
			const read = found.get(page.stem) ?? (yield* readPage(page))
			found.set(page.stem, read)
			return read
		})
	return { pageAt, tableAt, pageFor }
}

/** Words as a link in Markdown holds them. */
const linkTo = (name: string, id: string) =>
	`${SHOWN_PICTURES.has(kindOf(name)) ? "!" : ""}[${linkText(name)}](/api/files/${id})`

/**
 * A page's words with each link to another page leading to its doc here, or to its row, and
 * each picture and file it shows or has in its folder leading to that file here.
 */
const linkedHere = <E>(
	layout: Layout<E>,
	read: ReturnType<typeof reading<E>>,
	stem: string,
	content: string,
) =>
	Effect.gen(function* () {
		const files = new Map<string, CarriedFile<E>>()
		const left: Array<LeftBehind> = []
		/** The file here for one of the export's; undefined, and said, for one that can't come. */
		const carried = (path: string, file: ZipFile<E>) => {
			const name = nameOf(path).slice(-255)
			const why = unfit(name, file.size)
			if (why !== undefined) {
				left.push({ what: name, why })
				return undefined
			}
			const found = files.get(path) ?? {
				// its own for each page that shows it, as a file here is on one record; and of the shape a
				// doc draws a picture for (DescriptionBlocks.ts)
				id: `file_${hashOf(stem)}${hashOf(path)}`,
				name,
				file,
			}
			files.set(path, found)
			return found
		}
		const parts: Array<string> = []
		let from = 0
		for (const link of linkTargets(content)) {
			const [whole, target] = link
			if (target === undefined || target.startsWith("#")) {
				continue
			}
			const at = target.indexOf("#")
			const path = pathOf(stem, at < 0 ? target : target.slice(0, at))
			if (path === undefined) {
				continue
			}
			const page = /\.md$/iu.test(path) ? layout.pages.get(stemOf(path)) : undefined
			const table = /\.csv$/iu.test(path) && layout.tables.has(stemOf(path))
			const file = layout.others.get(path)
			let leads: string | undefined
			if (page !== undefined) {
				const { rows, bare } = yield* read.pageFor(page)
				leads =
					bare && rows[0] !== undefined
						? `/row/workspace:${rows[0].id}`
						: `/doc/workspace:${idOf(page.stem)}`
			} else if (table) {
				leads = `/table/workspace:${idOf(stemOf(path))}`
			} else if (file !== undefined) {
				const here = carried(path, file)
				leads = here === undefined ? undefined : `/api/files/${here.id}`
			} else if (/\.[a-z0-9]{1,5}$/iu.test(path)) {
				left.push({
					what: nameOf(path),
					why: "A page links to it, and the export doesn't hold it.",
				})
			}
			if (leads !== undefined) {
				const fragment = at < 0 ? "" : target.slice(at)
				parts.push(content.slice(from, link.index), `](${leads}${fragment})`)
				from = link.index + whole.length
			}
		}
		parts.push(content.slice(from))
		const beside = (layout.beside.get(stem) ?? []).flatMap((path) => {
			const file = layout.others.get(path)
			const here = file === undefined || files.has(path) ? undefined : carried(path, file)
			return here === undefined ? [] : [linkTo(here.name, here.id)]
		})
		return {
			content: [parts.join(""), ...beside].filter((part) => part !== "").join("\n\n"),
			files: Array.from(files.values()),
			left: Array.from(new Map(left.map((each) => [each.what, each])).values()),
		}
	})

/** A source over an export the person uploaded; none unless the key is an upload's id. */
export const workspaceSource = (held: CarryingUpload) => {
	let saved: ContinuedTable | undefined
	return (key: string): TrackerSource | undefined => {
		if (!FILE_ID.test(key)) {
			return undefined
		}
		const documents = (after: string | null): Effect.Effect<SourcePage, SourceError> =>
			Effect.gen(function* () {
				const previous = saved
				saved = undefined
				const { blob, files } = yield* uploadedFiles(held, key, comesIn)
				const layout = placed(files)
				const read = reading(
					layout,
					previous?.key === key && previous.blob === blob ? previous : undefined,
				)
				// a page there keeps no time of its own: when it was read
				const at = yield* Clock.currentTimeMillis
				const from = placeOf(after)
				const items: Array<TrackerWritten> = []
				const left: Array<LeftBehind> = []
				let weighed = 0
				let sent = 0
				/** Whether something of this size is one too many for this step, once it has done anything. */
				const tooMuch = (size: number) => {
					const over = items.length + sent > 0 && weighed + size > MOST_STEP
					weighed += over ? 0 : size
					return over
				}
				for (let index = from.at; index < layout.all.length; index += 1) {
					const each = layout.all[index]
					const until = (next: string): SourcePage => ({ items, next, left })
					if (each === undefined || items.length >= PAGE || tooMuch(each.file?.size ?? 0)) {
						return until(String(index))
					}
					const id = idOf(each.stem)
					if (each.kind === "table") {
						const start = index === from.at ? from.rows : 0
						const table = yield* read.tableAt(each.stem)
						if (start === 0) {
							left.push(...table.left)
							items.push({
								_tag: "Table",
								id,
								title: titleOf(each.stem),
								documentId: each.parent === undefined ? null : idOf(each.parent),
								fields: table.fields,
								createdAt: at,
							} satisfies TrackerTable)
						}
						items.push(
							...table.rows.slice(start, start + ROWS).map((row): TrackerRow => ({
								_tag: "Row",
								id: row.id,
								tableId: id,
								name: row.name,
								cells: row.cells,
								createdAt: at,
							})),
						)
						if (start + ROWS < table.rows.length) {
							if (
								table.characters <= KEEP_TEXT &&
								table.rows.length * (1 + table.fields.length) <= KEEP_CELLS
							) {
								saved = { key, blob, stem: each.stem, table }
							}
							return until(`${index}:r${start + ROWS}`)
						}
						continue
					}
					const { title, content, rows, bare, sure } = yield* read.pageFor(each)
					if (bare) {
						continue
					}
					const linked = yield* linkedHere(layout, read, each.stem, content)
					const missing = new Set<string>()
					if (!held.isHere("doc", id)) {
						for (const [nth, carried] of linked.files.entries()) {
							if (index === from.at && nth < from.files) {
								continue
							}
							if (tooMuch(carried.file.size)) {
								return until(`${index}:f${nth}`)
							}
							const behind = yield* held.carry(key, carried)
							sent += 1
							if (behind !== null) {
								left.push(behind)
								missing.add(carried.id)
							}
						}
						left.push(...linked.left)
					}
					const was = each.was === undefined ? undefined : yield* read.pageAt(each.was)
					const moved =
						was === undefined || each.was === undefined
							? ""
							: `Moved up from under [${linkText(was.title)}](/doc/workspace:${idOf(each.was)}).\n\n`
					items.push({
						id,
						title,
						content: `${moved}${linked.content}`,
						createdAt: at,
						creatorId: null,
						projectId: null,
						issueId: null,
						teamId: null,
						parentId: each.parent === undefined ? null : idOf(each.parent),
						...(rows.length === 0 ? {} : { rowIds: rows.map((row) => row.id), rowSure: sure }),
						...(linked.files.length === 0
							? {}
							: {
									files: linked.files.flatMap(({ id: file, name }) =>
										missing.has(file) ? [] : [{ id: file, name }],
									),
								}),
					} satisfies TrackerDocument)
				}
				const came = held.cameIn(layout.loose.map(hashOf))
				const loose = layout.loose.flatMap((path) => {
					if (came.has(hashOf(path))) {
						return []
					}
					const name = nameOf(path)
					const why = unfit(name, layout.others.get(path)?.size ?? 0)
					// in the words a page that shows it says it in, so it is named once
					return [
						why === undefined ? { what: path, why: "No page shows it." } : { what: name, why },
					]
				})
				return { items, next: null, left: [...left, ...loose] }
			}).pipe(
				Effect.mapError((error) => (error._tag === "SourceError" ? error : uploadError(error))),
			)
		return {
			// pages there have no author and no private parts: nothing to ask the person
			people: Effect.succeed([]),
			teams: Effect.succeed([]),
			page: (kind: Paged, after: string | null): Effect.Effect<SourcePage, SourceError> =>
				kind === "documents" ? documents(after) : Effect.succeed({ items: [], next: null }),
		}
	}
}
