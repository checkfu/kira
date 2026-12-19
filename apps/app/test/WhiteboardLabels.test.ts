import { assert, describe, it } from "vitest"
import { answerCanvas, canvasState } from "../src/ui/uicontext/components/canvas/Editor.ts"
import type { CanvasState } from "../src/ui/uicontext/components/canvas/Editor.ts"
import { sceneToSvg } from "../src/ui/uicontext/components/canvas/Export.ts"
import { LABEL_PADDING, labelLines } from "../src/ui/uicontext/components/canvas/Labels.ts"
import { textWidth, wrapLines } from "../src/ui/uicontext/components/canvas/Measure.ts"
import {
	applyChanges,
	patch,
	resizeChanges,
	settle,
} from "../src/ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { previewOf, reduce } from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import type {
	CanvasViewportMessage,
	CanvasViewportModel,
	CanvasViewportProps,
} from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import {
	applyPick,
	boardStyle,
	styleRows,
	styleTargets,
} from "../src/ui/uicontext/components/whiteboard/style.ts"
import { changesBetween } from "../src/whiteboard/Sync.ts"

// The words inside a whiteboard's shape: they wrap to it, it grows to hold them, and they stay
// in it however it is moved or sized. No font is at hand here, so an average letter is 0.52 of
// the font's size: at 20, a line of 150 holds 14 letters.

const LONG = "A fairly long label that should wrap inside the box"

const font = {
	family: "hand",
	size: 20,
	weight: 400,
	lineHeight: 1.3,
	letterSpacing: 0,
	align: "center" as const,
}

const holder = (kind: Shape["kind"], more: Partial<Shape> = {}): Shape => ({
	id: "a",
	kind,
	name: "Box",
	parent: null,
	x: 100,
	y: 100,
	w: 160,
	h: 100,
	...more,
})

const words = (text: string, more: Partial<Shape> = {}): Shape => ({
	id: "t",
	kind: "text",
	name: "Label",
	parent: "a",
	x: 108,
	y: 137,
	w: 144,
	h: 26,
	text,
	font,
	...more,
})

const find = (shapes: ReadonlyArray<Shape>, id: string) => {
	const shape = shapes.find((each) => each.id === id)
	if (shape === undefined) {
		throw new Error(`no shape ${id}`)
	}
	return shape
}

const sized = (shapes: ReadonlyArray<Shape>, w: number, h: number) => {
	const a = find(shapes, "a")
	return applyChanges(shapes, [resizeChanges(shapes, ["a"], a, { x: a.x, y: a.y, w, h })])
}

/** A label's place in its shape: the room left, right, above and below it. */
const room = (shapes: ReadonlyArray<Shape>) => {
	const a = find(shapes, "a")
	const t = find(shapes, "t")
	return {
		left: t.x - a.x,
		right: a.x + a.w - t.x - t.w,
		above: t.y - a.y,
		below: a.y + a.h - t.y - t.h,
	}
}

describe("lines", () => {
	const face = { ...font, size: 10 }
	it("break at spaces, after a hyphen, and in a word only when it is wider than the line", () => {
		// 52 wide at 5.2 a letter: ten letters
		assert.deepStrictEqual(wrapLines("one two three four", 52, face), ["one two", "three four"])
		assert.deepStrictEqual(wrapLines("a well-known thing", 52, face), ["a well-", "known", "thing"])
		assert.deepStrictEqual(wrapLines("extraordinarily", 52, face), ["extraordin", "arily"])
		assert.deepStrictEqual(wrapLines("one\n\ntwo", 52, face), ["one", "", "two"])
		assert.deepStrictEqual(wrapLines("", 52, face), [""])
	})
})

// the row is there for a shape with words, and not for a bare one or a text of its own
const row = (all: ReadonlyArray<Shape>, id: string) =>
	styleRows("select", [find(all, id)], styleTargets(all, [id])).valign

