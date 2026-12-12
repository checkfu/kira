import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import {
	documentsOf,
	idOf,
	MOST_COLUMNS,
	MOST_ROWS,
	rowsOf,
	tableOf,
} from "../src/WorkspaceExport.ts"
import { MOST_ENTRY, readZip } from "../src/Zip.ts"
import { zipOf } from "./zipOf.ts"

// A document workspace's export: the zip read by hand, and its pages as docs.

const ID = (n: number) => n.toString(16).padStart(32, "0")

const file = (path: string, words: string) => ({ path, bytes: new TextEncoder().encode(words) })
const words = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

describe("reading a zip", () => {
	it.effect("reads stored and deflated files, and a zip inside it as its own files", () =>
		Effect.gen(function* () {
			const inner = yield* Effect.promise(() => zipOf([file("part/b.md", "# B")]))
			const outer = yield* Effect.promise(() =>
				zipOf([file("a.md", "# A\n\nWords ".repeat(50)), { path: "Part-1.zip", bytes: inner }]),
			)
			const read = yield* readZip(outer)
			assert.deepStrictEqual(
				read.map((entry) => entry.path),
				["a.md", "part/b.md"],
			)
			assert.strictEqual(words(read[1]?.bytes ?? new Uint8Array()), "# B")
			const stored = yield* Effect.promise(() => zipOf([file("s.md", "plain")], true))
			assert.strictEqual(words((yield* readZip(stored))[0]?.bytes ?? new Uint8Array()), "plain")
		}),
	)

	it.effect("leaves behind links, and names that reach outside the export", () =>
		Effect.gen(function* () {
			const zip = yield* Effect.promise(() =>
				zipOf([
					file("ok.md", "kept"),
					{ ...file("link.md", "/etc/passwd"), mode: 0o12_0777 },
					{ ...file("plain.md", "kept too"), mode: 0o10_0644 },
					file("../up.md", "no"),
					file("a/../../up.md", "no"),
					file("/root.md", "no"),
					file("C:/drive.md", "no"),
					file(String.raw`C:\drive.md`, "no"),
				]),
			)
			assert.deepStrictEqual(
				(yield* readZip(zip)).map((entry) => entry.path),
				["ok.md", "plain.md"],
			)
		}),
	)

	it.effect("refuses a zip with more files than it may hold, in words", () =>
		Effect.gen(function* () {
			const zip = yield* Effect.promise(() =>
				zipOf(Array.from({ length: 4 }, (_, index) => file(`f${index}.md`, "x"))),
			)
			const refused = yield* Effect.flip(readZip(zip, { total: 1000, entries: 3 }))
			assert.strictEqual(refused.why, "That zip holds too many files.")
			const over = yield* Effect.flip(readZip(zip, { total: 2, entries: 10 }))
			assert.include(over.why, "too")
		}),
	)

	it.effect("refuses what isn't a zip, and a file that inflates past its bound", () =>
		Effect.gen(function* () {
			const notZip = yield* Effect.flip(
				readZip(new TextEncoder().encode("hello, not a zip at all")),
			)
			assert.strictEqual(notZip.why, "That file isn't a zip.")
			// a small file that says it is small, and inflates to more than any entry may
			const bomb = yield* Effect.promise(() =>
				zipOf([{ path: "big.md", bytes: new Uint8Array(MOST_ENTRY + 1) }]),
			)
			new DataView(bomb.buffer).setUint32(bomb.length - 22 - 46 - 6 + 24, 10, true)
			const refused = yield* Effect.flip(readZip(bomb))
			assert.include(refused.why, "too big")
		}),
	)
})

describe("an export's pages as docs", () => {
	it("nests pages as their folders are, parents first, titles from their headings", () => {
		const docs = documentsOf(
			[
				{
					path: `Export/Home ${ID(1)}/Child ${ID(2)}.md`,
					bytes: file("", "# Child page\n\nUnder home").bytes,
				},
				{ path: `Export/Home ${ID(1)}.md`, bytes: file("", "# Home\n\nTop words").bytes },
				{ path: "Export/Loose notes.md", bytes: file("", "No heading here").bytes },
				{ path: `Export/Home ${ID(1)}/picture.png`, bytes: new Uint8Array([1, 2]) },
			],
			100,
		)
		assert.deepStrictEqual(
			docs.map((doc) => [doc.id, doc.title, doc.content, doc.parentId]),
			[
				[ID(1), "Home", "Top words", null],
				[idOf("Export/Loose notes"), "Loose notes", "No heading here", null],
				[ID(2), "Child page", "Under home", ID(1)],
			],
		)
		assert.isTrue(docs.every((doc) => doc.creatorId === null && doc.createdAt === 100))
	})

	it("makes a table of rows a doc with the rows as a table, its pages under it", () => {
		const docs = documentsOf(
			[
				{ path: `Tasks ${ID(5)}.csv`, bytes: file("", "Name,Done\nOne,Yes\n").bytes },
				{
					path: `Tasks ${ID(5)}_all.csv`,
					bytes: file("", 'Name,Done\nOne,Yes\n"Two, with comma",No\n').bytes,
				},
				{ path: `Tasks ${ID(5)}/One ${ID(6)}.md`, bytes: file("", "# One\n\nDone: Yes").bytes },
			],
			1,
		)
		assert.deepStrictEqual(
			docs.map((doc) => [doc.title, doc.content, doc.parentId]),
			[
				["Tasks", "| Name | Done |\n| --- | --- |\n| One | Yes |\n| Two, with comma | No |", null],
				["One", "Done: Yes", ID(5)],
			],
		)
	})

	it("puts a page deeper than five levels under its fifth-level ancestor, saying where it was", () => {
		const path = (depth: number) =>
			Array.from({ length: depth }, (_, index) => `P${index + 1} ${ID(index + 1)}`).join("/")
		const docs = documentsOf(
			[1, 2, 3, 4, 5, 6].map((depth) => ({
				path: `${path(depth)}.md`,
				bytes: file("", `# P${depth}\n\nWords`).bytes,
			})),
			1,
		)
		const sixth = docs.find((doc) => doc.title === "P6")
		assert.strictEqual(sixth?.parentId, ID(4))
		assert.strictEqual(
			sixth?.content,
			`Moved up from under [P5](/doc/workspace:${ID(5)}).\n\nWords`,
		)
		assert.strictEqual(docs.find((doc) => doc.title === "P5")?.parentId, ID(4))
	})

	it("brings at most so many rows and fields of a table", () => {
		const wide = Array.from({ length: MOST_COLUMNS + 5 }, (_, index) => `c${index}`).join(",")
		const long = Array.from({ length: MOST_ROWS + 10 }, () => wide).join("\n")
		const rows = rowsOf(long)
		assert.strictEqual(rows.length, MOST_ROWS)
		assert.strictEqual(rows[0]?.length, MOST_COLUMNS)
	})

	it("reads CSV fields with quotes, and writes a table's bars safely", () => {
		assert.deepStrictEqual(rowsOf('a,"b ""c""",d\r\n1,2,3'), [
			["a", 'b "c"', "d"],
			["1", "2", "3"],
		])
		assert.strictEqual(tableOf([["x|y"], ["1\n2"]]), "| x\\|y |\n| --- |\n| 1 2 |")
	})
})
