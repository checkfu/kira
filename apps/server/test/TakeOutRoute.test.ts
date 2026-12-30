import { Buffer } from "node:buffer"
import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import {
	makeTrackerImport,
	TrackerDocument,
	TrackerRow,
	TrackerTable,
} from "@kira/board/TrackerImport"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { putOwnRows } from "../../../packages/board/test/ownRows.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { takeOutRoute } from "../src/TakeOutRoute.ts"
import { takeOut } from "../src/TakeOut.ts"
import type { Asked } from "../src/TakeOut.ts"
import { workspaceSource } from "../src/WorkspaceExport.ts"
import { inHand, listZip } from "../src/Zip.ts"
import { everyPage, uploadOf } from "./zipOf.ts"

// What a member's browser gets when it downloads the workspace as files other tools read.

const ADA = "ada@example.com"
const BEA = "bea@example.com"
const CAL = "cal@example.com"
const at = (by: string, time: number) => person(by, Date.UTC(2026, 11, 1) + time)

const workspace = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", at(ADA, 1))
	for (const [email, name] of [
		[BEA, "Bea"],
		[CAL, "Cal"],
	] as const) {
		board.people.invite(email, at(ADA, 1))
		board.people.join(email, name, at(email, 1))
	}
	const kept = new Map<string, Uint8Array>()
	const upload = (id: string, name: string, words: string, by: string) => {
		const bytes = new TextEncoder().encode(words)
		const digest = "0".repeat(64)
		const key = board.files.begin(
			{ id, name, kind: "text/plain", size: bytes.length, digest },
			`files/${id}`,
			at(by, 2),
		)
		kept.set(key, bytes)
		return id
	}
	const taken = (email: string | undefined, asked: Asked) =>
		Effect.map(
			Effect.provideService(
				takeOutRoute(
					board,
					{
						get: (key) =>
							Effect.sync(() => {
								const bytes = kept.get(key)
								return bytes === undefined ? null : { body: Stream.succeed(bytes) }
							}),
					},
					asked,
				),
				HttpServerRequest.HttpServerRequest,
				HttpServerRequest.fromWeb(
					new Request("https://kira.example/api/export", {
						headers: email === undefined ? {} : { [ACTOR_HEADER]: email },
					}),
				),
			),
			(answer) => HttpServerResponse.toWeb(answer),
		)
	const files = (email: string, asked: Asked) =>
		Effect.gen(function* () {
			const answer = yield* taken(email, asked)
			assert.strictEqual(answer.status, 200)
			const bytes = new Uint8Array(yield* Effect.promise(() => answer.arrayBuffer()))
			const read = new Map<string, string>()
			for (const file of yield* listZip(inHand(bytes), () => true)) {
				read.set(file.path, new TextDecoder().decode(yield* file.bytes))
			}
			return { bytes, read }
		})
	return { board, kept, upload, taken, files }
}
type Made = ReturnType<typeof workspace>

const doc = ({ board }: Made, id: string, title: string, text: string, home?: string) =>
	board.docs.create(
		{ id, title, text, ...(home === undefined ? {} : { home: `doc:${home}` }) },
		at(ADA, id === "again" ? 4 : 3),
		`k-${id}`,
	)

