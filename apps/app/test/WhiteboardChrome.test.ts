import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { Track } from "../src/ui/uicontext/components/canvas/Viewport.ts"
import { KeysAsks } from "../src/KeysAsked.ts"
import { Board, MeasureWidth } from "../src/whiteboard/Board.ts"
import { BoardMessage } from "../src/whiteboard/BoardMessages.ts"
import { FIRST } from "../src/whiteboard/Choices.ts"
import { mainParts } from "../src/whiteboard/MainMenu.ts"
import { world } from "./world.ts"

// What floats over a whiteboard: the zoom and the steps at its foot, the keys in the corner, and
// the menu of the whole board.

const box: Shape = { id: "a", kind: "rect", name: "a", parent: null, x: 0, y: 0, w: 100, h: 100 }
const props = (locked: boolean) => ({
	id: "w",
	label: "Board",
	shapes: [box],
	mark: 1,
	sending: false,
	peers: [],
	pins: [],
	shown: null,
	locked,
	prefix: "t",
})
const button = (name: string | RegExp) => HtmlLocator.role("button", { name })
const menu = button("Board menu")

const labels = (more: Partial<Parameters<typeof mainParts>[0]>) =>
	mainParts({
		choices: FIRST,
		toolLocked: false,
		locked: false,
		viewing: false,
		zen: false,
		background: null,
		empty: false,
		picked: false,
		phone: false,
		...more,
	}).flatMap((part) =>
		part === "line"
			? []
			: "parts" in part
				? [part.label, ...part.parts.flatMap((each) => (each === "line" ? [] : [each.label]))]
				: [part.label],
	)

describe("what floats over a whiteboard", () => {
	it("has the zoom, whose level is a press to 100%, and a menu that fits the board in view", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Board, props(false))
			yield* page.mounted(Track, { _tag: "MeasuredViewport", w: 900, h: 600 })
			yield* TestHost.settle
			yield* page.click(button("Zoom in"))
			yield* page.expect(button(/^100%/u)).toBeAbsent()
			yield* page.click(button(/Zoom to 100%$/u))
			yield* page.expect(button(/^100%/u)).toExist()
			yield* page.click(button("Zoom out"))
			yield* page.click(menu)
			yield* page.click(HtmlLocator.role("menuitem", { name: /^Zoom to fit/u }))
			yield* TestHost.settle
			yield* page.expect(button(/^100%/u)).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("opens the keys from its corner, which a phone has no use for", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Board, props(false))
			let asked = 0
			const asks = yield* Effect.service(KeysAsks)
			asks.listen(() => {
				asked += 1
			})
			const help = button(/^Keyboard shortcuts/u)
			yield* page.click(help)
			yield* TestHost.settle
			assert.strictEqual(asked, 1)
			yield* page.mounted(MeasureWidth, BoardMessage.MeasuredWidth({ narrow: true }))
			yield* TestHost.settle
			yield* page.expect(help).toBeAbsent()
			yield* page.expect(menu).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("exports an image from its menu and by key, on an archived board too", async () => {
		const dialog = HtmlLocator.role("dialog", { name: "Export image" })
		for (const locked of [false, true]) {
			const { layer } = world(() => {})
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Board, props(locked))
				yield* TestHost.settle
				yield* page.press("e", { ctrl: true, shift: true })
				yield* TestHost.settle
				yield* page.click(Locator.inside(dialog, button("Cancel")))
				yield* TestHost.settle
				yield* page.expect(dialog).toBeAbsent()
				yield* page.click(menu)
				yield* page.click(HtmlLocator.role("menuitem", { name: /^Export image/u }))
				yield* TestHost.settle
				yield* page.expect(dialog).toExist()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		}
	})

	it("keeps its menu on an archived board, without what draws", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Board, props(true))
			yield* page.expect(menu).toExist()
			yield* page.expect(HtmlLocator.role("toolbar", { name: "Tools" })).toBeAbsent()
			yield* page.expect(Locator.text("Undo")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.include(labels({}), "Keep the tool picked")
		assert.notInclude(labels({ locked: true }), "Keep the tool picked")
		assert.notInclude(labels({ phone: true }), "Show hints")
		assert.notInclude(labels({ phone: true }), "Keyboard shortcuts")
	})
})