describe("words in a shape", () => {
	it("wrap inside it, and it grows down to hold them", () => {
		for (const kind of ["rect", "ellipse", "diamond"] as const) {
			const shapes = settle([holder(kind), words(LONG)])
			const a = find(shapes, "a")
			assert.deepStrictEqual([a.x, a.y, a.w], [100, 100, 160], kind)
			assert.isAbove(a.h, 100, kind)
			const { left, right, above, below } = room(shapes)
			assert.isAtLeast(Math.min(left, right, above, below), LABEL_PADDING, kind)
			assert.isAtMost(Math.abs(left - right), 1, kind)
			assert.isAtMost(Math.abs(above - below), 1, kind)
		}
	})

	it("leave a shape tall enough as it was", () => {
		const shapes = settle([holder("rect"), words("Login")])
		assert.strictEqual(find(shapes, "a").h, 100)
		assert.deepStrictEqual(room(shapes), { left: 5, right: 5, above: 37, below: 37 })
	})

	it("wrap less in a wider shape and more in a narrower one, which grows", () => {
		const start = settle([holder("rect"), words(LONG)])
		const wide = sized(start, 800, 100)
		assert.strictEqual(find(wide, "t").h, 26)
		assert.strictEqual(find(wide, "a").h, 100)
		const narrow = sized(wide, 120, 100)
		assert.isAbove(find(narrow, "t").h, find(start, "t").h)
		assert.strictEqual(find(narrow, "a").h, find(narrow, "t").h + LABEL_PADDING * 2)
	})

	it("sit at the top, the middle or the bottom, as picked", () => {
		const shapes = settle([holder("rect"), words("Login")])
		const picked = (valign: "top" | "bottom") =>
			room(
				applyChanges(
					shapes,
					applyPick(boardStyle, shapes, ["a"], { _tag: "valign", valign }).changes,
				),
			)
		assert.strictEqual(picked("top").above, LABEL_PADDING)
		assert.strictEqual(picked("bottom").below, LABEL_PADDING)
		assert.strictEqual(row(shapes, "a"), true)
		assert.strictEqual(row([holder("rect")], "a"), false)
		assert.strictEqual(row([words("Note", { parent: null })], "t"), false)
	})

	it("turn with the shape, whose top edge stays put as it grows", () => {
		const turned = settle([holder("rect", { rotation: 180 }), words(LONG, { rotation: 180 })])
		const a = find(turned, "a")
		// turned upside down, the top edge is the lower one on the board
		assert.closeTo(a.y + a.h, 200, 0.01)
		assert.strictEqual(find(turned, "t").rotation, undefined)
	})

	it("are left alone when the shape holds two texts, or a frame holds the text", () => {
		const two = [holder("rect"), words("One"), words("Two", { id: "u" })]
		assert.strictEqual(settle(two), two)
		const framed = [holder("frame"), words(LONG)]
		assert.strictEqual(settle(framed), framed)
	})

	it("are told to the board only when they changed", () => {
		// kept by an older page: the words out of place, and nobody has touched them since
		const taken = settle([holder("rect"), words(LONG), holder("rect", { id: "b", x: 600 })])
		const moved = applyChanges(taken, [patch([{ id: "b", patch: { x: 640 } }])])
		assert.deepStrictEqual(changesBetween(taken, moved), [
			{ _tag: "Patch", patches: [{ id: "b", patch: { x: 640 } }] },
		])
	})

	it("break in a picture of the board as they do on it, turned with their shape", () => {
		const shapes = settle([holder("rect", { rotation: 30 }), words(LONG)])
		const t = find(shapes, "t")
		const svg = sceneToSvg(shapes, { sketch: true, background: null })?.svg ?? ""
		assert.strictEqual(svg.split("<tspan").length - 1, Math.round(t.h / 26))
		assert.include(svg, '<g transform="rotate(30 ')
	})
})

/** A canvas with one shape on it, worked by its messages. */
const worked = (shapes: ReadonlyArray<Shape>) => {
	let state: CanvasState = { ...canvasState(settle(shapes)), selection: ["a"] }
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
	const props = (): CanvasViewportProps => ({
		label: "Board",
		shapes: state.shapes,
		selection: state.selection,
		tool: "select",
		sketch: true,
		snap: false,
		idPrefix: "t",
	})
	return {
		send: (message: CanvasViewportMessage) => {
			const result = reduce(props(), model, message)
			model = result.model
			for (const event of result.events) {
				state = answerCanvas(state, event, "t")
			}
		},
		undo: () => {
			state = answerCanvas(state, { _tag: "RequestedUndo" }, "t")
		},
		shapes: () => state.shapes,
		shown: () => {
			const byId = new Map(state.shapes.map((each) => [each.id, each]))
			const children = new Map<string | null, ReadonlyArray<Shape>>([
				[null, state.shapes.filter((each) => (each.parent ?? null) === null)],
				["a", state.shapes.filter((each) => each.parent === "a")],
			])
			const now = previewOf(props(), { byId, children }, model.gesture)
			return state.shapes.map((each) => now.get(each.id) ?? each)
		},
	}
}

const keys = { shift: false, alt: false, mod: false }