describe("the docs taken out", () => {
	it.effect("refuses an exported doc when a stored byte changes", () =>
		Effect.gen(function* () {
			const made = workspace()
			doc(made, "note", "Note", "Ship on Monday")
			const { bytes } = yield* made.files(ADA, "docs")
			const at = Buffer.from(bytes.buffer).indexOf("Monday")
			assert.isAtLeast(at, 0)
			bytes[at] = "S".charCodeAt(0)
			const source = workspaceSource(uploadOf(bytes).held)("up")
			const failed = yield* Effect.flip(everyPage(source, "documents"))
			assert.strictEqual(failed.unusable, true)
			assert.include(failed.why, "damaged")
		}),
	)

	it.effect("restores the whole body of every doc that fits on the board", () =>
		Effect.gen(function* () {
			const made = workspace()
			const bodies = new Map([
				["Code", "    one\n    two  \n"],
				["Spaces", "\n\tfirst\r\nlast  \n\n"],
				["Large", "x".repeat(519_995) + "FINAL"],
				["Boundary", "x".repeat(512 * 1024)],
				["Unicode", "x".repeat(511_999) + "🚀 end"],
			])
			for (const [title, text] of bodies) {
				doc(made, title, title, text)
			}
			const { bytes } = yield* made.files(ADA, "docs")
			const pages = yield* everyPage(workspaceSource(uploadOf(bytes).held)("up"), "documents")
			const { board } = workspace()
			board.imports.start("back", "workspace", at(ADA, 10))
			const tracker = makeTrackerImport(board, "back", 11)
			tracker.offer([], [])
			board.imports.confirm("back", {}, [], at(ADA, 12))
			for (const page of pages) {
				assert.deepStrictEqual(tracker.page("documents", page).left, [])
			}
			const docs = board.docs.list({})
			assert.lengthOf(docs, bodies.size)
			for (const { id, title } of docs) {
				const text = board.docs.get(id)?.text
				assert.strictEqual(text?.length, bodies.get(title)?.length, title)
				assert.strictEqual(text, bodies.get(title), title)
			}
		}),
	)

	it.effect("keeps sibling files and folders distinct on a normalizing filesystem", () =>
		Effect.gen(function* () {
			const made = workspace()
			const titles = ["Budget", "Budget.md", "Café", "Cafe\u0301", "🚀".repeat(74)]
			for (const [i, title] of titles.entries()) {
				doc(made, `parent${i}`, title, "Details")
				doc(made, `child${i}`, "Line item", `Item ${i}`, `parent${i}`)
			}
			for (const kind of ["docs", "everything"] as const) {
				const { bytes, read } = yield* made.files(ADA, kind)
				const paths = [...read.keys()].map((path) => path.toLowerCase().normalize())
				const files = new Set(paths)
				assert.strictEqual(files.size, paths.length)
				for (const path of paths) {
					const parts = path.split("/")
					for (const part of parts) {
						assert.isAtMost(new TextEncoder().encode(part).length, 255)
					}
					assert.isFalse(files.has(parts.slice(0, -1).join("/")))
				}
				if (kind === "docs") {
					const [pages] = yield* everyPage(workspaceSource(uploadOf(bytes).held)("up"), "documents")
					const back = yield* Schema.decodeUnknownEffect(Schema.Array(TrackerDocument))(pages)
					assert.lengthOf(back, titles.length * 2)
					for (const [i, title] of titles.entries()) {
						const child = back.find((page) => page.content === `Item ${i}`)
						assert.strictEqual(back.find((page) => page.id === child?.parentId)?.title, title)
					}
				}
			}
		}),
	)

	it.effect(
		"come back in as they were: their words, their nesting, their links to each other",
		() =>
			Effect.gen(function* () {
				const made = workspace()
				doc(made, "plan", "Plan: Q1/Q2", "Start with [the notes](/doc/notes).\n\n- one\n- two")
				doc(made, "notes", "Notes (old)", "Back to [the plan](/doc/plan).", "plan")
				doc(made, "again", "Plan: Q1/Q2", "Another of the same name.")
				const { bytes, read } = yield* made.files(ADA, "docs")
				assert.sameMembers(
					[...read.keys()],
					["Plan- Q1-Q2.md", "Plan- Q1-Q2/Notes (old).md", "Plan- Q1-Q2 2.md"],
				)
				const [pages] = yield* everyPage(workspaceSource(uploadOf(bytes).held)("up"), "documents")
				const back = yield* Schema.decodeUnknownEffect(Schema.Array(TrackerDocument))(pages)
				const [plan, notes] = [
					back.find(({ content }) => content.startsWith("Start")),
					back.find(({ title }) => title === "Notes (old)"),
				]
				assert.strictEqual(plan?.title, "Plan: Q1/Q2")
				assert.strictEqual(
					plan?.content,
					`Start with [the notes](/doc/workspace:${notes?.id}).\n\n- one\n- two`,
				)
				assert.strictEqual(notes?.content, `Back to [the plan](/doc/workspace:${plan?.id}).`)
				assert.strictEqual(notes?.parentId, plan?.id)
				assert.lengthOf(back, 3)
			}),
	)

	it.effect("keeps escaped brackets in links to a table through download and reimport", () =>
		Effect.gen(function* () {
			const made = workspace()
			const label = String.raw`[Q1 \] actuals USD]`
			doc(made, "index", "Index", `${label}(/table/actuals)`)
			made.board.tables.create({ id: "actuals", title: "Q1 ] actuals USD" }, at(ADA, 5), "table")
			const { bytes } = yield* made.files(ADA, "everything")
			const items = (yield* everyPage(
				workspaceSource(uploadOf(bytes).held)("up"),
				"documents",
			)).flat()
			const table = items
				.filter(Schema.is(TrackerTable))
				.find((item) => item.title === "Q1 ] actuals USD")
			assert.isDefined(table)
			assert.strictEqual(
				items.filter(Schema.is(TrackerDocument)).find((item) => item.title === "Index")?.content,
				`${label}(/table/workspace:${table?.id})`,
			)
		}),
	)

	it.effect("keeps a link to a heading through download and reimport", () =>
		Effect.gen(function* () {
			const made = workspace()
			doc(made, "target", "Plan #2", "## Details")
			doc(
				made,
				"index",
				"Index",
				"[Plan](/doc/target#details) [Here](#here) [Away](https://example.org/x.md#away)",
			)
			const { bytes, read } = yield* made.files(ADA, "docs")
			assert.include(read.get("Index.md") ?? "", "[Plan](Plan%20%232.md#details)")
			const [pages] = yield* everyPage(workspaceSource(uploadOf(bytes).held)("up"), "documents")
			const back = yield* Schema.decodeUnknownEffect(Schema.Array(TrackerDocument))(pages)
			const target = back.find((item) => item.title === "Plan #2")
			assert.strictEqual(
				back.find((item) => item.title === "Index")?.content,
				`[Plan](/doc/workspace:${target?.id}#details) [Here](#here) [Away](https://example.org/x.md#away)`,
			)
		}),
	)

	it.effect(
		"keeps Markdown and CSV attachments as files even alongside documents named Files",
		() =>
			Effect.gen(function* () {
				const made = workspace()
				const notes = made.upload("notes", "notes.md", "# Notes", ADA)
				const sheet = made.upload("sheet", "rows.csv", "Name\nOne", ADA)
				doc(made, "d", "Downloads", `[Notes](/api/files/${notes}) [Rows](/api/files/${sheet})`)
				doc(made, "files", "Files", "Separate page")
				doc(made, "child", "Child", "Still a page", "files")
				for (const id of [notes, sheet]) {
					made.board.files.attach(id, "doc", "d", at(ADA, 4), `k-${id}`)
				}
				const { bytes, read } = yield* made.files(ADA, "docs")
				assert.strictEqual(read.get("Files/notes.md"), "# Notes")
				assert.strictEqual(read.get("Files/rows.csv"), "Name\nOne")
				const upload = uploadOf(bytes)
				const items = (yield* everyPage(workspaceSource(upload.held)("up"), "documents")).flat()
				assert.lengthOf(upload.carried, 2)
				const pages = yield* Schema.decodeUnknownEffect(Schema.Array(TrackerDocument))(items)
				assert.sameMembers(
					pages.map((page) => page.title),
					["Downloads", "Files", "Child"],
				)
				assert.strictEqual(pages.find((page) => page.title === "Files")?.content, "Separate page")
				assert.strictEqual(
					pages.find((page) => page.title === "Downloads")?.content,
					`[Notes](/api/files/${upload.carried[0]}) [Rows](/api/files/${upload.carried[1]})`,
				)
			}),
	)

	it.effect("have the files they name beside them, and say which could not be found", () =>
		Effect.gen(function* () {
			const made = workspace()
			const here = made.upload("file_here", "a (1).txt", "its bytes", ADA)
			const gone = made.upload("file_gone", "b.txt", "lost", ADA)
			doc(made, "d", "Doc", `[one](/api/files/${here}) [two](/api/files/${gone})`)
			for (const id of [here, gone]) {
				made.board.files.attach(id, "doc", "d", at(ADA, 4), `k-${id}`)
			}
			made.kept.delete("files/file_gone")
			const { read } = yield* made.files(ADA, "docs")
			assert.include(read.get("Doc.md"), "[one](Files/a%20%281%29.txt) [two](Files/b.txt)")
			assert.strictEqual(read.get("Files/a (1).txt"), "its bytes")
			assert.isFalse(read.has("Files/b.txt"))
			assert.strictEqual(read.get("Missing files.txt"), "Files/b.txt\n")
		}),
	)
})

