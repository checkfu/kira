import { Refused } from "@kira/board/Refused"
import { readKey } from "@kira/board/GitHubKey"
import type { Import } from "@kira/board/Imports"
import { Effect, Layer, Redacted, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ImportTracker } from "../src/ImportTracker.ts"
import { Import as ImportSection } from "../src/settings/Import.ts"
import { ConfirmImport, GetMe, ImportsOf, StartExportImport, StartImport } from "../src/Kira.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { LEFT_NAMED } from "@kira/board/Imports"
import { person } from "@kira/board/Values"
import { BEA, StageMessage, world } from "./world.ts"

// The Import section's start, for GitHub's issues: what the screen sends to start one.

const TheImport = Html.component({
	name: "TheImport",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () => ImportTracker(h, { key: "import" }),
		}),
})

/** Settings' Import section whole: every way in it offers. */
const TheSection = Html.component({
	name: "TheSection",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () => ImportSection(h),
		}),
})

describe("Settings' Import section", () => {
	// KIR-1106: it asked for a kira export, a file nothing in kira makes, and refused kira's backup
	it("offers no kira export, only what a person can bring", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheSection, {})
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("radio", { name: "Docs (.zip)" })).toExist()
			yield* page.expect(Locator.text("kira export")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("while kira's imports are not read", () => {
	const reading = (read: Effect.Effect<never, Refused>) => async (words: string) => {
		const { layer } = world()
		const imports = ImportsOf.toLayer(Effect.succeed(() => read))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheImport, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text(words)).toExist()
			// one may be running: nothing here offers to start another
			yield* page.expect(HtmlLocator.role("button", { name: "Start" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("radio", { name: "Docs (.zip)" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, imports)), Effect.runPromise)
	}

	it("offers no start until it is known that none is running", () =>
		reading(Effect.never)("Loading…"))

	it("says who can import to someone who can't, and nothing of trying again", async () => {
		const only = "Only an admin can do that. Ask Ada."
		await reading(Effect.fail(new Refused({ tag: "NotYours", message: only })))(only)
	})

	it("says so when they could not be read", () =>
		reading(
			Effect.fail(new Refused({ tag: "Unavailable", message: "The workspace did not answer." })),
		)("Couldn't load the imports"))
})

describe("starting an import from GitHub", () => {
	it("sends the repositories, and the token only when one is given; the token leaves the page", async () => {
		const { layer } = world()
		const started: Array<{
			readonly key: Redacted.Redacted<string>
			readonly source?: string | undefined
			readonly project?: string | undefined
		}> = []
		const starts = StartImport.toLayer(
			Effect.succeed((args) =>
				Effect.sync(() => {
					started.push(args)
					return { error: null }
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheImport, {})
			const start = HtmlLocator.role("button", { name: "Start" })
			// nothing named yet: nothing to start
			yield* page.expect(start).toHaveAttribute("disabled", "")
			yield* page.type(HtmlLocator.label("Repositories"), "acme/app, acme/site")
			yield* page.type(HtmlLocator.label("Token, for a private repository"), "fake-token-1")
			yield* page.click(start)
			assert.strictEqual(started.length, 1)
			assert.strictEqual(started[0]?.source, "github")
			assert.isUndefined(started[0]?.project)
			assert.deepStrictEqual(readKey(Redacted.value(started[0]?.key ?? Redacted.make(""))), {
				repos: ["acme/app", "acme/site"],
				token: "fake-token-1",
			})
			yield* page.expect(HtmlLocator.label("Token, for a private repository")).toHaveValue("")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, starts)), Effect.runPromise)
	})

	it("sends the project picked, and says milestones are left out with none", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p_app", title: "The app" }, person(BEA, 2), "p-app")
		})
		const started: Array<string | undefined> = []
		const starts = StartImport.toLayer(
			Effect.succeed(({ project }) =>
				Effect.sync(() => {
					started.push(project)
					return { error: null }
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheImport, {})
			yield* TestHost.settle
			yield* page.type(HtmlLocator.label("Repositories"), "acme/app")
			yield* page.expect(Locator.text("they are left out")).toExist()
			yield* page.change(HtmlLocator.label("Project"), { value: "p_app" })
			yield* page.expect(Locator.text("they are left out")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Start" }))
			assert.deepStrictEqual(started, ["p_app"])
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, starts)), Effect.runPromise)
	})

	it("sends a docs export as the person picks it, saying what becomes of its tables and pictures", async () => {
		const { layer } = world()
		const sent: Array<string> = []
		const exports = StartExportImport.toLayer(
			Effect.succeed(({ file }) =>
				Effect.sync(() => {
					sent.push(file.name)
					return { error: null }
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheImport, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Docs (.zip)" }))
			yield* page.expect(Locator.text("each table of rows as a table")).toExist()
			// no key to paste for this one
			yield* page.expect(HtmlLocator.label("API key")).toBeAbsent()
			yield* page.change(HtmlLocator.label("Docs export"), {
				files: [
					new File([new Uint8Array([80, 75, 5, 6])], "export.zip", { type: "application/zip" }),
				],
			})
			yield* TestHost.settle
			assert.deepStrictEqual(sent, ["export.zip"])
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, exports)), Effect.runPromise)
	})

	it("sends a chat export as a chat import, saying private channels come only if turned on", async () => {
		const { layer } = world()
		const sent: Array<string | undefined> = []
		const exports = StartExportImport.toLayer(
			Effect.succeed(({ source }) =>
				Effect.sync(() => {
					sent.push(source)
					return { error: null }
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheImport, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Chat (.zip)" }))
			yield* page
				.expect(
					Locator.text("Private channels and direct messages come in only if you turn them on."),
				)
				.toExist()
			yield* page.change(HtmlLocator.label("Chat export"), {
				files: [
					new File([new Uint8Array([80, 75, 5, 6])], "chat.zip", { type: "application/zip" }),
				],
			})
			yield* TestHost.settle
			assert.deepStrictEqual(sent, ["chat"])
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, exports)), Effect.runPromise)
	})
})

describe("the sources", () => {
	for (const tracker of [false, true]) {
		it(`are one short word each, a tracker ${tracker ? "with them where one is set" : "left out where none is set"}`, async () => {
			const { layer } = world()
			const me = GetMe.toLayer(
				Effect.succeed(() => Effect.succeed({ email: BEA, name: "Bea", prefix: "KIR", tracker })),
			)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheImport, {})
				yield* TestHost.settle
				yield* page.expect(HtmlLocator.role("heading", { name: "From another app" })).toExist()
				for (const name of ["GitHub", "Docs (.zip)", "Chat (.zip)"]) {
					yield* page.expect(HtmlLocator.role("radio", { name })).toExist()
				}
				const offered = page.expect(HtmlLocator.role("radio", { name: "Tracker" }))
				yield* tracker ? offered.toExist() : offered.toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, me)), Effect.runPromise)
		})
	}
})

