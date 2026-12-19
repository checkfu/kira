import { DEPTH } from "@kira/board/Docs"
import type { Paged, TrackerDocument } from "@kira/board/TrackerImport"
import * as Clock from "effect/Clock"
import * as Schema from "effect/Schema"
import * as Effect from "effect/Effect"
import { SourceError } from "./ImportJob.ts"
import type { SourcePage, TrackerSource } from "./ImportJob.ts"
import { listZip } from "./Zip.ts"
import type { KeptBytes, ZipError, ZipFile } from "./Zip.ts"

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

/** A page's links to other pages of the export, each to that page's doc here; any other kept as written. */
const linkedHere = (content: string, stem: string, pages: ReadonlySet<string>) => {
	const folder = stem.split("/").slice(0, -1)
	return content.replaceAll(/\]\(([^()\s]+\.md)\)/giu, (link, target: string) => {
		if (/^[a-z][a-z0-9+.-]*:|^\/|^#/iu.test(target)) {
			return link
		}
		const path = resolved(folder, safeDecode(target))
		const page = path === undefined ? undefined : stemOf(path)
		return page !== undefined && pages.has(page) ? `](/doc/workspace:${idOf(page)})` : link
	})
}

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

/** A file that comes in: a page, or a table's rows. Everything else in an export stays behind. */
const comesIn = (path: string) => /\.(?:md|csv)$/iu.test(path)

/** A doc to come, as the export's paths alone place it: which files hold its words, and its parent. */
interface Placed<E> {
	readonly stem: string
	readonly page: ZipFile<E> | undefined
	readonly table: ZipFile<E> | undefined
	/** the doc it goes under */
	readonly parent: string | undefined
	/** where it was, for one too deep to go there */
	readonly was: string | undefined
}

/** The docs in an export, parents before their children, each naming its parent. Reads no file. */
const placed = <E>(files: ReadonlyArray<ZipFile<E>>): ReadonlyArray<Placed<E>> => {
	const pages = new Map<string, ZipFile<E>>()
	const tables = new Map<string, { readonly every: boolean; readonly file: ZipFile<E> }>()
	for (const file of files) {
		const path = file.path.replaceAll("\\", "/")
		const lower = path.toLowerCase()
		const stem = stemOf(path)
		if (lower.endsWith(".md")) {
			pages.set(stem, file)
			continue
		}
		// of a table's two files, the one with every row wins
		const every = lower.endsWith("_all.csv")
		if (every || tables.get(stem)?.every !== true) {
			tables.set(stem, { every, file })
		}
	}
	const stems = new Set([...pages.keys(), ...tables.keys()])
	/** The page a stem's folder belongs to: the nearest folder up that is a page here. */
	const parentOf = (stem: string): string | null => {
		const parts = stem.split("/")
		for (let depth = parts.length - 1; depth > 0; depth -= 1) {
			const above = parts.slice(0, depth).join("/")
			if (stems.has(above)) {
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
	return Array.from(stems, (stem) => ({ stem, chain: chainOf(stem) }))
		.toSorted((a, b) => a.chain.length - b.chain.length || a.stem.localeCompare(b.stem))
		.map(({ stem, chain }) => {
			// too deep: under the ancestor at the last level a doc may sit
			const deep = chain.length >= DEPTH
			return {
				stem,
				page: pages.get(stem),
				table: tables.get(stem)?.file,
				parent: deep ? chain[DEPTH - 2] : chain.at(-1),
				was: deep ? chain.at(-1) : undefined,
			}
		})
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

/** The docs one step brings in, from where `all` was left: so many, or so many bytes. */
const stepFrom = <E>(all: ReadonlyArray<Placed<E>>, from: number) => {
	const docs: Array<Placed<E>> = []
	let held = 0
	for (const doc of all.slice(from, from + PAGE)) {
		held += (doc.page?.size ?? 0) + (doc.table?.size ?? 0)
		if (docs.length > 0 && held > MOST_STEP) {
			break
		}
		docs.push(doc)
	}
	return docs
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

/** Why an upload was not read, in a person's words: for now, or for good. */
export const uploadError = (error: UploadUnread | ZipError) =>
	error._tag === "ZipError"
		? new SourceError({ why: error.why, unusable: true })
		: new SourceError({ why: "The upload couldn't be read." })

/** The files of the upload `key` that are `wanted`, listed again at each step: nothing is kept between. */
export const uploadedFiles = (held: HeldUpload, key: string, wanted: (path: string) => boolean) =>
	Effect.gen(function* () {
		const blob = held.blobOf(key)
		const kept = blob === undefined ? null : yield* Effect.mapError(held.open(blob), uploadError)
		return kept === null
			? yield* new SourceError({ why: "The upload is gone. Upload it again.", unusable: true })
			: yield* Effect.mapError(listZip(kept, wanted), uploadError)
	})

/** A source over an export the person uploaded; none unless the key is an upload's id. */
export const workspaceSource =
	(held: HeldUpload) =>
	(key: string): TrackerSource | undefined => {
		if (!FILE_ID.test(key)) {
			return undefined
		}
		const documents = (after: string | null): Effect.Effect<SourcePage, SourceError> =>
			Effect.gen(function* () {
				const all = placed(yield* uploadedFiles(held, key, comesIn))
				const byStem = new Map(all.map((doc) => [doc.stem, doc]))
				const pages = new Set(byStem.keys())
				// a page there keeps no time of its own: when it was read
				const at = yield* Clock.currentTimeMillis
				const from = Number(after ?? "0")
				const step = stepFrom(all, from)
				// the titles of pages that others were under, each read once a step
				const titles = new Map<string, string>()
				const items: Array<TrackerDocument> = []
				for (const { stem, page, table, parent, was } of step) {
					const { title, content } = yield* pageIn(stem, page)
					const rows = table === undefined ? "" : tableOf(rowsOf(text.decode(yield* table.bytes)))
					if (was !== undefined && !titles.has(was)) {
						titles.set(was, (yield* pageIn(was, byStem.get(was)?.page)).title)
					}
					const moved =
						was === undefined
							? ""
							: `Moved up from under [${linkText(titles.get(was) ?? "its page")}](/doc/workspace:${idOf(was)}).\n\n`
					items.push({
						id: idOf(stem),
						title,
						// a table's own page, if it has one, goes above its rows
						content: `${moved}${[linkedHere(content, stem, pages), rows].filter((part) => part !== "").join("\n\n")}`,
						createdAt: at,
						creatorId: null,
						projectId: null,
						issueId: null,
						teamId: null,
						parentId: parent === undefined ? null : idOf(parent),
					})
				}
				const next = from + step.length
				return { items, next: next < all.length ? String(next) : null }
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
