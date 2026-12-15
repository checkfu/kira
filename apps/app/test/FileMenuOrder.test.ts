import { Effect, Layer, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { FileMenu } from "../src/design/FileMenu.ts"
import { world } from "./world.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"

// KIR-251: Archive was the last row of a design's File menu and of a whiteboard's, and the two
// differ in how many ways to save they list, so it was a different row in each. It is the row after
// Rename in both, and the ways to save follow.

const ways = (count: number) =>
	Array.from({ length: count }, (_, at) => ({
		value: `way${at}`,
		label: `Save as ${at}`,
		disabled: false,
	}))

const menu = (name: string, list: "designs" | "whiteboards", exports: number) =>
	Html.component({
		name,
		model: Schema.Struct({}),
		message: UiSchema.TaggedEnum({ Noop: {} }),
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			Toaster(h, {
				children: [
					FileMenu(h, {
						key: "file",
						props: { id: "f", title: "A file", archived: false, list, exports: ways(exports) },
					}),
				],
			}),
	})

const rowsOf = (stage: ReturnType<typeof menu>) =>
	Effect.gen(function* () {
		const page = yield* HtmlPlay.make(stage, {})
		yield* page.click(HtmlLocator.role("button", { name: "File" }))
		return page.root.all(HtmlLocator.role("menuitem")).map((row) => Locator.textOf(row).trim())
	}).pipe(Effect.scoped, Effect.provide(Layer.merge(TestHost.layer(), world(() => {}).layer)))

describe("a file's menu", () => {
	it("has Archive right after Rename in a design and in a whiteboard, whatever ways to save follow", async () => {
		const design = await Effect.runPromise(rowsOf(menu("Design", "designs", 2)))
		const board = await Effect.runPromise(rowsOf(menu("Board", "whiteboards", 4)))
		// a design alone has a link to share: after Archive, before what it does with automations
		assert.deepStrictEqual(design.slice(0, 5), [
			"Rename",
			"Archive",
			"Share…",
			"Run automation…",
			"Automate…",
		])
		assert.deepStrictEqual(board.slice(0, 4), ["Rename", "Archive", "Run automation…", "Automate…"])
		assert.deepStrictEqual(design.slice(5), ["Save as 0", "Save as 1"])
		assert.deepStrictEqual(board.slice(4), ["Save as 0", "Save as 1", "Save as 2", "Save as 3"])
	})
})
