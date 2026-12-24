import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { hintOf } from "../src/ui/uicontext/components/canvas/Hints.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import type {
	CanvasTool,
	CanvasViewportModel,
} from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import { isMac } from "../src/ui/uicontext/components/Kbd.ts"
import { Board } from "../src/whiteboard/Board.ts"
import { mainParts } from "../src/whiteboard/MainMenu.ts"
import { messageOf } from "../src/whiteboard/MenuParts.ts"
import { FIRST, ReadChoices } from "../src/whiteboard/Choices.ts"
import { world } from "./world.ts"

// What a whiteboard says of its tools: the key on each button, and one line under them that follows
// the tool in hand and what is being done with it.

const box: Shape = { id: "a", kind: "rect", name: "a", parent: null, x: 0, y: 0, w: 100, h: 100 }
const photo: Shape = { ...box, id: "p", kind: "image" }
const idle: CanvasViewportModel["gesture"] = { _tag: "Idle" }

const hint = (
	tool: CanvasTool,
	more: {
		readonly selection?: ReadonlyArray<string>
		readonly gesture?: CanvasViewportModel["gesture"]
		readonly editing?: string
		readonly mac?: boolean
	} = {},
) =>
	hintOf(
		{ tool, shapes: [box, photo], selection: more.selection ?? [] },
		{ gesture: more.gesture ?? idle, editing: more.editing ?? null },
		more.mac ?? true,
	) ?? ""

const resizing = (id: string): CanvasViewportModel["gesture"] => ({
	_tag: "Resizing",
	ids: [id],
	handle: "se",
	start: { x: 0, y: 0 },
	from: box,
	to: box,
	guides: [],
	gaps: [],
	hints: [],
})

const props = {
	id: "w",
	label: "Board",
	shapes: [box],
	mark: 1,
	sending: false,
	peers: [],
	pins: [],
	shown: null,
	locked: false,
	prefix: "t",
}

describe("the line under the tools", () => {
	it("follows the tool in hand", () => {
		assert.include(hint("arrow"), "Click to start multiple points")
		assert.include(hint("rect"), "Hold Shift")
		assert.include(hint("text"), "double-clicking")
		assert.include(hint("image"), "Click where the picture goes")
		assert.include(hint("select", { selection: ["a"] }), "duplicate")
		assert.notInclude(hint("select"), "duplicate")
	})

	it("follows what is being done", () => {
		const points: CanvasViewportModel["gesture"] = {
			_tag: "Pointing",
			kind: "line",
			start: { x: 0, y: 0 },
			from: null,
			points: [],
			on: null,
			current: { x: 0, y: 0 },
			to: null,
		}
		assert.include(hint("line", { gesture: points }), "Escape or Enter to finish")
		const ending: CanvasViewportModel["gesture"] = {
			_tag: "Ending",
			id: "l",
			end: "to",
			current: { x: 0, y: 0 },
			onto: null,
		}
		assert.include(hint("select", { gesture: ending }), "keep the end off shapes")
		assert.include(hint("select", { gesture: resizing("a") }), "keep proportions")
		assert.include(hint("select", { gesture: resizing("p") }), "change the proportions")
		assert.include(hint("select", { editing: "a" }), "finish editing")
	})

	it("names the keys this person has, and no other system's", () => {
		const gesture: CanvasViewportModel["gesture"] = {
			_tag: "Ending",
			id: "l",
			end: "to",
			current: { x: 0, y: 0 },
			onto: null,
		}
		const said = (mac: boolean) => [
			hint("select", { gesture, mac }),
			hint("select", { editing: "a", mac }),
			hint("rect", { mac }),
			hint("select", { gesture: resizing("a"), mac }),
			hint("select", { selection: ["a"], mac }),
		]
		for (const line of said(true)) {
			assert.notMatch(line, /\b(?:Ctrl|Alt)\b/u)
		}
		for (const line of said(false)) {
			assert.notMatch(line, /\b(?:Cmd|Option)\b/u)
		}
		assert.include(hint("select", { gesture, mac: true }), "Hold Cmd to keep")
		assert.include(hint("select", { gesture, mac: false }), "Hold Ctrl to keep")
	})

	it("is on the board with each tool's key, and goes when it is turned off", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Board, props)
			const rectangle = HtmlLocator.role("button", { name: "Rectangle, 2 or R" })
			yield* page.expect(Locator.inside(rectangle, Locator.text("2"))).toExist()
			yield* page.click(rectangle)
			const line = Locator.text(hint("rect", { mac: isMac() }))
			yield* page.expect(line).toExist()
			yield* page.mounted(ReadChoices, { ...FIRST, hints: false })
			yield* page.expect(line).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is turned off and on in the board's menu", () => {
		const on = {
			toolLocked: false,
			locked: false,
			viewing: false,
			zen: false,
			background: null,
			empty: false,
			picked: false,
			phone: false,
		}
		const picked = { _tag: "RequestedToggle", value: "Show hints", checked: true } as const
		const sent = (hints: boolean) =>
			messageOf(mainParts({ ...on, choices: { ...FIRST, hints } }), picked)
		assert.deepInclude(sent(true), { _tag: "Chose", more: { hints: false } })
		assert.deepInclude(sent(false), { _tag: "Chose", more: { hints: true } })
	})
})
