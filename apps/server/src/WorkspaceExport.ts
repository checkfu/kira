import { DEPTH } from "@kira/board/Docs"
import type { Paged, TrackerDocument } from "@kira/board/TrackerImport"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import { SourceError } from "./ImportJob.ts"
import type { SourcePage, TrackerSource } from "./ImportJob.ts"
import { readZip, safePath } from "./Zip.ts"
import type { ZipEntry } from "./Zip.ts"

// A document workspace's export, as docs: each Markdown page a doc, nested as its folders are,
// and each table of rows (a .csv) a doc holding the rows as a table, with each row's own page
// under it. A page sits under the page whose folder it is in. Five levels at most: a deeper
// page goes under its nearest ancestor at the fifth, and says where it was. Pages have no
// author, so their words come in as outside. What isn't a page or a table stays behind.

/** A page's id there: the 32-letter id its name ends with, or one made from its path. */
const ID_AT_END = / ([0-9a-f]{32})$/u

/** A stable short id for a path with no id of its own: two FNV-1a hashes, 16 hex letters. */
const hashOf = (text: string) => {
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
const stemOf = (path: string) => path.replace(/\.(md|csv)$/iu, "").replace(/_all$/u, "")

const nameOf = (stem: string) => stem.split("/").at(-1) ?? stem

/** An id here for a stem: its own id if its name ends with one. */
export const idOf = (stem: string) => ID_AT_END.exec(nameOf(stem))?.[1] ?? hashOf(stem)

/** Words safe inside a Markdown link's text: its brackets and marks escaped. */
const linkText = (words: string) => words.replaceAll(/[\\[\]()*_`<>]/gu, (mark) => `\\${mark}`)

/** A title from a name: without the id at its end. */
const titleOf = (stem: string) => nameOf(stem).replace(ID_AT_END, "").trim() || "Untitled"

const text = new TextDecoder("utf-8")

/** The most rows of a table that come in; the rest stay behind. */
export const MOST_ROWS = 5000
/** The most fields of a row that come in. */
export const MOST_COLUMNS = 100

/** The rows of a CSV file: fields split at commas, quoted fields kept whole, within the caps. */
export const rowsOf = (csv: string): ReadonlyArray<ReadonlyArray<string>> => {
	const rows: Array<Array<string>> = []
	let row: Array<string> = []
	let field = ""
	let quoted = false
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
			row.push(field)
			rows.push(row.slice(0, MOST_COLUMNS))
			row = []
			field = ""
			if (rows.length >= MOST_ROWS) {
				return rows
			}
		} else {
			field += char
		}
	}
	if (field !== "" || row.length > 0) {
		row.push(field)
		rows.push(row.slice(0, MOST_COLUMNS))
	}
	return rows
}

/** A cell as Markdown table text: one line, with its bars escaped. */
const cellOf = (value: string) =>
	value
		.replaceAll("\\", String.raw`\\`)
		.replaceAll("|", String.raw`\|`)
		.replaceAll(/\s+/gu, " ")
		.trim()

/** Rows as a Markdown table: the first row is its heading. */
export const tableOf = (rows: ReadonlyArray<ReadonlyArray<string>>) => {
	const [head, ...body] = rows
	if (head === undefined || head.length === 0) {
		return ""
	}
	const line = (cells: ReadonlyArray<string>) =>
		`| ${head.map((_, index) => cellOf(cells[index] ?? "")).join(" | ")} |`
	return [line(head), `| ${head.map(() => "---").join(" | ")} |`, ...body.map(line)].join("\n")
}

/** A page's title and words: a first line that is a heading is its title, not its words. */
const pageOf = (stem: string, markdown: string) => {
	const lines = markdown.replace(/^﻿/u, "").replaceAll("\r\n", "\n").split("\n")
	const first = lines[0]?.match(/^#\s+(.+)$/u)?.[1]
	return first === undefined
		? { title: titleOf(stem), content: lines.join("\n").trim() }
		: { title: first.trim(), content: lines.slice(1).join("\n").trim() }
}

interface Found {
	readonly stem: string
	readonly title: string
	readonly content: string
}

/**
 * The docs in an export, parents before their children, each naming its parent. `at` is when
 * the export was read: a page there keeps no time of its own.
 */
export const documentsOf = (
	entries: ReadonlyArray<ZipEntry>,
	at: number,
): ReadonlyArray<TrackerDocument> => {
	const pages = new Map<string, { readonly title: string; readonly content: string }>()
	const tables = new Map<string, { readonly every: boolean; readonly table: string }>()
	for (const entry of entries) {
		const path = entry.path.replaceAll("\\", "/")
		const lower = path.toLowerCase()
		if (!safePath(path) || path.split("/").some((part) => part.startsWith("__MACOSX"))) {
			continue
		}
		const stem = stemOf(path)
		if (lower.endsWith(".md")) {
			pages.set(stem, pageOf(stem, text.decode(entry.bytes)))
		} else if (lower.endsWith(".csv")) {
			// of a table's two files, the one with every row wins
			const every = lower.endsWith("_all.csv")
			if (!every && tables.get(stem)?.every === true) {
				continue
			}
			tables.set(stem, { every, table: tableOf(rowsOf(text.decode(entry.bytes))) })
		}
	}
	const found = new Map<string, Found>()
	for (const stem of new Set([...pages.keys(), ...tables.keys()])) {
		const page = pages.get(stem)
		const table = tables.get(stem)?.table ?? ""
		// a table's own page, if it has one, goes above its rows
		found.set(stem, {
			stem,
			title: page?.title ?? titleOf(stem),
			content: [page?.content ?? "", table].filter((part) => part !== "").join("\n\n"),
		})
	}
	/** The page a stem's folder belongs to: the nearest folder up that is a page here. */
	const parentOf = (stem: string): string | null => {
		const parts = stem.split("/")
		for (let depth = parts.length - 1; depth > 0; depth -= 1) {
			const above = parts.slice(0, depth).join("/")
			if (found.has(above)) {
				return above
			}
		}
		return null
	}
	const chainOf = (stem: string): ReadonlyArray<string> => {
		const chain: Array<string> = []
		for (let at: string | null = parentOf(stem); at !== null; at = parentOf(at)) {
			chain.unshift(at)
		}
		return chain
	}
	return [...found.values()]
		.map((page) => ({ page, chain: chainOf(page.stem) }))
		.toSorted((a, b) => a.chain.length - b.chain.length || a.page.stem.localeCompare(b.page.stem))
		.map(({ page, chain }): TrackerDocument => {
			const deep = chain.length >= DEPTH
			// too deep: under the ancestor at the last level a doc may sit, saying where it was
			const parent = deep ? chain[DEPTH - 2] : chain.at(-1)
			const was = chain.at(-1)
			const moved =
				deep && was !== undefined
					? `Moved up from under [${linkText(found.get(was)?.title ?? "its page")}](/doc/workspace:${idOf(was)}).\n\n`
					: ""
			return {
				id: idOf(page.stem),
				title: page.title,
				content: `${moved}${page.content}`,
				createdAt: at,
				creatorId: null,
				projectId: null,
				issueId: null,
				teamId: null,
				parentId: parent === undefined ? null : idOf(parent),
			}
		})
}

/** How many docs one step brings in. */
const PAGE = 100
/** An upload's id, as the files routes name it. */
const FILE_ID = /^[A-Za-z0-9_-]{1,64}$/u

/** The upload's bytes couldn't be read from where they are kept. */
export class UploadUnread extends Data.TaggedError("UploadUnread")<Record<never, never>> {}

/** What the source needs: where an open import's upload is kept, and its bytes from there. */
export interface HeldUpload {
	readonly blobOf: (file: string) => string | undefined
	readonly read: (blob: string) => Effect.Effect<Uint8Array | null, UploadUnread>
}

/**
 * The last export read, kept while its import runs: each step would otherwise read and unpack
 * the whole file again. One at a time; a step for another file reads that one.
 */
let lastRead: { readonly blob: string; readonly docs: ReadonlyArray<TrackerDocument> } | undefined

/** A source over an export the person uploaded; none unless the key is an upload's id. */
export const workspaceSource =
	(held: HeldUpload) =>
	(key: string): TrackerSource | undefined => {
		if (!FILE_ID.test(key)) {
			return undefined
		}
		const docs = Effect.gen(function* () {
			const blob = held.blobOf(key)
			if (blob === undefined) {
				return yield* new SourceError({
					why: "The upload is gone. Upload it again.",
					refused: true,
				})
			}
			if (lastRead?.blob === blob) {
				return lastRead.docs
			}
			const bytes = yield* Effect.mapError(
				held.read(blob),
				() => new SourceError({ why: "The upload couldn't be read." }),
			)
			if (bytes === null) {
				return yield* new SourceError({
					why: "The upload is gone. Upload it again.",
					refused: true,
				})
			}
			const entries = yield* Effect.mapError(
				readZip(bytes),
				(error) => new SourceError({ why: error.why, refused: true }),
			)
			const read = documentsOf(entries, yield* Clock.currentTimeMillis)
			lastRead = { blob, docs: read }
			return read
		})
		return {
			// pages there have no author and no private parts: nothing to ask the person
			people: Effect.succeed([]),
			teams: Effect.succeed([]),
			page: (kind: Paged, after: string | null): Effect.Effect<SourcePage, SourceError> =>
				kind === "documents"
					? Effect.map(docs, (all) => {
							const from = Number(after ?? "0")
							const next = from + PAGE
							return {
								items: all.slice(from, next),
								next: next < all.length ? String(next) : null,
							}
						})
					: Effect.succeed({ items: [], next: null }),
		}
	}
