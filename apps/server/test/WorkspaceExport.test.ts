import { assert, describe, it } from "@effect/vitest"
import { TrackerWritten } from "@kira/board/TrackerImport"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { TestClock } from "effect/testing"
import {
	idOf,
	MOST_COLUMNS,
	MOST_ROWS,
	MOST_STEP,
	rowsOf,
	tableIn,
	workspaceSource,
} from "../src/WorkspaceExport.ts"
import { inHand, listZip, MOST_ENTRY } from "../src/Zip.ts"
import { columnOf } from "../src/ColumnKinds.ts"
import type { SourcePage } from "../src/ImportJob.ts"
import { everyPage, uploadOf, zipOf } from "./zipOf.ts"

// A document workspace's export: the zip read by hand, and its pages as docs.

const ID = (n: number) => n.toString(16).padStart(32, "0")

const file = (path: string, words: string) => ({ path, bytes: new TextEncoder().encode(words) })
const words = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

type Files = Parameters<typeof zipOf>[0]
const zipped = (files: Files, stored = false) => Effect.promise(() => zipOf(files, stored))
/** Every file of a zip, each with its words. */
const everyFile = (zip: Uint8Array, budget?: { total: number; entries: number }) =>
	Effect.flatMap(
		listZip(inHand(zip), () => true, budget),
		Effect.forEach((each) => Effect.map(each.bytes, (bytes) => [each.path, words(bytes)])),
	)
const readDocs = Schema.decodeUnknownEffect(Schema.Array(TrackerWritten))
/** The test ZIP puts the CSV immediately after the first local entry. Count reads of its
 * payload separately from the directory that every step opens. */
const countedTable = (zip: Uint8Array) => {
	const first = new DataView(zip.buffer, zip.byteOffset)
	const csv = 30 + first.getUint16(26, true) + first.getUint32(18, true)
	const kept = inHand(zip)
	let reads = 0
	return {
		...uploadOf(zip).held,
		reads: () => reads,
		open: () =>
			Effect.succeed({
				size: kept.size,
				read: (at: number, length: number) => {
					if (at === csv) {
						reads += 1
					}
					return kept.read(at, length)
				},
			}),
	}
}
const step = (workspace: ReturnType<typeof workspaceSource>, after: string | null, key = "f1") =>
	workspace(key)?.page("documents", after) ?? Effect.die("no source")

/** The docs an import brings in from a zip of these files. */
const docsIn = (files: Files) =>
	Effect.gen(function* () {
		const { held } = uploadOf(yield* zipped(files))
		const read = yield* readDocs(
			(yield* everyPage(workspaceSource(held)("f1"), "documents")).flat(),
		)
		return read.flatMap((each) => ("_tag" in each ? [] : [each]))
	})

