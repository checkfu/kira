import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { aimedAt } from "../src/ui/uicontext/components/canvas/Hit.ts"
import type { MarqueeTakes } from "../src/ui/uicontext/components/canvas/Hit.ts"
import { indexScene } from "../src/ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { answerCanvas, canvasState } from "../src/ui/uicontext/components/canvas/Editor.ts"
import { reduce } from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import type {
	CanvasViewportMessage,
	CanvasViewportModel,
} from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import { Board } from "../src/whiteboard/Board.ts"
import { FIRST, ReadChoices } from "../src/whiteboard/Choices.ts"
import { mainParts } from "../src/whiteboard/MainMenu.ts"
import { entriesOf } from "../src/whiteboard/MenuParts.ts"
import { world } from "./world.ts"

// A large empty rectangle drawn round three boxes, over them: what is inside it stays in reach.

const keys = { shift: false, alt: false, mod: false }
const shape = (
	id: string,
	x: number,
	y: number,
	w: number,
	h: number,
	more: Partial<Shape> = {},
): Shape => ({
	id,
	kind: "rect",
	name: id,
	parent: null,
	x,
	y,
	w,
	h,
	strokes: [{ id: `${id}-s`, color: "#1E1E1E" }],
	...more,
})
const filled = { fills: [{ id: "f", color: "#FFC9C9" }] }
const boxes = [
	shape("a", 150, 150, 60, 60, filled),
	shape("b", 250, 150, 60, 60, filled),
	shape("c", 350, 150, 60, 60, filled),
]
const round = shape("round", 100, 100, 400, 300)
const scene = [...boxes, round]

const board = (
	shapes: ReadonlyArray<Shape> = scene,
	marquee: MarqueeTakes = "enclosed",
	tool = "select" as const,
) => {
	let state = canvasState(shapes)
	let model: CanvasViewportModel = {
		camera: { x: 0, y: 0, zoom: 1 },
		size: { w: 1000, h: 800 },
		gesture: { _tag: "Idle" },
		hover: null,
		pointer: null,
		space: false,
		alt: false,
		scope: null,
		editing: null,
		draft: "",
		holdDraft: false,
		revealed: null,
		pendingReveal: null,
		trail: [],
		nonce: "t",
		counter: 0,
	}
	const send = (message: CanvasViewportMessage) => {
		const result = reduce(
			{
				label: "Board",
				shapes: state.shapes,
				selection: state.selection,
				tool,
				sketch: true,
				marquee,
				idPrefix: "t",
			},
			model,
			message,
		)
		model = result.model
		for (const event of result.events) {
			state = answerCanvas(state, event, "t")
		}
	}
	// `seen`: the shape the browser finds under the pointer, the one drawn on top
	const press = (x: number, y: number, seen: string | null, clicks = 1, touch = false) =>
		send({
			_tag: "PressedPointer",
			x,
			y,
			button: 0,
			clicks,
			target: seen,
			handle: null,
			label: false,
			...(touch && { touch }),
			...keys,
		})
	const move = (x: number, y: number, seen: string | null, pressed = true) =>
		send({ _tag: "MovedPointer", x, y, target: seen, pressed, ...keys })
	const release = (x: number, y: number, seen: string | null) =>
		send({ _tag: "ReleasedPointer", x, y, target: seen, ...keys })
	return {
		send,
		move,
		click: (x: number, y: number, seen: string | null, clicks = 1, touch = false) => {
			press(x, y, seen, clicks, touch)
			release(x, y, seen)
		},
		drag: (from: readonly [number, number], to: readonly [number, number], seen: string | null) => {
			press(...from, seen)
			move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, seen)
			move(...to, seen)
			release(...to, seen)
		},
		state: () => state,
		model: () => model,
	}
}

const on = (more: Partial<Shape>, x: number, y: number) =>
	aimedAt(indexScene([{ ...round, ...more }]), "round", { x, y }, { zoom: 1, picked: [] }) ===
	"round"

