import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { person } from "@kira/board/Values"
import { FIRST_PAGE } from "@kira/board/Designs"
import { BEA } from "./world.ts"
import { canvasText, File, layerRow, read, seeded } from "./designFile.ts"

// The Components acceptance scenarios (COMP-16), walked on a page over a real board.

const item = (name: RegExp | string) => HtmlLocator.role("menuitem", { name })
const at = { clientX: 40, clientY: 40, button: 2 }

describe("the components scenarios, in the page", () => {
	it("makes a component, gives it a text prop and an instance, sets the prop, then resets, detaches and undoes", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			// 1. a component made of a frame
			yield* page.click(layerRow("Card"))
			yield* page.click(HtmlLocator.role("button", { name: "Make component" }))
			// 3. a text prop on the words inside it, from the layer's menu
			yield* page.fire(layerRow("Hello there"), "contextmenu", at)
			yield* page.fire(item("Make prop"), "keydown", { key: "ArrowRight" })
			yield* page.click(item("Make text prop"))
			assert.strictEqual(read(board).find((each) => each.id === "card")?.props?.[0]?._tag, "Text")
			yield* page.expect(canvasText("Hello there")).toHaveCount(1)
			// 4. an instance by a press, with the prop in its inspector
			yield* page.click(layerRow("Card"))
			yield* page.click(HtmlLocator.role("button", { name: "Create instance" }))
			yield* page.expect(canvasText("Hello there")).toHaveCount(2)
			yield* page.change(HtmlLocator.label("prop"), "Hi there")
			yield* page.expect(canvasText("Hi there")).toHaveCount(1)
			// a prop's value is not an override: Reset instance is for what a part was changed in
			yield* page.expect(HtmlLocator.role("button", { name: "Reset instance" })).toBeAbsent()
			// 8. detached, it is a plain frame that still reads as it did
			yield* page.click(HtmlLocator.role("button", { name: "Detach instance" }))
			yield* page.expect(canvasText("Hi there")).toHaveCount(1)
			assert.strictEqual(
				read(board).filter((each) => each.master !== null && !each.deleted).length,
				0,
			)
			// 9. and one undo puts the instance back, with its value
			yield* page.press("z", { code: "KeyZ", meta: true })
			assert.strictEqual(
				read(board).filter((each) => each.master === "card" && !each.deleted).length,
				1,
			)
			yield* page.expect(canvasText("Hi there")).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	/** The card made a component with a body frame and an instance of it that changed its title's colour. */
	const withInstance = () => {
		const made = seeded()
		made.board.designs.edit(
			"f",
			0,
			[
				{
					id: "c1",
					_tag: "AddLayer",
					layer: "body",
					kind: "frame",
					home: { parent: "card" },
					place: "z",
				},
				{ id: "c2", _tag: "SetLayer", layer: "card", slot: "component", value: "1" },
				{ id: "c3", _tag: "SetLayer", layer: "body", slot: "opening", value: "1" },
				{
					id: "c4",
					_tag: "AddLayer",
					layer: "use",
					kind: "frame",
					home: { page: FIRST_PAGE },
					place: "j",
					name: "Use",
					styles: { left: "300px", top: "40px" },
				},
				{ id: "c5", _tag: "SetLayer", layer: "use", slot: "master", value: "card" },
				{
					id: "c6",
					_tag: "SetPartStyle",
					layer: "use",
					part: "title",
					prop: "color",
					value: "red",
				},
				{
					id: "c7",
					_tag: "AddLayer",
					layer: "filled",
					kind: "text",
					home: { parent: "use~body" },
					place: "a",
					content: "In the slot",
				},
			],
			person(BEA, 20),
		)
		return made
	}

	it("makes a frame inside a component a slot", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "s1",
					_tag: "AddLayer",
					layer: "body",
					kind: "frame",
					home: { parent: "card" },
					place: "z",
					name: "Body",
				},
				{ id: "s2", _tag: "SetLayer", layer: "card", slot: "component", value: "1" },
			],
			person(BEA, 20),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.fire(layerRow("Body"), "contextmenu", at)
			yield* page.click(item("Make slot"))
			assert.isTrue(read(board).find((each) => each.id === "body")?.opening)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("resets an instance's changes by a press, and keeps what is in its slot", async () => {
		const { board, layer } = withInstance()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Use"))
			yield* page.click(HtmlLocator.role("button", { name: "Reset instance" }))
			assert.deepStrictEqual(read(board).find((each) => each.id === "use")?.parts ?? {}, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Reset instance" })).toBeAbsent()
			yield* page.expect(canvasText("In the slot")).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("pushes an instance's changes to its component from the layer's menu", async () => {
		const { board, layer } = withInstance()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.fire(layerRow("Use"), "contextmenu", at)
			yield* page.click(item("Push changes to component"))
			assert.strictEqual(read(board).find((each) => each.id === "title")?.styles["color"], "red")
			assert.deepStrictEqual(read(board).find((each) => each.id === "use")?.parts ?? {}, {})
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("empties an instance's slots from its menu", async () => {
		const { layer } = withInstance()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.fire(layerRow("Use"), "contextmenu", at)
			yield* page.expect(canvasText("In the slot")).toHaveCount(1)
			yield* page.click(item("Reset slots"))
			yield* page.expect(canvasText("In the slot")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