describe("an import whose source is not answering", () => {
	it("says so while the job waits to try again, and not once the source answers", async () => {
		const WHY = "GitHub couldn't be read. kira will try again shortly."
		const { board, layer } = world((board) => {
			board.imports.start("import1", "github", person(BEA, 5))
			board.imports.waiting("import1", WHY)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheImport, {})
			yield* page.expect(Locator.text(WHY)).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Stop" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		board.imports.waiting("import1", null)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheImport, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Stop" })).toExist()
			yield* page.expect(Locator.text(WHY)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a past import", () => {
	it("links to what it brought in, where it can be undone", async () => {
		const { layer } = world((board) => {
			board.imports.start("import1", "github", person(BEA, 5))
			board.imports.confirm("import1", {}, [], person(BEA, 6))
			board.imports.progress("import1", 3, 3)
			board.imports.finish("import1", { counts: { issues: 3 } }, 7)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheImport, {})
			yield* page.expect(HtmlLocator.role("link", { name: "What it brought in" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("names what stayed behind and why, and counts what it doesn't name", async () => {
		const { layer } = world((board) => {
			board.imports.start("import1", "workspace", person(BEA, 5))
			board.imports.confirm("import1", {}, [], person(BEA, 6))
			board.imports.leave(
				"import1",
				Array.from({ length: LEFT_NAMED + 3 }, (_, at) => ({
					what: `film ${at}.mov`,
					why: "It is over 20 MB.",
				})),
			)
			board.imports.finish("import1", { counts: { tables: 1, files: 2 } }, 7)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheImport, {})
			yield* page.expect(Locator.text("Brought in 1 table, 2 files")).toExist()
			yield* page.expect(Locator.text(`Left behind: ${LEFT_NAMED + 3}`)).toExist()
			yield* page.expect(Locator.text("film 0.mov: It is over 20 MB.")).toExist()
			yield* page.expect(Locator.text("and 3 more")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// KIR-1119: it read "Brought in 1 channels, 3 messages"
	it("says what it brought in, one of a kind in its one", async () => {
		const { layer } = world((board) => {
			board.imports.start("import1", "chat", person(BEA, 5))
			board.imports.confirm("import1", {}, [], person(BEA, 6))
			board.imports.progress("import1", 4, 4)
			board.imports.finish(
				"import1",
				{ counts: { rows: 1, channels: 1, messages: 3, documents: 0 } },
				7,
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheImport, {})
			yield* page.expect(Locator.text("Brought in 1 row, 1 channel, 3 messages")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

/** An import as the board answers it, in a state. */
const importIn = (state: Import["state"]): Import => ({
	id: "import_a",
	source: "tracker",
	by: BEA,
	state,
	done: 3,
	total: 10,
	offered: { people: [], private: [] },
	people: {},
	ticked: [],
	counts: state === "done" ? { issues: 3 } : {},
	why: null,
	target: null,
	left: [],
	leftInAll: 0,
	startedAt: 1,
	endedAt: state === "done" ? 2 : null,
})

describe("an import on its way", () => {
	it("is read again every three seconds, through a read that failed and never in a hidden tab, until it has ended", async () => {
		const { layer } = world()
		let reads = 0
		let state: Import["state"] = "running"
		const imports = ImportsOf.toLayer(
			Effect.succeed(() =>
				Effect.suspend(() => {
					reads += 1
					return reads === 2
						? Effect.fail(
								new Refused({ tag: "Unavailable", message: "The workspace did not answer." }),
							)
						: Effect.succeed([importIn(state)])
				}),
			),
		)
		const threeSeconds = TestClock.adjust("3 seconds").pipe(Effect.andThen(TestHost.settle))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheImport, {})
			yield* TestHost.settle
			assert.strictEqual(reads, 1)
			yield* threeSeconds
			assert.strictEqual(reads, 2)
			// a tab behind another reads nothing, and catches up as it comes back
			yield* TestHost.setVisible(false)
			yield* threeSeconds
			yield* threeSeconds
			assert.strictEqual(reads, 2)
			state = "done"
			yield* TestHost.setVisible(true)
			yield* TestHost.settle
			assert.strictEqual(reads, 3)
			yield* page.expect(Locator.text("Brought in 3 issues")).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "What it brought in" })).toExist()
			// ended: nothing more to read
			yield* threeSeconds
			yield* threeSeconds
			assert.strictEqual(reads, 3)
		}).pipe(Effect.scoped, Effect.provide([layer, imports, TestClock.layer()]), Effect.runPromise)
	})
})

describe("reviewing an import", () => {
	const poll = TestClock.adjust("3 seconds").pipe(Effect.andThen(TestHost.settle))
	const submit = HtmlLocator.role("button", { name: "Import" })
	it("distinguishes members with the same name when assigning authorship", async () => {
		const { board, layer } = world()
		const other = "other@example.com"
		board.people.invite(other, person(BEA, 2))
		board.people.join(other, "Bea", person(other, 3))
		board.imports.start("first", "chat", person(BEA, 5))
		board.imports.offer("first", {
			people: [{ id: "U1", email: null, name: "Alex" }],
			private: [],
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheImport, {})
			for (const email of [BEA, other]) {
				yield* page.expect(Locator.text(`Bea (${email})`)).toExist()
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
	it("tells apart matching source names and private conversations before sharing", async () => {
		const { board, layer } = world()
		board.imports.start("first", "chat", person(BEA, 5))
		board.imports.offer("first", {
			people: ["U1", "U2"].map((id) => ({ id, email: null, name: "Alex" })),
			private: ["D1", "D2"].map((id) => ({ id, name: "Alex, Rae", seenBy: ["Alex", "Rae"] })),
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheImport, {})
			yield* page.change(HtmlLocator.label("Alex (U2) here"), BEA)
			yield* page.click(HtmlLocator.role("switch", { name: "Alex, Rae (D2), seen by Alex, Rae" }))
			yield* page.click(submit)
			yield* TestHost.settle
			const job = board.imports.get("first")
			assert.deepStrictEqual(job?.people, { U1: null, U2: BEA })
			assert.deepStrictEqual(job?.ticked, ["D2"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
	it("holds the submitted people and private channels until confirmation returns", async () => {
		const { board, layer } = world()
		board.imports.start("first", "chat", person(BEA, 5))
		board.imports.offer("first", {
			people: [{ id: "U1", email: null, name: "Alex" }],
			private: [{ id: "D1", name: "Secret", seenBy: null }],
		})
		const confirming = ConfirmImport.toLayer(Effect.succeed(() => Effect.never))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheImport, {})
			const channel = HtmlLocator.role("switch", { name: "Secret" })
			yield* page.click(channel)
			yield* page.click(submit)
			yield* page.expect(channel).toBeDisabled()
			yield* page.expect(HtmlLocator.label("Alex here")).toBeDisabled()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, confirming)), Effect.runPromise)
	})
	for (const [next, choose] of [
		["D1", false],
		["D2", false],
		["D3", true],
	] as const) {
		it(`keeps edits on a poll but starts fresh for another job offering ${next}`, async () => {
			const { board, layer } = world()
			const offer = (id: string, item: string, at: number) => {
				board.imports.start(id, "chat", person(BEA, at))
				board.imports.offer(id, {
					people: [{ id: "U1", email: null, name: "Alex" }],
					private: [{ id: item, name: item, seenBy: null }],
				})
			}
			offer("first", "D1", 5)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheImport, {})
				const item = (name: string) => HtmlLocator.role("switch", { name })
				yield* page.click(item("D1"))
				yield* page.change(HtmlLocator.label("Alex here"), BEA)
				yield* poll
				yield* page.expect(item("D1")).toHaveAttribute("aria-checked", "true")
				offer("second", next, 6)
				yield* poll
				yield* page.expect(item(next)).toHaveAttribute("aria-checked", "false")
				if (choose) {
					yield* page.click(item(next))
					yield* page.change(HtmlLocator.label("Alex here"), BEA)
				}
				yield* page.click(submit)
				yield* TestHost.settle
				const job = board.imports.get("second")
				assert.strictEqual(job?.state, "running")
				assert.deepStrictEqual(job?.ticked, choose ? [next] : [])
				assert.deepStrictEqual(job?.people, { U1: choose ? BEA : null })
			}).pipe(Effect.scoped, Effect.provide([layer, TestClock.layer()]), Effect.runPromise)
		})
	}
	it("only matches active members and honors an explicit contact choice", async () => {
		const { board, layer } = world()
		const invited = "waiting@example.com"
		board.people.invite(invited, person(BEA, Date.now()))
		board.imports.start("first", "tracker", person(BEA, 5))
		board.imports.offer("first", {
			people: [
				{ id: "U1", email: invited, name: "Waiting" },
				{ id: "U2", email: BEA, name: "Bea" },
				{ id: "U3", email: BEA, name: "Another" },
			],
			private: [],
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheImport, {})
			yield* page.change(HtmlLocator.label("Another here"), "")
			yield* page.click(submit)
			yield* TestHost.settle
			assert.deepStrictEqual(board.imports.get("first")?.people, { U1: null, U2: BEA, U3: null })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
