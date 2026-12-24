import * as stylex from "@stylexjs/stylex"
import { person } from "@kira/board/Values"
import { Deferred, Effect, Layer, Schema, Stream } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DocsPage } from "../src/DocsPage.ts"
import { makeTypedAhead, TypedAhead } from "../src/doc/TypedAhead.ts"
import { ReadVisited, withVisit } from "../src/doc/Visits.ts"
import { Opening, OpenDesignFile, ReadDesignFile } from "../src/kira/DesignOpen.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { sx } from "../src/ui/uicontext/components/Sx.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The page with no file open, over a real board: it says where to start, and starts one.

const staged = (name: string, kind: "doc" | "design" | "whiteboard") =>
	Html.component({
		name,
		model: Schema.Struct({}),
		message: StageMessage,
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			LocaleProvider(h, {
				props: { locale: "en", labels: KIRA_WORDS },
				view: () =>
					NowProvider(h, {
						key: "now",
						view: () =>
							Toaster(h, {
								children: [DocsPage(h, { key: "page", props: { kind } })],
							}),
					}),
			}),
	})

const List = staged("List", "whiteboard")
const DocList = staged("DocList", "doc")
const DesignList = staged("DesignList", "design")

const whiteboards = (board: ReturnType<typeof world>["board"]) =>
	board.docs.list({ kind: "whiteboard" }).length

