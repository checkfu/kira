import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { aim } from "../src/ui/uicontext/components/canvas/Hit.ts"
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
	const asked: Array<string> = []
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
			if (event._tag === "RequestedMenu") {
				asked.push(String(event.target))
			}
			state = answerCanvas(state, event, "t")
		}
	}
	const press = (x: number, y: number, clicks = 1, touch = false) =>
		send({
			_tag: "PressedPointer",
			by: "mouse",
			x,
			y,
			button: 0,
			clicks,
			...(touch && { touch }),
			...keys,
		})
	const move = (x: number, y: number, pressed = true) =>
		send({ _tag: "MovedPointer", by: "mouse", x, y, pressed, ...keys })
	const release = (x: number, y: number) => send({ _tag: "ReleasedPointer", x, y, ...keys })
	return {
		send,
		move,
		click: (x: number, y: number, clicks = 1, touch = false) => {
			press(x, y, clicks, touch)
			release(x, y)
		},
		drag: (from: readonly [number, number], to: readonly [number, number]) => {
			press(...from)
			move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2)
			move(...to)
			release(...to)
		},
		state: () => state,
		model: () => model,
		/** the targets the menu was asked for, in order */
		asked: () => asked,
	}
}

const on = (more: Partial<Shape>, x: number, y: number) =>
	aim(
		indexScene([{ ...round, ...more }]),
		{ x: 0, y: 0, zoom: 1 },
		{ x, y },
		{
			tool: "select",
			fine: true,
			shift: false,
			selection: [],
			scope: null,
			deep: false,
			sketch: true,
			edit: true,
			double: false,
			handles: null,
		},
	)._tag === "Shape"

describe("an empty shape on a whiteboard", () => {
	it("is looked through, to the box inside it", () => {
		const made = board()
		made.move(180, 180, false)
		assert.strictEqual(made.model().hover, "a")
		made.click(180, 180)
		assert.deepStrictEqual(made.state().selection, ["a"])
		// where it holds something, the click picks the container and its own stay in reach
		made.click(300, 350)
		assert.deepStrictEqual(made.state().selection, ["round"])
	})

	it("is picked by its edge, from just beside it too, and further with a finger", () => {
		const made = board()
		made.click(102, 250)
		assert.deepStrictEqual(made.state().selection, ["round"])
		made.click(700, 700)
		made.click(97, 250)
		assert.deepStrictEqual(made.state().selection, ["round"])
		made.click(700, 700)
		// inside it, the click picks it: a container drawn round things
		made.click(110, 250)
		assert.deepStrictEqual(made.state().selection, ["round"])
		made.click(700, 700)
		made.click(110, 250, 1, true)
		assert.deepStrictEqual(made.state().selection, ["round"])
	})

	it("is picked from the inside with a color or words, and is dragged by its middle once picked", () => {
		const colored = board([...boxes, { ...round, ...filled }])
		colored.click(300, 350)
		assert.deepStrictEqual(colored.state().selection, ["round"])
		const words = shape("words", 250, 240, 100, 24, {
			kind: "text",
			parent: "round",
			text: "Plan",
			strokes: [],
		})
		const worded = board([...scene, words])
		worded.click(300, 350)
		assert.deepStrictEqual(worded.state().selection, ["round"])
		const made = board()
		made.click(102, 250)
		made.drag([300, 350], [350, 380])
		const moved = made.state().shapes.find((each) => each.id === "round")
		assert.deepStrictEqual([moved?.x, moved?.y], [150, 130])
	})

	it("starts its words with a double-click inside it", () => {
		const made = board()
		made.click(300, 350)
		made.click(300, 350, 2)
		const added = made.state().shapes.find((each) => each.kind === "text")
		assert.strictEqual(added?.parent, "round")
		assert.strictEqual(made.model().editing, added?.id)
	})

	it("opens the menu for what is under it", () => {
		const made = board()
		made.move(180, 180, false)
		made.send({ _tag: "OpenedMenu", x: 180, y: 180, mod: false })
		assert.deepStrictEqual(made.state().selection, ["a"])
	})

	it("keeps what is picked when the menu is opened inside it", () => {
		const made = board()
		made.click(180, 180)
		made.send({ _tag: "OpenedMenu", x: 180, y: 180, mod: false })
		assert.deepStrictEqual(made.state().selection, ["a"])
		assert.deepStrictEqual(made.asked(), ["a"])
		// and on the room inside the selection's box that no shape fills
		made.send({ _tag: "OpenedMenu", x: 195, y: 205, mod: false })
		assert.deepStrictEqual(made.state().selection, ["a"])
		assert.deepStrictEqual(made.asked(), ["a", "a"])
	})

	it("is found on the line of an ellipse, a diamond and a turned box", () => {
		assert.isTrue(on({ kind: "ellipse" }, 300, 101))
		// an empty shape that holds nothing is picked from its middle, like a filled one
		assert.isTrue(on({ kind: "ellipse" }, 300, 250))
		// …but not across the box it is drawn in: the corner of an ellipse's box is outside it
		assert.isFalse(on({ kind: "ellipse" }, 110, 110))
		assert.isTrue(on({ kind: "diamond" }, 200, 175))
		assert.isTrue(on({ kind: "diamond" }, 300, 250))
		// turned a quarter, its long sides stand at x 150 and 450; alone, its middle picks it too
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
		made.drag([130, 130], [330, 230])
		assert.deepStrictEqual(made.state().selection, ["a", "b"])
		made.click(700, 700)
		made.drag([130, 130], [280, 230])
		assert.deepStrictEqual(made.state().selection, ["a"])
	})

	it("selects whatever it touches when asked to", () => {
		const made = board(scene, "touched")
		made.drag([130, 130], [280, 230])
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

describe("a box that holds a sticky or a picture", () => {
	// what a box holds gives it an inside of its own, the way bound words do: a press there takes
	// the box itself, though a thing of another's lies under it
	const holding = (kind: Shape["kind"]) => {
		const held: Shape = {
			id: "held",
			kind,
			name: "held",
			parent: "holder",
			x: 300,
			y: 300,
			w: 60,
			h: 60,
			...(kind === "sticky" ? { text: "Stick" } : {}),
		}
		return [shape("holder", 250, 250, 200, 160), shape("under", 260, 260, 60, 60, filled), held]
	}
	it("is carried by a drag from its own inside, though a thing of another's lies under it", () => {
		for (const kind of ["sticky", "image"] as const) {
			const made = board(holding(kind))
			made.drag([430, 390], [470, 410])
			assert.deepStrictEqual(made.state().selection, ["holder"], kind)
			const holder = made.state().shapes.find((each) => each.id === "holder")
			assert.deepStrictEqual(holder && [holder.x, holder.y], [290, 270], kind)
		}
	})
})