describe("reading a zip", () => {
	it.effect("reads stored and deflated files, and a zip inside it as its own files", () =>
		Effect.gen(function* () {
			const part = (name: string) => zipped([file(`${name}/1.md`, name), file(`${name}/2.md`, "2")])
			const long = "# A\n\nWords ".repeat(50)
			const outer = yield* zipped([
				file("a.md", long),
				{ path: "Part-1.zip", bytes: yield* part("b") },
				{ path: "Part-2.zip", bytes: yield* part("c") },
				{ path: "__MACOSX/._Part-2.zip", bytes: new Uint8Array([1]) },
			])
			const all = [
				["a.md", long],
				["b/1.md", "b"],
				["b/2.md", "2"],
				["c/1.md", "c"],
				["c/2.md", "2"],
			]
			assert.deepStrictEqual(yield* everyFile(outer), all)
			// in any order: one part is let go for another, and opened again when it is asked for
			const files = yield* listZip(inHand(outer), () => true)
			const back = yield* Effect.forEach(files.toReversed(), (each) => each.bytes)
			assert.deepStrictEqual(back.map(words), all.map(([, said]) => said).toReversed())
			const stored = yield* zipped([file("s.md", "plain")], true)
			assert.deepStrictEqual(yield* everyFile(stored), [["s.md", "plain"]])
			assert.deepStrictEqual(yield* everyFile(yield* zipped([])), [])
		}),
	)

	it.effect("checks deflated files against the directory only when their bytes are read", () =>
		Effect.gen(function* () {
			const zip = yield* zipped([file("a.md", "words")])
			const changed = yield* zipped([file("a.md", "cords")])
			assert.strictEqual(changed.length, zip.length)
			const directory = new DataView(zip.buffer).getUint32(zip.length - 22 + 16, true)
			zip.set(changed.subarray(0, directory))
			const inside = yield* zipped([{ path: "part.zip", bytes: zip }], true)
			const files = yield* listZip(inHand(inside), () => "carried")
			assert.lengthOf(files, 1)
			const failed = yield* Effect.flip(files[0]?.bytes ?? Effect.die("no file"))
			assert.include(failed.why, "damaged")
		}),
	)

	it.effect("leaves behind links, and names that reach outside the export", () =>
		Effect.gen(function* () {
			const zip = yield* zipped([
				file("ok.md", "kept"),
				{ ...file("link.md", "/etc/passwd"), mode: 0o12_0777 },
				{ ...file("plain.md", "kept too"), mode: 0o10_0644 },
				// permissions with no word of what kind of file it is, as some tools write them
				{ ...file("untold.md", "kept as well"), mode: 0o600 },
				file("../up.md", "no"),
				file("a/../../up.md", "no"),
				file("/root.md", "no"),
				file("C:/drive.md", "no"),
				file(String.raw`C:\drive.md`, "no"),
			])
			assert.deepStrictEqual(yield* everyFile(zip), [
				["ok.md", "kept"],
				["plain.md", "kept too"],
				["untold.md", "kept as well"],
			])
		}),
	)

	it.effect("refuses a zip with more files than it may hold, counting only those asked for", () =>
		Effect.gen(function* () {
			const zip = yield* zipped(Array.from({ length: 4 }, (_, index) => file(`f${index}.md`, "x")))
			const refused = yield* Effect.flip(everyFile(zip, { total: 1000, entries: 3 }))
			assert.strictEqual(refused.why, "That zip holds too many files.")
			const over = yield* Effect.flip(everyFile(zip, { total: 2, entries: 10 }))
			assert.strictEqual(over.why, "That zip unpacks to too much.")
			const one = yield* listZip(inHand(zip), (path) => path === "f2.md", { total: 1, entries: 1 })
			assert.strictEqual(one.length, 1)
		}),
	)

	it.effect(
		"refuses what isn't a zip, one cut short, and a file that inflates past its bound",
		() =>
			Effect.gen(function* () {
				const notZip = yield* Effect.flip(
					everyFile(new TextEncoder().encode("hello, not a zip at all")),
				)
				assert.strictEqual(notZip.why, "That file isn't a zip.")
				const whole = yield* zipped([file("a.md", "words"), file("b.md", "words")])
				const cut = yield* Effect.flip(everyFile(whole.slice(40)))
				assert.strictEqual(cut.why, "That zip is damaged.")
				// a small file that says it is small, and inflates to more than any entry may
				const bomb = yield* zipped([{ path: "big.md", bytes: new Uint8Array(MOST_ENTRY + 1) }])
				assert.include((yield* Effect.flip(everyFile(bomb))).why, "too big")
				new DataView(bomb.buffer).setUint32(bomb.length - 22 - 46 - 6 + 24, 10, true)
				assert.include((yield* Effect.flip(everyFile(bomb))).why, "too big")
			}),
	)
})