describe("the page with no file open", () => {
	it("starts the first file when there is none", async () => {
		const { layer, board } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(List, {})
			yield* page.expect(Locator.text("No whiteboards yet")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "New whiteboard" }))
			assert.strictEqual(whiteboards(board), 1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// on a phone the sidebar is put away, and with it the only other way to start one
	it("starts another when there are some already", async () => {
		const { layer, board } = world((made) => {
			made.docs.create(
				{ id: "w", kind: "whiteboard", title: "Launch sketch" },
				person(BEA, 2),
				"k1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(List, {})
			yield* page.expect(HtmlLocator.role("link", { name: /^Launch sketch/u })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "New whiteboard" }))
			assert.strictEqual(whiteboards(board), 2)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN in a browser: the field that keeps a new doc's first words held the caret on a new board
	// for 8 seconds, so R, O or A pressed there picked no tool
	it("gives the keys to a new board: only a doc's page takes what was typed ahead of it", async () => {
		const { layer, board } = world(() => {})
		const state = { begun: 0, removed: 0 }
		const ahead = makeTypedAhead(
			() => {
				state.begun += 1
				return { value: () => "r", remove: () => (state.removed += 1) }
			},
			8000,
			() => undefined,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(List, {})
			yield* page.click(HtmlLocator.role("button", { name: "New whiteboard" }))
			assert.strictEqual(whiteboards(board), 1)
			assert.deepStrictEqual(state, { begun: 1, removed: 1 })
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, Layer.succeed(TypedAhead, ahead))),
			Effect.runPromise,
		)
	})
})

const Docs = staged("Docs", "doc")

/** The seeded docs, where a new doc waits for `hold` before the board makes it. */
const held = (hold: Effect.Effect<void>) =>
	world(
		(made) => {
			made.docs.create({ id: "top", title: "Handbook", text: "" }, person(BEA, 2), "d1")
			made.docs.create(
				{ id: "mid", title: "People", text: "", home: "doc:top" },
				person(BEA, 3),
				"d2",
			)
		},
		[],
		{ environments: [], vaults: [] },
		null,
		[],
		null,
		null,
		null,
		null,
		null,
		hold,
	)

/** A doc with another inside it. */
const seeded = () =>
	world((made) => {
		made.docs.create({ id: "top", title: "Handbook", text: "" }, person(BEA, 2), "d1")
		made.docs.create(
			{ id: "mid", title: "People", text: "", home: "doc:top" },
			person(BEA, 3),
			"d2",
		)
	})

// SEEN in the bug bash: with some made, the page said "Pick a doc" beside the sidebar, unlike every
// other app's own page; at 390 the sidebar is put away, and a person saw no docs at all
describe("Docs' own page", () => {
	it("lists every doc, newest edit first, each a link to it", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Docs, {})
			yield* page
				.expect(HtmlLocator.role("link", { name: /^Handbook/u }))
				.toHaveAttribute("href", "/doc/top")
			yield* page
				.expect(HtmlLocator.role("link", { name: /^People/u }))
				.toHaveAttribute("href", "/doc/mid")
			yield* page.expect(Locator.text("Pick a doc")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("starts a doc from the header's right", async () => {
		const { layer, board } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Docs, {})
			yield* page.click(HtmlLocator.role("button", { name: "New doc" }))
			assert.strictEqual(board.docs.list({ kind: "doc" }).length, 3)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: New doc pressed twice made two docs, one an Untitled left behind in the list: the
	// second press came while the first doc was on its way
	it("makes one doc when asked twice at once", async () => {
		{
			const asked = { times: 0 }
			const answer = Deferred.makeUnsafe<void>()
			const hold = Effect.suspend(() => {
				asked.times += 1
				return Deferred.await(answer)
			})
			const { layer, board } = held(hold)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Docs, {})
				const start = page.click(HtmlLocator.role("button", { name: "New doc" }))
				yield* start
				yield* TestHost.settle
				yield* start
				yield* TestHost.settle
				yield* Deferred.succeed(answer, undefined)
				yield* TestHost.settle
				assert.strictEqual(asked.times, 1)
				assert.strictEqual(board.docs.list({ kind: "doc" }).length, 3)
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		}
	})

	it("with none yet says so plainly, and New doc starts the first", async () => {
		const { layer, board } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Docs, {})
			yield* page.expect(Locator.text("No docs yet")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "New doc" }))
			assert.strictEqual(board.docs.list({ kind: "doc" }).length, 1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

// SEEN on a phone (KIR-254): a docs list row ended in two times, "2d ago 2d ago", with nothing to say
// which was which. One time is enough there, and it is the one that says what changed: Edited. The
// host draws no layout, so what is pinned is the style that leaves a column out on a narrow screen,
// written here as the list writes it (StyleX makes one class per declaration).
const NARROW = "@media (max-width: 639px)"
const left = stylex.create({ out: { display: { default: "flex", [NARROW]: "none" } } })

describe("a docs list's row on a phone", () => {
	it("says one time, Edited, and leaves Created to the wide screen", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "d1", title: "Handbook", text: "" }, person(BEA, 2), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(staged("Docs", "doc"), {})
			const nodes = page.root.all(Locator.make("every element", (root) => Locator.elements(root)))
			const slotOf = (name: string) => {
				const cell = nodes.find(
					(node) =>
						node.attrs?.["role"] === "gridcell" && Locator.textOf(node).startsWith(`${name}: `),
				)
				assert.isDefined(cell, `no ${name} cell`)
				const slot = nodes.find((node) => (node.children ?? []).includes(cell))
				assert.isDefined(slot, `no slot around ${name}`)
				return slot
			}
			const out = String(sx(left.out).class ?? "")
				.split(/\s+/u)
				.filter((one) => one !== "")
			const carries = (node: Locator.Node) => {
				const has = new Set(String(node.attrs?.["class"] ?? "").split(/\s+/u))
				return out.every((one) => has.has(one))
			}
			assert.isTrue(carries(slotOf("Created")), "Created is left out on a phone")
			assert.isFalse(carries(slotOf("Edited")), "Edited stays")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("the docs opened last", () => {
	const Docs = staged("Docs", "doc")
	const recent = HtmlLocator.role("region", { name: "Recently visited" })

	it("are kept the latest first, each once, and not without end", () => {
		const opened = ["a", "b", "c", "a"].reduce(withVisit, [])
		assert.deepStrictEqual(opened, ["a", "c", "b"])
		const many = Array.from({ length: 50 }, (_, at) => `d${at}`).reduce(withVisit, opened)
		assert.strictEqual(many.length, 20)
		assert.strictEqual(many[0], "d49")
	})

	it("are over the list in that order, without one archived since; none before any was opened", async () => {
		const { layer } = world((made) => {
			for (const id of ["a", "b", "c"]) {
				made.docs.create({ id, title: `Doc ${id}` }, person(BEA, 2), id)
			}
			made.docs.edit("c", "archived", false, true, person(BEA, 3), "gone")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Docs, {})
			yield* page.expect(recent).toBeAbsent()
			// what its mount reads from this browser
			yield* page.mounted(ReadVisited, ["b", "c", "gone", "a"])
			const links = Locator.elements(page.root.get(recent)).filter((node) => node.tag === "a")
			assert.deepStrictEqual(
				links.map((link) => link.attrs?.["href"]),
				["/doc/b", "/doc/a"],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("imports markdown files from the caret of New doc: the first heading titles each doc, the rest is its text", async () => {
		const { layer, board } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(DocList, {})
			yield* page.click(HtmlLocator.role("button", { name: "New table or import" }))
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Import markdown…" })).toExist()
			yield* page.change(HtmlLocator.label("Import markdown files"), {
				files: [
					new File(["# Launch plan\n\nFirst words.\n"], "plan.md", { type: "text/markdown" }),
					new File(["Only notes.\n"], "Weekly notes.md", { type: "text/markdown" }),
				],
			})
			yield* TestHost.settle
			const docs = board.docs.list({ kind: "doc" })
			assert.deepStrictEqual(docs.map((doc) => doc.title).toSorted(), [
				"Launch plan",
				"Weekly notes",
			])
			const plan = docs.find((doc) => doc.title === "Launch plan")
			assert.strictEqual(board.docs.get(plan?.id ?? "")?.text, "First words.\n")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("the page of designs", () => {
	const Designs = staged("DesignList", "design")

	it("shows each as a card with its picture, or as rows, and keeps the choice", async () => {
		const { layer, board } = world((made) => {
			for (const id of ["a", "b"]) {
				made.docs.create({ id, kind: "design", title: `Design ${id}` }, person(BEA, 2), id)
			}
			made.designThumbs.keep("a", 7, "image/webp", new Uint8Array([1]))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Designs, {})
			const cards = HtmlLocator.role("list", { name: "Designs" })
			yield* page.expect(cards).toExist()
			yield* page.expect(Locator.attr("src", "/api/design-thumbs/a?of=7")).toExist()
			yield* page.expect(Locator.attr("src", /design-thumbs.b/u)).toBeAbsent()
			yield* page.click(HtmlLocator.role("radio", { name: "List" }))
			yield* page.expect(cards).toBeAbsent()
			yield* page.expect(HtmlLocator.role("link", { name: /^Design b/u })).toExist()
			assert.lengthOf(board.docs.list({ kind: "design" }), 2)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a design file from another app, picked on the list of designs", () => {
	const saved = new File(["a design"], "Shop.abc")
	const picks = HtmlLocator.label("Open a file")
	const open = HtmlLocator.role("button", { name: "Open", exact: true })
	const reads = ReadDesignFile.toLayer(
		Effect.succeed(() =>
			Effect.succeed({
				pages: [
					{ id: "1:1", name: "Home", layers: 40, fills: 0.2 },
					{ id: "1:2", name: "Shop", layers: 900, fills: 0.9 },
					{ id: "1:3", name: "---", layers: 0, fills: 0 },
				],
				pictures: 2,
				fonts: ["Lato"],
			}),
		),
	)

	it("says what is in it, and opens the pages picked", async () => {
		const asked: Array<ReadonlyArray<string>> = []
		const { layer } = world(() => {})
		const opens = OpenDesignFile.toLayer(
			Effect.succeed(({ title, pages }) => {
				asked.push([title, ...pages])
				return Stream.make(
					Opening.Going({ said: "Making Shop", part: 0.5 }),
					Opening.Opened({ ids: ["doc_1", "doc_2"] }),
				)
			}),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(DesignList, {})
			yield* page.change(picks, { files: [saved] })
			yield* page.expect(Locator.text("40 layers")).toExist()
			yield* page.expect(Locator.text("it opens as several")).toExist()
			yield* page.expect(HtmlLocator.role("checkbox", { name: "---" })).toBeDisabled()
			yield* page.click(HtmlLocator.role("checkbox", { name: "Home" }))
			yield* page.expect(Locator.text("This opens as one new design.")).toExist()
			yield* page.click(open)
			yield* page.expect(Locator.text("Opened as 2 designs")).toExist()
			yield* page.expect(open).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.mergeAll(reads, opens).pipe(Layer.provideMerge(layer))),
			Effect.runPromise,
		)
		assert.deepStrictEqual(asked, [["Shop", "1:2"]])
	})

	it("says why one dropped there can't be read", async () => {
		const { layer } = world(() => {})
		const damaged = ReadDesignFile.toLayer(
			Effect.succeed(() => Effect.fail("That file is damaged.")),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(DesignList, {})
			yield* page.drop(Locator.text("No designs yet"), { files: [saved] })
			yield* page.expect(Locator.text("That file is damaged.")).toExist()
			yield* page.expect(open).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(damaged.pipe(Layer.provideMerge(layer))),
			Effect.runPromise,
		)
	})
})