describe("an empty shape on a whiteboard", () => {
	it("is looked through, to the box inside it", () => {
		const made = board()
		made.move(180, 180, "round", false)
		assert.strictEqual(made.model().hover, "a")
		made.click(180, 180, "round")
		assert.deepStrictEqual(made.state().selection, ["a"])
		// where it holds nothing, nothing is picked
		made.click(300, 350, "round")
		assert.deepStrictEqual(made.state().selection, [])
	})

	it("is picked by its edge, from just beside it too, and further with a finger", () => {
		const made = board()
		made.click(102, 250, "round")
		assert.deepStrictEqual(made.state().selection, ["round"])
		made.click(700, 700, null)
		made.click(97, 250, null)
		assert.deepStrictEqual(made.state().selection, ["round"])
		made.click(700, 700, null)
		made.click(110, 250, "round")
		assert.deepStrictEqual(made.state().selection, [])
		made.click(110, 250, "round", 1, true)
		assert.deepStrictEqual(made.state().selection, ["round"])
	})

	it("is picked from the inside with a color or words, and is dragged by its middle once picked", () => {
		const colored = board([...boxes, { ...round, ...filled }])
		colored.click(300, 350, "round")
		assert.deepStrictEqual(colored.state().selection, ["round"])
		const words = shape("words", 250, 240, 100, 24, {
			kind: "text",
			parent: "round",
			text: "Plan",
			strokes: [],
		})
		const worded = board([...scene, words])
		worded.click(300, 350, "round")
		assert.deepStrictEqual(worded.state().selection, ["round"])
		const made = board()
		made.click(102, 250, "round")
		made.drag([300, 350], [350, 380], "round")
		const moved = made.state().shapes.find((each) => each.id === "round")
		assert.deepStrictEqual([moved?.x, moved?.y], [150, 130])
	})

	it("starts its words with a double-click inside it", () => {
		const made = board()
		made.click(300, 350, "round")
		made.click(300, 350, "round", 2)
		const added = made.state().shapes.find((each) => each.kind === "text")
		assert.strictEqual(added?.parent, "round")
		assert.strictEqual(made.model().editing, added?.id)
	})

	it("opens the menu for what is under it", () => {
		const made = board()
		made.move(180, 180, "round", false)
		made.send({ _tag: "OpenedMenu", target: "round", mod: false })
		assert.deepStrictEqual(made.state().selection, ["a"])
	})

	it("is found on the line of an ellipse, a diamond and a turned box", () => {
		assert.isTrue(on({ kind: "ellipse" }, 300, 101))
		assert.isFalse(on({ kind: "ellipse" }, 300, 250))
		assert.isFalse(on({ kind: "ellipse" }, 110, 110))
		assert.isTrue(on({ kind: "diamond" }, 200, 175))
		assert.isFalse(on({ kind: "diamond" }, 300, 250))
		// turned a quarter, its long sides stand at x 150 and 450
		assert.isTrue(on({ rotation: 90 }, 151, 250))
		assert.isFalse(on({ rotation: 90 }, 101, 250))
	})
})

const checked = (name: string) =>
	HtmlLocator.role("menuitemradio", { name }).pipe(
		Locator.and(Locator.attr("aria-checked", "true")),
	)

const opened = <Model, Msg, Events, Props>(page: HtmlPlay.HtmlPlay<Model, Msg, Events, Props>) =>
	Effect.gen(function* () {
		yield* page.click(HtmlLocator.role("button", { name: "Board menu" }))
		yield* TestHost.settle
		yield* page.fire(HtmlLocator.role("menuitem", { name: "Preferences" }), "keydown", {
			key: "ArrowRight",
		})
		yield* TestHost.settle
	})

// SEEN: the menu showed "Wrap" and "Overlap" under a rule, and nothing said of what
describe("a choice in the board's menu", () => {
	const within = (label: string) =>
		entriesOf(
			mainParts({
				choices: FIRST,
				toolLocked: false,
				locked: false,
				viewing: false,
				zen: false,
				empty: false,
				background: null,
				picked: false,
				phone: false,
			}),
		).flatMap((entry) =>
			entry._tag === "Submenu" && entry.label === label
				? entry.entries.flatMap((each) => (each._tag === "Radio" ? [[each.group, each.label]] : []))
				: [],
		)

	it("is headed by what it is about", () => {
		assert.deepStrictEqual(within("Preferences"), [["Select on", "Select on"]])
	})

	it("has no heading where the menu it is in says the same", () => {
		assert.deepStrictEqual(within("Canvas background"), [["Canvas background", undefined]])
	})
})

describe("a drag over the board", () => {
	it("selects what it goes round, and not what it only touches", () => {
		const made = board()
		made.drag([130, 130], [330, 230], "round")
		assert.deepStrictEqual(made.state().selection, ["a", "b"])
		made.click(700, 700, null)
		made.drag([130, 130], [280, 230], "round")
		assert.deepStrictEqual(made.state().selection, ["a"])
	})

	it("selects whatever it touches when asked to", () => {
		const made = board(scene, "touched")
		made.drag([130, 130], [280, 230], "round")
		assert.deepStrictEqual(made.state().selection, ["a", "b", "round"])
	})

	it("is set in the board's menu and kept for the next board", async () => {
		const { layer } = world(() => {})
		const kept = new Map<string, string>()
		Object.assign(globalThis, {
			localStorage: {
				getItem: (key: string) => kept.get(key) ?? null,
				setItem: (key: string, value: string) => void kept.set(key, value),
				removeItem: (key: string) => void kept.delete(key),
			},
		})
		const props = {
			id: "w",
			label: "Board",
			shapes: scene,
			mark: 1,
			sending: false,
			peers: [],
			pins: [],
			shown: null,
			locked: false,
			prefix: "t",
		}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Board, props)
			yield* page.mounted(ReadChoices, { ...FIRST, grid: false, marquee: "enclosed" })
			yield* opened(page)
			yield* page.expect(checked("Wrap")).toExist()
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "Overlap" }))
			yield* TestHost.settle
			assert.strictEqual(kept.get("whiteboard-marquee"), "touched")
			const next = yield* HtmlPlay.make(Board, props)
			yield* next.mounted(ReadChoices, { ...FIRST, grid: false, marquee: "touched" })
			yield* opened(next)
			yield* next.expect(checked("Overlap")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(layer),
			Effect.ensuring(Effect.sync(() => Reflect.deleteProperty(globalThis, "localStorage"))),
			Effect.runPromise,
		)
	})
})
