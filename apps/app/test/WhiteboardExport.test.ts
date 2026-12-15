import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { drawingOf, PLAIN } from "../src/whiteboard/BoardPictures.ts"
import { ExportDialog } from "../src/whiteboard/ExportDialog.ts"
import { world } from "./world.ts"

// Export image: what each choice does to the picture, and that what is shown is what is saved.

const at = { name: "x", parent: null, w: 100, h: 100 }
const shapes: ReadonlyArray<Shape> = [
	{ ...at, id: "a", kind: "rect", x: 0, y: 0, strokes: [{ id: "s", color: "#E03131" }] },
	{ ...at, id: "f", kind: "frame", name: "Checkout", x: 300, y: 0 },
]

describe("a picture of a whiteboard", () => {
	it("is of what is picked or of everything, on the board or on nothing, light or dark", () => {
		const all = drawingOf(shapes, [], PLAIN)
		const one = drawingOf(shapes, ["a"], PLAIN)
		assert.deepEqual([one?.w, one?.h], [148, 148])
		assert.isAbove(all?.w ?? 0, 400)
		assert.strictEqual(drawingOf(shapes, ["a"], { ...PLAIN, only: false })?.w, all?.w)
		assert.include(one?.svg ?? "", 'fill="#FFFFFF"/>')
		assert.notInclude(
			drawingOf(shapes, ["a"], { ...PLAIN, background: false })?.svg ?? "",
			"#FFFFFF",
		)
		const dark = drawingOf(shapes, ["a"], { ...PLAIN, dark: true })?.svg ?? ""
		assert.include(dark, 'fill="#121212"/>')
		assert.notInclude(dark, "rgb(224 49 49 / 1)")
		assert.isNull(drawingOf([], [], PLAIN))
	})

	it("of one frame is cut to it, without its name", () => {
		const frame = drawingOf(shapes, ["f"], PLAIN)
		assert.deepEqual([frame?.w, frame?.h], [100, 100])
		assert.notInclude(frame?.svg ?? "", "Checkout")
		assert.include(drawingOf(shapes, [], PLAIN)?.svg ?? "", "Checkout")
	})

	it("is never larger than a browser draws", () => {
		const wide: Shape = { ...at, id: "w", kind: "rect", x: 0, y: 0, w: 7952 }
		assert.strictEqual(drawingOf([wide], [], { ...PLAIN, scale: 3 })?.scale, 2)
		assert.strictEqual(drawingOf(shapes, [], { ...PLAIN, scale: 3 })?.scale, 3)
	})
})

const Message = UiSchema.TaggedEnum({ Heard: { said: Schema.String } })

/** The dialog with its board: keeps the last thing it said. */
const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({ said: Schema.String }),
	message: Message,
}).make({
	init: () => ({ said: "" }),
	update: ($, { said }) => $.set({ said }),
	view: (h) =>
		ExportDialog(h, {
			key: "export",
			props: { shapes, selection: ["a"] },
			onEmit: (event) => Message.Heard({ said: JSON.stringify(event) }),
		}),
})

describe("Export image", () => {
	const toggle = (name: string) => HtmlLocator.role("switch", { name })
	const button = (name: string) => HtmlLocator.role("button", { name })

	it("says the size, and hands over the drawing as the choices have it", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text("296 by 296 pixels")).toExist()
			yield* page.click(HtmlLocator.role("radio", { name: "3x" }))
			yield* page.expect(Locator.text("444 by 444 pixels")).toExist()
			yield* page.click(toggle("Background"))
			yield* page.click(toggle("Dark"))
			yield* TestHost.settle
			const shown = drawingOf(shapes, ["a"], {
				only: true,
				background: false,
				dark: true,
				scale: 3,
			})
			yield* page.click(button("Save SVG"))
			assert.deepEqual(JSON.parse(page.root.model()?.said ?? "null"), {
				_tag: "Picked",
				to: "svg",
				...shown,
			})
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("asks about the selection only when there is one, and draws nothing from nothing", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ExportDialog, { shapes, selection: [] })
			yield* page.expect(toggle("Background")).toExist()
			yield* page.expect(toggle("Only what is selected")).toBeAbsent()
			const bare = yield* HtmlPlay.make(ExportDialog, { shapes: [], selection: [] })
			yield* bare.expect(button("Save PNG")).toHaveAttribute("disabled", "")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
