import { person } from "@kira/board/Values"
import { Deferred, Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DocsPage } from "../src/DocsPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The page with no file open, over a real board: it says where to start, and starts one.

const staged = (name: string, kind: "doc" | "whiteboard") =>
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
							ToastProvider(h, {
								props: {},
								view: () => DocsPage(h, { key: "page", props: { kind } }),
							}),
					}),
			}),
	})

const List = staged("List", "whiteboard")

const whiteboards = (board: ReturnType<typeof world>["board"]) =>
	board.docs.list({ kind: "whiteboard" }).length

describe("the page with no file open", () => {
	it("starts the first file when there is none", async () => {
		const { layer, board } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(List, {})
			yield* page.expect(Locator.text("No whiteboards yet")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "New whiteboard" }))
			yield* TestHost.settle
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
			yield* page.expect(Locator.text("Pick a whiteboard")).toExist()
			// the wide page's start; a phone's is in the list it draws, pinned below
			yield* page.click(
				Locator.inside(
					Locator.testId("docs-pick"),
					HtmlLocator.role("button", { name: "New whiteboard" }),
				),
			)
			yield* TestHost.settle
			assert.strictEqual(whiteboards(board), 2)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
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

// SEEN at 390: Docs' own page said "Pick a doc. Docs are in the sidebar", and a phone's sidebar is
// put away behind a button, so a person who tapped Docs saw no docs at all
describe("Docs' own page on a phone", () => {
	it("lists the docs themselves, the sidebar's tree; the words naming the sidebar are a wide page's", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Docs, {})
			const wide = Locator.testId("docs-pick")
			yield* page.expect(Locator.inside(wide, Locator.text("Pick a doc"))).toExist()
			const list = HtmlLocator.role("navigation", { name: "Docs" })
			yield* page
				.expect(Locator.inside(list, HtmlLocator.role("link", { name: /^Handbook/u })))
				.toHaveAttribute("href", "/doc/top")
			yield* page
				.expect(Locator.inside(list, HtmlLocator.role("link", { name: /^People/u })))
				.toHaveAttribute("href", "/doc/mid")
			// the page's title already says Docs: the list under it carries no second heading
			yield* page.expect(HtmlLocator.role("heading", { name: "Docs" })).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: with the sidebar hidden, the page said "Docs are in the sidebar. Open one there"
	it("says how to pick one whether the sidebar is shown or hidden", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Docs, {})
			const wide = Locator.testId("docs-pick")
			yield* page
				.expect(
					Locator.inside(
						wide,
						Locator.text(
							"Pick one from the sidebar, or start a new one. ⌘B shows the sidebar when it is hidden.",
						),
					),
				)
				.toExist()
			yield* page.expect(Locator.text("Docs are in the sidebar.")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("starts a doc from the list it draws", async () => {
		const { layer, board } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Docs, {})
			yield* page.click(
				Locator.inside(
					HtmlLocator.role("navigation", { name: "Docs" }),
					HtmlLocator.role("button", { name: "New doc" }),
				),
			)
			yield* TestHost.settle
			assert.strictEqual(board.docs.list({ kind: "doc" }).length, 3)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: a double click on New doc made two docs, one an Untitled left behind in the list: the
	// second press came while the first doc was on its way
	it("makes one doc for a double click, from the page's start and from the list's", async () => {
		for (const where of [
			HtmlLocator.role("navigation", { name: "Docs" }),
			Locator.testId("docs-pick"),
		]) {
			const asked = { times: 0 }
			const answer = Deferred.makeUnsafe<void>()
			const hold = Effect.suspend(() => {
				asked.times += 1
				return Deferred.await(answer)
			})
			const { layer, board } = held(hold)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Docs, {})
				const start = Locator.inside(where, HtmlLocator.role("button", { name: "New doc" }))
				yield* page.click(start)
				yield* TestHost.settle
				yield* page.click(start)
				yield* TestHost.settle
				yield* Deferred.succeed(answer, undefined)
				yield* TestHost.settle
				assert.strictEqual(asked.times, 1)
				assert.strictEqual(board.docs.list({ kind: "doc" }).length, 3)
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		}
	})

	it("with none yet says so plainly at every width, with New doc, and no list", async () => {
		const { layer, board } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Docs, {})
			yield* page.expect(Locator.text("No docs yet")).toExist()
			yield* page.expect(Locator.testId("docs-pick")).toBeAbsent()
			yield* page.expect(HtmlLocator.role("navigation", { name: "Docs" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "New doc" }))
			yield* TestHost.settle
			assert.strictEqual(board.docs.list({ kind: "doc" }).length, 1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