describe("the whole workspace taken out", () => {
	it.effect("keeps a row page's picture and file with nested brackets in their labels", () =>
		Effect.gen(function* () {
			const made = workspace()
			const { board } = made
			board.tables.create({ id: "t", title: "Offers" }, at(ADA, 5), "k-t")
			board.tables.addField("t", { id: "name", name: "Name", kind: "text" }, at(ADA, 5), "k-n")
			board.tables.addRow({ id: "r", table: "t", cells: { name: "Coffee" } }, at(ADA, 6), "k-r")
			const photo = made.upload("photo", "new.png", "picture", ADA)
			const report = made.upload("report", "report.pdf", "report", ADA)
			const notes = (image: string, pdf: string) =>
				`![New [draft]](/api/files/${image}) [Report [Jan]](/api/files/${pdf}#page=2)`
			board.docs.create(
				{ id: "d", title: "Notes", home: "row:r", text: notes(photo, report) },
				at(ADA, 7),
				"k-d",
			)
			for (const id of [photo, report]) {
				board.files.attach(id, "doc", "d", at(ADA, 8), `k-${id}`)
			}

			const { bytes, read } = yield* made.files(ADA, "everything")
			assert.strictEqual(read.get("Files/new.png"), "picture")
			assert.strictEqual(read.get("Files/report.pdf"), "report")
			const upload = uploadOf(bytes)
			const items = (yield* everyPage(workspaceSource(upload.held)("up"), "documents")).flat()
			const page = items.filter(Schema.is(TrackerDocument)).find((item) => item.title === "Notes")
			const row = items.filter(Schema.is(TrackerRow)).find((item) => item.name === "Coffee")
			assert.isDefined(row)
			assert.deepStrictEqual(page?.rowIds, [row.id])
			assert.deepStrictEqual(
				page?.files?.map(({ name }) => name),
				["new.png", "report.pdf"],
			)
			assert.lengthOf(upload.carried, 2)
			assert.strictEqual(page?.content, notes(upload.carried[0] ?? "", upload.carried[1] ?? ""))
		}),
	)

	it.effect("keeps docs and tables whose names differ only by _all, with links to each", () =>
		Effect.gen(function* () {
			const made = workspace()
			doc(made, "p", "Plan", "[next](/doc/q) [all](/table/b)")
			doc(made, "q", "Plan_all", "[first](/doc/p) [some](/table/a)")
			for (const [id, title] of [
				["a", "Tasks"],
				["b", "Tasks_all"],
			] as const) {
				made.board.tables.create({ id, title }, at(ADA, 5), `k-${id}`)
			}
			const { bytes } = yield* made.files(ADA, "everything")
			const items = (yield* everyPage(
				workspaceSource(uploadOf(bytes).held)("up"),
				"documents",
			)).flat()
			const pages = items.filter(Schema.is(TrackerDocument))
			const tables = items.filter(Schema.is(TrackerTable))
			assert.sameMembers(
				pages.map(({ title }) => title),
				["Plan", "Plan_all"],
			)
			assert.sameMembers(
				tables.map(({ title }) => title),
				["Issues", "Tasks", "Tasks_all"],
			)
			const page = (title: string) => pages.find((each) => each.title === title)
			const table = (title: string) => tables.find((each) => each.title === title)
			assert.strictEqual(
				page("Plan")?.content,
				`[next](/doc/workspace:${page("Plan_all")?.id}) [all](/table/workspace:${table("Tasks_all")?.id})`,
			)
			assert.strictEqual(
				page("Plan_all")?.content,
				`[first](/doc/workspace:${page("Plan")?.id}) [some](/table/workspace:${table("Tasks")?.id})`,
			)
		}),
	)

	it.effect("keeps a channel attachment's name literal in its Markdown link", () =>
		Effect.gen(function* () {
			const made = workspace()
			const { board } = made
			board.channels.create({ id: "c", title: "general" }, at(ADA, 5), "k-c")
			board.messages.post(
				{ id: "msg", homeType: "channel", home: "c", body: "Read this" },
				at(ADA, 6),
				"k-m",
			)
			const name = "[Draft] _report_.txt"
			const file = made.upload("file_report", name, "Report", ADA)
			board.files.attach(file, "message", "msg", at(ADA, 7), "k-f")
			const { read } = yield* made.files(ADA, "everything")
			assert.strictEqual(read.get(`Files/${name}`), "Report")
			assert.include(
				read.get("Channels/general.md"),
				String.raw`[\[Draft\] \_report\_.txt](../Files/%5BDraft%5D%20_report_.txt)`,
			)
		}),
	)

	it.effect("has issues and tables as sheets, and each channel with its replies in order", () =>
		Effect.gen(function* () {
			const made = workspace()
			const { board } = made
			for (let n = 0; n < 205; n += 1) {
				board.issues.file({ id: `i${n}`, title: `Issue ${n}` }, at(ADA, 5), `k-i${n}`)
			}
			board.tables.create({ id: "t", title: "Leads" }, at(ADA, 5), "k-t")
			board.tables.addField("t", { id: "name", name: "Name", kind: "text" }, at(ADA, 5), "k-n")
			board.tables.addRow({ id: "r", table: "t", cells: { name: "=1+1" } }, at(ADA, 6), "k-r")
			board.channels.create({ id: "c", title: "general" }, at(ADA, 5), "k-c")
			const say = (id: string, body: string, by: string, time: number, parent?: string) =>
				board.messages.post(
					{ id, homeType: "channel", home: "c", body, ...(parent === undefined ? {} : { parent }) },
					at(by, time),
					`k-${id}`,
				)
			for (let n = 0; n < 120; n += 1) {
				say(`m${n}`, `line ${n}.`, ADA, 100 + n)
			}
			say("re", "an answer", BEA, 900, "m3")
			const { read } = yield* made.files(ADA, "everything")
			assert.lengthOf((read.get("Issues.csv") ?? "").trim().split("\r\n"), 206)
			assert.include(read.get("Tables/Leads.csv"), "Name\r\n'=1+1")
			const channel = read.get("Channels/general.md") ?? ""
			const order = [...channel.matchAll(/line (\d+)\./gu)].map(([, n]) => Number(n))
			assert.sameMembers(
				order,
				Array.from({ length: 120 }, (_, n) => n),
			)
			assert.match(channel, /line 3\.\n\n### Bea, 2026-12-01 00:00 UTC\n\nan answer/u)
			assert.isTrue(channel.startsWith("# general\n"))
			// its lines come in the order they were said, a page of them after another
			const others = order.filter((n) => n !== 3)
			assert.deepStrictEqual(
				others,
				others.toSorted((a, b) => a - b),
			)
		}),
	)

	it.effect(
		"has the docs on a table's rows, each in its row's folder, and reads them back there",
		() =>
			Effect.gen(function* () {
				const made = workspace()
				const { board } = made
				board.tables.create({ id: "t", title: "Leads" }, at(ADA, 5), "k-t")
				board.tables.addField("t", { id: "name", name: "Name", kind: "text" }, at(ADA, 5), "k-n")
				for (const [id, name] of [
					["r1", "Acme"],
					["r2", "Acme"],
					["r3", "=A/B"],
					["r4", "None"],
				] as const) {
					board.tables.addRow({ id, table: "t", cells: { name } }, at(ADA, 6), `k-${id}`)
				}
				const onRow = (id: string, title: string, text: string, home: string) =>
					board.docs.create({ id, title, text, home }, at(ADA, 7), `k-${id}`)
				onRow("call", "Call", "With [the terms](/doc/terms).", "row:r1")
				onRow("empty", "Next", "", "row:r1")
				onRow("under", "More", "Under it.", "doc:call")
				onRow("terms", "Terms", "Name: Acme\n\nFrom [the call](/doc/call).", "row:r2")
				onRow("odd", "Odd", "Odd one.", "row:r3")
				doc(made, "tables", "Tables", "See [the call](/doc/call).")

				const { bytes, read } = yield* made.files(ADA, "everything")
				const rowDocs = [
					"Tables/Leads/Acme/Call.md",
					"Tables/Leads/Acme/Next.md",
					"Tables/Leads/Acme/Call/More.md",
					"Tables/Leads/Acme 2/Terms.md",
					"Tables/Leads/=A-B/Odd.md",
				]
				assert.sameMembers(
					[...read.keys()],
					["Docs/Tables.md", "Issues.csv", "Tables/Leads.csv", ...rowDocs],
				)
				assert.include(read.get("Docs/Tables.md"), "[the call](../Tables/Leads/Acme/Call.md)")

				const items = (yield* everyPage(
					workspaceSource(uploadOf(bytes).held)("up"),
					"documents",
				)).flat()
				const back = items.filter(Schema.is(TrackerDocument))
				const rowsBack = items.filter(Schema.is(TrackerRow))
				const named = (title: string) => back.find((each) => each.title === title)
				const leads = rowsBack.filter(({ name }) => name !== "Untitled")
				assert.deepStrictEqual(
					["Call", "Next", "Terms", "Odd", "More", "Tables"].map((title) => [
						title,
						(named(title)?.rowIds ?? []).map((id) => leads.findIndex((row) => row.id === id)),
					]),
					[
						["Call", [0]],
						["Next", [0]],
						["Terms", [1]],
						["Odd", [2]],
						["More", []],
						["Tables", []],
					],
				)
				assert.strictEqual(named("More")?.parentId, named("Call")?.id)
				assert.strictEqual(
					named("Terms")?.content,
					`Name: Acme\n\nFrom [the call](/doc/workspace:${named("Call")?.id}).`,
				)

				// the docs alone: the same folders, and no doc of theirs takes the rows' for its own
				const docs = yield* made.files(ADA, "docs")
				assert.sameMembers([...docs.read.keys()], ["Tables 2.md", ...rowDocs])
			}),
	)

	it.effect(
		"has only what its reader may read: never others' direct conversations, nor their files",
		() =>
			Effect.gen(function* () {
				const made = workspace()
				const { board } = made
				const direct = board.channels.start({ id: "dm", with: [BEA] }, at(ADA, 5), "k-dm")
				board.messages.post(
					{ id: "secret", homeType: "channel", home: direct.id, body: "between us" },
					at(ADA, 6),
					"k-s",
				)
				const file = made.upload("file_dm", "ours.txt", "ours alone", ADA)
				board.files.attach(file, "message", "secret", at(ADA, 7), "k-f")
				// even where a doc names it
				doc(made, "d", "Doc", `[it](/api/files/${file})`)
				const theirs = yield* made.files(CAL, "everything")
				const text = new TextDecoder().decode(theirs.bytes)
				assert.notInclude(text, "between us")
				assert.notInclude(text, "ours alone")
				assert.include(theirs.read.get("Docs/Doc.md"), `[it](/api/files/${file})`)
				const own = yield* made.files(BEA, "everything")
				assert.include(own.read.get("Direct conversations/Ada, Bea.md"), "between us")
				assert.strictEqual(own.read.get("Files/ours.txt"), "ours alone")
			}),
	)

	it.effect("names nothing that could be written outside the folder it is opened in", () =>
		Effect.gen(function* () {
			const made = workspace()
			const names = [
				"..",
				"../../etc/passwd",
				"/root",
				String.raw`C:\x`,
				String.raw`..\..\x`,
				".",
				"a/../../b",
				"\u0000..",
			]
			for (const [index, name] of names.entries()) {
				const file = made.upload(`file_${index}`, name, "x", ADA)
				doc(made, `d${index}`, name, `[it](/api/files/${file})`)
				doc(made, `in${index}`, name, "", `d${index}`)
			}
			made.board.tables.create({ id: "t", title: "../t" }, at(ADA, 3), "k-t")
			const { read } = yield* made.files(ADA, "everything")
			assert.isAbove(read.size, 3 * names.length)
			for (const path of read.keys()) {
				assert.notMatch(path, /[\\:\p{Cc}]/u)
				for (const part of path.split("/")) {
					assert.notInclude(["", ".", ".."], part, path)
				}
			}
		}),
	)

	it.effect("is refused to a stranger and to anyone signed out", () =>
		Effect.gen(function* () {
			const made = workspace()
			assert.strictEqual((yield* made.taken(undefined, "everything")).status, 401)
			assert.strictEqual((yield* made.taken("new@example.com", "docs")).status, 403)
		}),
	)
})

describe("what is one person's own", () => {
	it("is in nobody else's: they take out the same with it there and without", () => {
		const sql = memory()
		const board = makeBoard(sql)
		const bot = `agent_${"a".repeat(32)}`
		board.people.join(ADA, "Ada", at(ADA, 1))
		board.people.invite(BEA, at(ADA, 1))
		board.people.join(BEA, "Bea", at(BEA, 1))
		board.hosted.make({ id: bot, name: "Max", emoji: "M", instructions: "" }, at(ADA, 2), null)
		board.docs.create({ id: "plan", title: "Plan", text: "Start" }, at(ADA, 3), "k")
		const taken = () =>
			Array.from(takeOut(board, at(BEA, 9), "everything"), (each) => [
				each.path,
				"words" in each ? [...each.words()].join("") : each.blob,
			])
		const before = taken()
		assert.isNotEmpty(before)
		putOwnRows(sql, { person: ADA, bot }, ["hosted_bots"])
		assert.deepStrictEqual(taken(), before)
	})
})
