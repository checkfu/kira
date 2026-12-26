import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { Track } from "../src/design/StageTrack.ts"
import { emptyDesign, File, framesHolding, read } from "./designFile.ts"

const canvas = HtmlLocator.role("application", { name: "Canvas" })

/** A new design open and measured, with a key pressed on its canvas as `on` presses it. */
const opened = Effect.gen(function* () {
	const page = yield* HtmlPlay.make(File, {})
	yield* page.expect(HtmlLocator.role("button", { name: "Page 1" })).toExist()
	yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 800, all: null })
	const on = (key: string, shift = false) =>
		page
			.mounted(Track, { _tag: "PressedStageKey", key, code: key, mod: false, shift, alt: false })
			.pipe(Effect.andThen(TestHost.settle))
	return { page, on }
})

describe("a design worked from the keyboard alone", () => {
	for (const [letter, kinds] of [
		["f", []],
		["r", ["frame"]],
		["o", ["frame"]],
		["t", ["text"]],
	] as const) {
		it(`adds a layer with ${letter}, then Enter`, async () => {
			const { board, layer } = emptyDesign(Effect.void)
			await Effect.gen(function* () {
				const { page, on } = yield* opened
				yield* page.press(letter)
				assert.deepStrictEqual(framesHolding(board), [])
				yield* on("Enter")
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			assert.deepStrictEqual(
				framesHolding(board).map(([, held]) => held),
				[[...kinds]],
			)
		})
	}

	it("moves what was added with the arrows, and picks the first frame again with Enter", async () => {
		const { board, layer } = emptyDesign(Effect.void)
		const around = () => read(board).find((each) => each.parent === null)
		await Effect.gen(function* () {
			const { page, on } = yield* opened
			yield* page.press("r")
			yield* on("Enter")
			const was = Number.parseInt(around()?.styles["left"] ?? "", 10)
			yield* on("ArrowRight")
			assert.strictEqual(around()?.styles["left"], `${was + 1}px`)
			yield* on("Escape", true)
			yield* page.expect(canvas).toHaveAttribute("data-selected", false)
			yield* on("Enter")
			yield* page.expect(canvas).toHaveAttribute("data-selected", around()?.id ?? "")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.lengthOf(framesHolding(board), 1)
	})
})
