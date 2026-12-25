import { FIRST_PAGE } from "@kira/board/Designs"
import { person } from "@kira/board/Values"
import { Effect, Layer } from "effect"
import { TestClock } from "effect/testing"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DrawInParts, EditCanvas, PasteCanvas } from "../src/Kira.ts"
import { Track } from "../src/design/StageTrack.ts"
import type { Line } from "./cutLine.ts"
import { overLine } from "./cutLine.ts"
import { File } from "./designFile.ts"
import { BEA, world } from "./world.ts"

const seeded = () =>
	world((board) => {
		board.docs.create({ id: "f", kind: "design", title: "Home screen" }, person(BEA, 2), "k1")
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o1",
					_tag: "AddLayer",
					layer: "card",
					kind: "frame",
					home: { page: FIRST_PAGE },
					place: "i",
					name: "Card",
					styles: { left: "0px", top: "0px", width: "100px", height: "100px" },
				},
			],
			person(BEA, 4),
		)
	})

describe("a design's edits while the board can't be reached", () => {
	// SEEN: a shape drawn and a layer moved with no network were gone, and came back with nothing
	it("are kept, and reach it once each, in the order they were made", async () => {
		const { board, layer } = seeded()
		const line: Line = { is: "up" }
		const edits = Layer.fresh(EditCanvas.layer).pipe(Layer.provide(overLine(line, "DesignEdit")))
		const card = () => board.designs.canvas("f").layers.get("card")?.styles.get("left")
		const texts = () =>
			[...board.designs.canvas("f").layers.values()].filter((each) => each.kind === "text").length
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			line.is = "cut"
			yield* page.press("ArrowRight")
			yield* page.press("ArrowRight")
			yield* page.press("t")
			yield* page.press("t")
			yield* TestClock.adjust("15 seconds")
			assert.deepStrictEqual([card(), texts()], ["0px", 0])
			yield* page.expect(Locator.text("couldn't be saved", { exact: false })).toBeAbsent()
			line.is = "losing answers"
			yield* TestClock.adjust("10 seconds")
			line.is = "up"
			yield* TestClock.adjust("15 seconds")
			yield* TestHost.settle
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(edits, layer).pipe(Layer.provideMerge(TestClock.layer()))),
			Effect.runPromise,
		)
		assert.deepStrictEqual([card(), texts()], ["2px", 1])
	})

	// SEEN: a shape drawn offline in a frame a teammate deleted meanwhile was kept inside it, where
	// nobody sees it, and nothing was said
	it("say what was deleted under them, and bring it back with the work inside", async () => {
		const { board, layer } = seeded()
		const line: Line = { is: "up" }
		const edits = Layer.fresh(EditCanvas.layer).pipe(Layer.provide(overLine(line, "DesignEdit")))
		const card = () => board.designs.canvas("f").layers.get("card")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			line.is = "cut"
			yield* page.press("ArrowRight")
			yield* TestClock.adjust("2 seconds")
			board.designs.edit(
				"f",
				0,
				[{ id: "gone", _tag: "SetLayer", layer: "card", slot: "deleted", value: "1" }],
				person(BEA, 6),
			)
			line.is = "up"
			yield* TestClock.adjust("15 seconds")
			yield* TestHost.settle
			yield* page
				.expect(Locator.text("“Card” was deleted while you were working on it.", { exact: false }))
				.toExist()
			assert.strictEqual(card()?.deleted, true)
			yield* page.click(HtmlLocator.role("button", { name: "Bring it back" }))
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.deepStrictEqual([card()?.deleted, card()?.styles.get("left")], [false, "1px"])
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(edits, layer).pipe(Layer.provideMerge(TestClock.layer()))),
			Effect.runPromise,
		)
	})

	// SEEN: pasted offline into a frame a teammate deleted meanwhile, it was kept there unsaid. What
	// is too much for one drawing goes another way (DrawInParts)
	for (const [what, tag, html] of [
		["a paste", "DesignPaste", "<p>Pasted words</p>"],
		[
			"a big paste, drawn in parts",
			"DesignEdit",
			`<div>${"<p>Many words</p>".repeat(300)}</div>`.repeat(4),
		],
	] as const) {
		it(`say it of ${what} too`, async () => {
			const { board, layer } = seeded()
			const line: Line = { is: "up" }
			const sent = Layer.fresh(Layer.merge(PasteCanvas.layer, DrawInParts.layer)).pipe(
				Layer.provide(overLine(line, tag)),
			)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.expect(HtmlLocator.role("button", { name: "Card" })).toExist()
				line.is = "cut"
				yield* page.mounted(Track, { _tag: "Pasted", html, near: "card" })
				yield* TestClock.adjust("2 seconds")
				board.designs.edit(
					"f",
					0,
					[{ id: "gone", _tag: "SetLayer", layer: "card", slot: "deleted", value: "1" }],
					person(BEA, 6),
				)
				line.is = "up"
				yield* TestClock.adjust("15 seconds")
				yield* TestHost.settle
				assert.isTrue(
					[...board.designs.canvas("f").layers.values()].some((each) => each.parent === "card"),
				)
				yield* page
					.expect(Locator.text("“Card” was deleted while you were", { exact: false }))
					.toExist()
				yield* page.click(HtmlLocator.role("button", { name: "Bring it back" }))
				yield* TestClock.adjust("2 seconds")
				yield* TestHost.settle
				assert.strictEqual(board.designs.canvas("f").layers.get("card")?.deleted, false)
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.provideMerge(sent, layer).pipe(Layer.provideMerge(TestClock.layer()))),
				Effect.runPromise,
			)
		})
	}

	it("keep a paste that landed, picked and once, when what stands after it can't be read", async () => {
		const { board, layer } = seeded()
		const sent = Layer.fresh(PasteCanvas.layer).pipe(
			Layer.provide(overLine({ is: "cut" }, "DesignGet")),
		)
		const pasted = () =>
			[...board.designs.canvas("f").layers.values()].filter(
				(each) => each.content === "Pasted words",
			).length
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Card" })).toExist()
			yield* page.mounted(Track, {
				_tag: "Pasted",
				html: "<p>Pasted words</p>",
				near: "card",
			})
			yield* TestClock.adjust("30 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("was deleted while", { exact: false })).toBeAbsent()
			// the text is what is picked: it has no name of its own, the frame has
			yield* page.expect(HtmlLocator.label("Name")).toHaveValue("")
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(sent, layer).pipe(Layer.provideMerge(TestClock.layer()))),
			Effect.runPromise,
		)
		assert.strictEqual(pasted(), 1)
	})
})