describe("an export's pages as docs", () => {
	it.effect("nests pages as their folders are, parents first, titles from their headings", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const docs = yield* docsIn([
				file(`Export/Home ${ID(1)}/Child ${ID(2)}.md`, "# Child page\n\nUnder home"),
				file(`Export/Home ${ID(1)}.md`, "# Home\n\nTop words"),
				file("Export/Loose notes.md", "No heading here"),
				{ path: `Export/Home ${ID(1)}/picture.png`, bytes: new Uint8Array([1, 2]) },
			])
			assert.deepStrictEqual(
				docs.map((doc) => [
					doc.id,
					doc.title,
					doc.content.replace(/\/api\/files\/\w+/u, "its file"),
					doc.parentId,
				]),
				[
					// a picture in its folder that it shows nowhere is under its words
					[ID(1), "Home", "Top words\n\n![picture.png](its file)", null],
					[idOf("Export/Loose notes"), "Loose notes", "No heading here", null],
					[ID(2), "Child page", "Under home", ID(1)],
				],
			)
			assert.isTrue(docs.every((doc) => doc.creatorId === null && doc.createdAt === 100))
		}),
	)

	// KIR-1112: a link from one page to another stayed the export's file path, and led nowhere
	it.effect("links a page to another of the export by its doc here; a file left behind stays", () =>
		Effect.gen(function* () {
			const docs = yield* docsIn([
				file(
					`Export/Plan ${ID(1)}.md`,
					`# Plan\n\nSee [Sub step](Plan%20${ID(1)}/Sub%20step%20${ID(2)}.md), [the sheet](Plan%20${ID(1)}/sheet.pdf) and [a site](https://x.test/a.md)`,
				),
				file(
					`Export/Plan ${ID(1)}/Sub step ${ID(2)}.md`,
					`# Sub step\n\nBack to [Plan](../Plan%20${ID(1)}.md)`,
				),
			])
			assert.deepStrictEqual(
				docs.map((doc) => doc.content),
				[
					`See [Sub step](/doc/workspace:${ID(2)}), [the sheet](Plan%20${ID(1)}/sheet.pdf) and [a site](https://x.test/a.md)`,
					`Back to [Plan](/doc/workspace:${ID(1)})`,
				],
			)
		}),
	)

	it.effect("leaves unmatched and escaped brackets alone before a deeply nested link", () =>
		Effect.gen(function* () {
			const before = [
				"[".repeat(10_000),
				"](Other.md)",
				String.raw`\[escaped](Other.md) [unfinished\](Other.md)`,
				"[bad](".repeat(10_000),
			].join("\n")
			const label = "[".repeat(10_000) + "read" + "]".repeat(10_000)
			const docs = yield* docsIn([
				file("Home.md", `# Home\n\n${before}\n]([read](Other.md))\n${label}(Other.md)`),
				file("Other.md", "# Other\n\nDetails"),
			])
			const other = docs.find((doc) => doc.title === "Other")
			const home = docs.find((doc) => doc.title === "Home")
			assert.isTrue(home?.content.startsWith(before))
			assert.isTrue(home?.content.includes(`]([read](/doc/workspace:${other?.id}))`))
			assert.isTrue(home?.content.endsWith(`${label}(/doc/workspace:${other?.id})`))
		}),
	)

	it.effect(
		"puts a page deeper than five levels under its fifth-level ancestor, saying where it was",
		() =>
			Effect.gen(function* () {
				const path = (depth: number) =>
					Array.from({ length: depth }, (_, index) => `P${index + 1} ${ID(index + 1)}`).join("/")
				const docs = yield* docsIn(
					[1, 2, 3, 4, 5, 6].map((depth) => file(`${path(depth)}.md`, `# P${depth}\n\nWords`)),
				)
				const sixth = docs.find((doc) => doc.title === "P6")
				assert.strictEqual(sixth?.parentId, ID(4))
				assert.strictEqual(
					sixth?.content,
					`Moved up from under [P5](/doc/workspace:${ID(5)}).\n\nWords`,
				)
				assert.strictEqual(docs.find((doc) => doc.title === "P5")?.parentId, ID(4))
			}),
	)

	it.effect("holds one step's pages at a time, of an export near the most it may be", () =>
		Effect.gen(function* () {
			// 90 MB of pages of 1 MB each, and a picture too large to be read, which never is
			const MB = 1024 * 1024
			const page = new Uint8Array(MB).fill(97)
			const zip = yield* zipped(
				[
					...Array.from({ length: 90 }, (_, index) => ({ path: `p${index}.md`, bytes: page })),
					{ path: "film.png", bytes: new Uint8Array(MOST_ENTRY + 1) },
				],
				true,
			)
			const { held, read } = uploadOf(zip)
			const source = workspaceSource(held)("f1")
			const first = yield* source?.page("documents", null) ?? Effect.die("no source")
			assert.strictEqual(first.items.length, MOST_STEP / MB)
			const step = read.reduce((sum, length) => sum + length, 0)
			assert.isBelow(step, MOST_STEP + MB, "a step reads its own pages and the directory")
			const pages = yield* everyPage(source, "documents")
			assert.strictEqual(pages.flat().length, 90)
			assert.isAtMost(Math.max(...pages.map((each) => each.length)), MOST_STEP / MB)
		}),
	)

	for (const stored of [true, false]) {
		it.effect(`reads a ${stored ? "stored" : "deflated"} table once across six callbacks`, () =>
			Effect.gen(function* () {
				yield* TestClock.setTime(100)
				const csv = ["Name,Amount", ...Array.from({ length: 2501 }, (_, i) => `Same,${i}`)].join(
					"\n",
				)
				const held = countedTable(
					yield* zipped(
						[
							file("Plan.md", `# Plan\n\n[last](Deals/Same%20${ID(1)}.md) [gone](missing.png)`),
							file("Deals.csv", csv),
							file(`Deals/Same ${ID(1)}.md`, "# Same\n\nAmount: 2500"),
						],
						stored,
					),
				)
				const workspace = workspaceSource(held)
				const pages: Array<SourcePage> = []
				let after: string | null = null
				do {
					const page: SourcePage = yield* step(workspace, after)
					pages.push(page)
					after = page.next
				} while (after !== null)
				assert.strictEqual(pages.length, 6)
				assert.strictEqual(held.reads(), 1)
				const all = yield* readDocs(pages.flatMap((page) => page.items))
				const rows = all.flatMap((item) => ("_tag" in item && item._tag === "Row" ? [item] : []))
				const expected = tableIn("Deals", csv)
				assert.deepStrictEqual(
					rows,
					expected.rows.map(({ id, name, cells }) => ({
						_tag: "Row",
						id,
						name,
						cells,
						tableId: idOf("Deals"),
						createdAt: 100,
					})),
				)
				assert.deepStrictEqual(
					all.flatMap((item) => ("_tag" in item ? [] : [item.content])),
					[`[last](/row/workspace:${rows.at(-1)?.id}) [gone](missing.png)`],
				)
				assert.deepStrictEqual(
					pages.flatMap((page) => page.left),
					[{ what: "missing.png", why: "A page links to it, and the export doesn't hold it." }],
				)
				// Completion releases the table. A cold restart and a retry at the same cursor agree.
				const cursor = pages[0]?.next ?? null
				assert.deepStrictEqual(yield* step(workspace, cursor), pages[1])
				assert.strictEqual(held.reads(), 2)
				assert.deepStrictEqual(yield* step(workspace, cursor), pages[1])
				assert.strictEqual(held.reads(), 2)
				assert.deepStrictEqual(yield* step(workspaceSource(held), cursor), pages[1])
				assert.strictEqual(held.reads(), 3)
			}),
		)
	}

	it.effect("checks the upload, its blob and its availability before reusing a table", () =>
		Effect.gen(function* () {
			const sheet = (name: string) =>
				zipped([file("Plan.md", "# Plan"), file("Deals.csv", "Name\n" + `${name}\n`.repeat(1501))])
			const first = countedTable(yield* sheet("First"))
			const second = countedTable(yield* sheet("Second"))
			let blob = "one"
			let available = true
			const workspace = workspaceSource({
				...first,
				blobOf: () => blob,
				open: (id) => (available ? (id === "one" ? first : second).open() : Effect.succeed(null)),
			})
			const { next } = yield* step(workspace, null)
			blob = "two"
			const page = yield* step(workspace, next)
			assert.deepStrictEqual(page, yield* step(workspaceSource(second), next))
			assert.strictEqual(second.reads(), 2)
			yield* step(workspace, next, "f2")
			assert.strictEqual(second.reads(), 3)
			available = false
			assert.isTrue((yield* Effect.flip(step(workspace, next, "f2"))).unusable)
			available = true
			yield* step(workspace, next, "f2")
			assert.strictEqual(second.reads(), 4)
		}),
	)

	it.effect("reads a table again when its text or cell count is too large to keep", () =>
		Effect.gen(function* () {
			for (const csv of [
				"Name\n" + `${"x".repeat(1100)}\n`.repeat(501),
				`${"Column,".repeat(40)}\n` + `${"x,".repeat(40)}\n`.repeat(501),
			]) {
				const held = countedTable(
					yield* zipped([file("Plan.md", "# Plan"), file("Deals.csv", csv)], true),
				)
				const workspace = workspaceSource(held)
				const { next } = yield* step(workspace, null)
				const page = yield* step(workspace, next)
				assert.strictEqual(held.reads(), 2)
				const items = yield* readDocs(page.items)
				assert.lengthOf(
					items.filter((item) => "_tag" in item && item._tag === "Row"),
					1,
				)
			}
		}),
	)

	it("keeps data past a short CSV header without inventing columns for empty trailing cells", () => {
		const table = tableIn("Deals", "Name,Column 3\nA,25,High,,\nB,37,Low,,Later,\nC,42")
		assert.deepStrictEqual(
			table.fields.map((field) => field.name),
			["Name", "Column 3", "Column 3 2", "Column 4", "Column 5"],
		)
		const values = table.rows.map((row) => table.fields.map((field) => row.cells[field.id] ?? null))
		assert.deepStrictEqual(values, [
			["A", 25, "High", null, null],
			["B", 37, "Low", null, "Later"],
			["C", 42, null, null, null],
		])
		assert.deepStrictEqual(table.left, [])
	})

	it("brings at most so many rows and fields of a table, and counts the rest", () => {
		const wide = Array.from({ length: MOST_COLUMNS + 5 }, (_, index) => `c${index}`).join(",")
		const { rows, rowsLeft, fieldsLeft } = rowsOf(
			[wide, ...Array.from({ length: MOST_ROWS + 10 }, () => "x")].join("\n"),
		)
		assert.deepStrictEqual(
			[rows.length, rows[0]?.length, rowsLeft, fieldsLeft],
			[MOST_ROWS + 1, MOST_COLUMNS, 10, 5],
		)
	})

	// a workspace does one thing at a time: each of these held it up for seconds or minutes a step
	it.effect("reads as many rows of one name as a table brings in, and deep folders, in time", () =>
		Effect.gen(function* () {
			const folders = "a/".repeat(20_000)
			const { held } = uploadOf(
				yield* zipped([
					file("Same.csv", `Name,A\n${",1\n".repeat(MOST_ROWS)}`),
					file(`Same/Untitled ${ID(1)}.md`, "# Untitled\n\nA: 1\n\nWords"),
					...[1, 2, 3, 4, 5].map((n) => file(`${folders}${n}.md`, "x")),
				]),
			)
			const from = performance.now()
			const { items } = yield* (
				workspaceSource(held)("f1")?.page("documents", null) ??
				Effect.die("that key opens no source")
			)
			assert.isBelow(performance.now() - from, 5000)
			assert.isAbove(items.length, 100)
		}),
	)

	it("reads CSV fields with quotes", () => {
		assert.deepStrictEqual(rowsOf('a,"b ""c""",d\r\n1,2,3').rows, [
			["a", 'b "c"', "d"],
			["1", "2", "3"],
		])
	})

	it("takes a column for more than text only when every value reads as that", () => {
		const kindOf = (...values: ReadonlyArray<string>) =>
			columnOf({ id: "c", name: "C" }, values, false).field.kind
		assert.deepStrictEqual(
			[
				kindOf("1", "-2.5", "3,000", ""),
				kindOf("1", "two"),
				kindOf("007", "12"),
				kindOf("12345678901234567890"),
				kindOf("1e16"),
				kindOf("Yes", "no", ""),
				kindOf("March 3, 2024", "2024-04-01"),
				// it says two days, one on each side of the sea
				kindOf("03/04/2024"),
				kindOf("February 30, 2024"),
				kindOf("Now", "Later", "Now", "Later"),
				kindOf("a, b", "a, b", "a, b"),
				kindOf("", ""),
			],
			[
				"number",
				"text",
				"text",
				"text",
				"text",
				"checkbox",
				"date",
				"text",
				"text",
				"choice",
				"text",
				"text",
			],
		)
	})
})