describe("words typed into a shape", () => {
	it("grow it as they are kept, and one undo takes both back", () => {
		const made = worked([holder("rect"), words("Login")])
		made.send({ _tag: "PressedKey", key: "Enter", repeat: false, ...keys })
		made.send({ _tag: "UpdatedDraft", text: LONG })
		made.send({ _tag: "FinishedDraft" })
		assert.strictEqual(find(made.shapes(), "t").text, LONG)
		assert.isAbove(find(made.shapes(), "a").h, 100)
		made.undo()
		assert.strictEqual(find(made.shapes(), "t").text, "Login")
		assert.strictEqual(find(made.shapes(), "a").h, 100)
	})
})

describe("a shape pulled shorter than its words", () => {
	it("stops at them while dragged and once let go, the far side where it was", () => {
		for (const [from, by] of [
			[200, -80],
			[100, 60],
		] as const) {
			const made = worked([holder("rect"), words("One\nTwo\nThree")])
			const bottom = 200
			made.send({
				_tag: "PressedPointer",
				by: "mouse",
				x: 180,
				y: from,
				button: 0,
				clicks: 1,
				...keys,
			})
			const to = { x: 180, y: from + by }
			made.send({ _tag: "MovedPointer", by: "mouse", ...to, ...keys })
			const least = 3 * 26 + LABEL_PADDING * 2
			const during = find(made.shown(), "a")
			made.send({ _tag: "ReleasedPointer", ...to, ...keys })
			const after = find(made.shapes(), "a")
			for (const each of [during, after]) {
				assert.strictEqual(each.h, least, `from ${from}`)
				assert.strictEqual(from === 100 ? each.y + each.h : each.y, from === 100 ? bottom : 100)
			}
			assert.strictEqual(room(made.shapes()).above, LABEL_PADDING, `from ${from}`)
		}
	})
})

describe("a word in a diamond (KIR-1087)", () => {
	const diamond = holder("diamond", { w: 120, h: 100 })
	it("runs past the inner box, up to the shape's width, before it is broken", () => {
		// "Approved?" is 94 wide at 20; the box inside a diamond 120 wide holds 50
		assert.deepStrictEqual(labelLines(diamond, words("Approved?")), ["Approved?"])
		assert.deepStrictEqual(labelLines(diamond, words("Is it Approved?")), ["Is it", "Approved?"])
	})
	it("is broken only when it is wider than the shape itself", () => {
		assert.lengthOf(labelLines(diamond, words("Extraordinarily?")), 2)
	})
})

// SEEN in a browser (KIR-1238): "Approved?" in a diamond 120 by 90 stayed one word, but the
// diamond is narrower than that above and below its middle, so its outline crossed the letters.
// The shape grows down until each line fits inside the outline at its top and its bottom.
describe("a wide word in a diamond or an ellipse (KIR-1238)", () => {
	/** How far inside its outline each line's corners are, at worst: below 0 is outside. */
	const leastInside = (all: ReadonlyArray<Shape>) => {
		const a = find(all, "a")
		const t = find(all, "t")
		const lines = labelLines(a, t)
		const line = (t.font?.size ?? 16) * (t.font?.lineHeight ?? 1.4)
		const top = t.y + (t.h - lines.length * line) / 2
		const cy = a.y + a.h / 2
		return Math.min(
			...lines.flatMap((words, at) => {
				const half = Math.ceil(textWidth(words, t.font ?? font)) / 2
				return [top + at * line, top + (at + 1) * line].map((y) => {
					const v = Math.abs(y - cy) / (a.h / 2)
					const room =
						(a.w / 2) * (a.kind === "diamond" ? 1 - v : Math.sqrt(Math.max(0, 1 - v * v)))
					return room - half
				})
			}),
		)
	}

	for (const kind of ["diamond", "ellipse"] as const) {
		it(`keeps the lines inside the outline of each ${kind}, growing it down where they would cross`, () => {
			const shapes = settle([holder(kind, { w: 120, h: 90 }), words("Approved?", { font })])
			assert.deepStrictEqual(labelLines(find(shapes, "a"), find(shapes, "t")), ["Approved?"])
			assert.isAtLeast(leastInside(shapes), 0)
		})
	}

	it("grows the diamond to do it, and leaves one with short words the height it had", () => {
		const wide = settle([holder("diamond", { w: 120, h: 90 }), words("Approved?", { font })])
		assert.isAbove(find(wide, "a").h, 90)
		const shapes = settle([holder("diamond", { w: 160, h: 100 }), words("Done?", { font })])
		assert.strictEqual(find(shapes, "a").h, 100)
	})
})
