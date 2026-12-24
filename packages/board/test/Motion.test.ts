import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { apply, empty, motionsOf } from "../src/Canvas.ts"
import type { Canvas, Op } from "../src/Canvas.ts"
import { aloneHtml, fromHtml, picturesHtml, readStyles } from "../src/CanvasHtml.ts"
import { layerReact } from "../src/CanvasReact.ts"
import { classesOf, layerTailwind } from "../src/CanvasTailwind.ts"
import { undoneOver } from "../src/CanvasUndo.ts"
import { wholeCanvasOps } from "../src/DesignWrites.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import type { MotionSteps } from "../src/Motion.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const SPIN = [{ at: 100, styles: { rotate: "360deg" } }]
const FADE = [
	{ at: 0, styles: { opacity: "0" } },
	{ at: 100, styles: { opacity: "1" } },
]
const add = (layer: string, parent: string | null, styles: Record<string, string> = {}): Op => ({
	id: `add-${layer}`,
	_tag: "AddLayer",
	layer,
	kind: "frame",
	home: parent === null ? { page: "p" } : { parent },
	place: `p${layer}`,
	name: layer,
	styles,
})
const outcomes = (canvas: Canvas, ops: ReadonlyArray<Op>) => {
	let now = canvas
	const said = ops.map((op) => {
		const result = apply(now, op)
		now = result.canvas
		return result.outcome
	})
	return { canvas: now, said }
}
const START = outcomes(empty, [
	{ id: "page", _tag: "AddPage", page: "p", name: "One", place: "k" },
	{ id: "spin", _tag: "SetMotion", motion: "spin", steps: SPIN },
	{ id: "fade", _tag: "SetMotion", motion: "fade-in", steps: FADE },
	add("card", null),
	add("loader", "card", {
		"animation-name": "spin",
		"animation-duration": "1s",
		"animation-timing-function": "linear",
		"animation-iteration-count": "infinite",
	}),
]).canvas
const layerOf = (canvas: Canvas, id: string) => {
	const layer = canvas.layers.get(id)
	if (layer === undefined) {
		throw new Error(`no ${id}`)
	}
	return layer
}

describe("a design's motions", () => {
	it("are steps in order, and a layer plays only one that is there", () => {
		const motion = (id: string, steps: MotionSteps | null, name = "wide"): Op => ({
			id,
			_tag: "SetMotion",
			motion: name,
			steps,
		})
		const play = (id: string, prop: string, value: string | null): Op => ({
			id,
			_tag: "SetStyle",
			layer: "card",
			prop,
			value,
		})
		const { said, canvas } = outcomes(START, [
			motion("1", [
				{ at: 50, styles: { rotate: "1deg" } },
				{ at: 50, styles: { rotate: "2deg" } },
			]),
			motion("2", []),
			motion("3", [{ at: 101, styles: { rotate: "1deg" } }]),
			motion("4", [{ at: 0, styles: { rotate: "1deg", position: "absolute" } }]),
			motion("5", SPIN, "none"),
			play("6", "animation-name", "spin, nope"),
			play("7", "hover:animation-name", "nope"),
			play("8", "hover:animation-name", "fade-in"),
			motion("9", null, "fade-in"),
			play("10", "hover:animation-name", null),
			motion("11", null, "fade-in"),
			play("12", "animation-name", "fade-in"),
			motion("13", null, "spin"),
		])
		assert.deepStrictEqual(said, [
			"BadStyle",
			"BadStyle",
			"BadStyle",
			"BadStyle",
			"BadValue",
			"NoMotion",
			"NoMotion",
			"applied",
			"MotionInUse",
			"applied",
			"applied",
			"NoMotion",
			"MotionInUse",
		])
		assert.deepStrictEqual(
			motionsOf(canvas).map(({ name }) => name),
			["spin"],
		)
	})

	it("come and go with an undo in an order each op is taken in", () => {
		const gone = outcomes(START, [
			{ id: "off", _tag: "SetStyle", layer: "loader", prop: "animation-name", value: null },
			{ id: "del", _tag: "SetMotion", motion: "spin", steps: null },
		]).canvas
		const back = undoneOver(START, gone, gone, "u", () => false)
		assert.strictEqual(back.leftAlone, 0)
		assert.strictEqual(layerOf(back.canvas, "loader").styles.get("animation-name"), "spin")
		const again = undoneOver(gone, back.canvas, back.canvas, "r", () => false)
		assert.strictEqual(again.leftAlone, 0)
		assert.isFalse(motionsOf(again.canvas).some(({ name }) => name === "spin"))
	})

	it("go with a copy of the design", () => {
		const copy = outcomes(empty, wholeCanvasOps(START, empty, "c"))
		assert.isTrue(copy.said.every((outcome) => outcome === "applied"))
		assert.deepStrictEqual(motionsOf(copy.canvas), motionsOf(START))
	})
})

describe("a motion in what is written out", () => {
	const loader = layerOf(START, "loader")

	it("is keyframes beside the layer that plays it, and no other", () => {
		const html = aloneHtml(START, layerOf(START, "card"))
		assert.include(html, "@keyframes spin {\n  100% { rotate: 360deg; }\n}")
		assert.notInclude(html, "fade-in")
		assert.include(layerReact(START, loader), "@keyframes spin")
		// a picture holds still, and carries nothing but the layers
		assert.notInclude(picturesHtml(START, layerOf(START, "card")), "@keyframes")
	})

	it("is one class of Tailwind's, with its keyframes to add to the style sheet", () => {
		const code = layerTailwind(START, loader)
		assert.include(code, "animate-[spin_1s_linear_infinite]")
		assert.include(code, "@keyframes spin")
		const classes = (css: string) => classesOf(readStyles(css, () => true).styles).classes.join(" ")
		assert.strictEqual(
			classes("animation: fade-in 300ms 1s both, spin 2s infinite"),
			"animate-[fade-in_300ms_1s_both,spin_2s_infinite]",
		)
		assert.strictEqual(classes("animation-name: spin"), "[animation-name:spin]")
	})

	it("is read back from the HTML it was written in", () => {
		const read = fromHtml(aloneHtml(START, loader))
		assert.isObject(read)
		assert.deepStrictEqual(typeof read === "string" ? [] : read.motions, [
			{ name: "spin", steps: SPIN },
		])
	})
})

describe("motions at the door", () => {
	const ADA = "ada@example.com"
	const CLAUDE = `agent_${"c".repeat(32)}`
	const working = () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.bots.connect(CLAUDE, "Claude", person(ADA, 1), { trusted: true })
		let ids = 0
		const call: DoorCall = {
			actor: { by: CLAUDE, kind: "agent", for: ADA, door: "mcp", at: 1_800_000_000_000 },
			link: (path) => `https://app.example${path}`,
			newId: (type) => `${type}_${(ids += 1)}`,
		}
		const { act } = makeDoor(board, false)
		let keys = 0
		const run = (command: Parameters<typeof act>[0]["command"], input: unknown) =>
			act({ command, input, key: `k${(keys += 1)}` }, call)
		const refusedBy = (command: Parameters<typeof act>[0]["command"], input: unknown) => {
			const result = answering(() => {
				run(command, input)
			})
			return Result.isFailure(result) ? (result.failure.reason ?? "") : ""
		}
		return { board, run, refusedBy, design: run("DesignCreate", { title: "Probe" }).doc?.id ?? "" }
	}

	it("are set, played, and deleted once nothing plays them, each refusal saying why", () => {
		const { board, run, refusedBy, design } = working()
		run("DesignDraw", {
			design,
			html: `<div data-name="Card" style="width: 200px"><p>Hello</p></div>`,
		})
		const canvas = () => board.designs.canvas(design)
		const card = [...canvas().layers.values()].find((each) => each.name === "Card")?.id ?? ""
		assert.include(
			refusedBy("DesignChange", { design, layer: card, styles: { animation: "spin 1s" } }),
			"no motion of that name",
		)
		assert.include(
			refusedBy("DesignSetMotion", {
				design,
				motion: "spin",
				steps: [{ at: 100, styles: { rotate: "fast" } }],
			}),
			"at 100%: rotate: fast",
		)
		run("DesignSetMotion", {
			design,
			motion: "spin",
			steps: [{ at: 100, styles: { rotate: "360deg", padding: "4px" } }],
		})
		assert.deepInclude(canvas().motions.get("spin")?.steps[0]?.styles, { "padding-left": "4px" })
		run("DesignChange", {
			design,
			layer: card,
			styles: { animation: "spin 1s linear infinite" },
		})
		assert.include(
			refusedBy("DesignSetMotion", { design, motion: "spin" }),
			`1 layer plays spin: Card (${card})`,
		)
		run("DesignChange", { design, layer: card, styles: { "animation-name": null } })
		run("DesignSetMotion", { design, motion: "spin" })
		assert.isEmpty(motionsOf(canvas()))
		assert.include(refusedBy("DesignSetMotion", { design, motion: "spin" }), "no motion named spin")
	})

	it("come with HTML that has their keyframes, and one it has none of is left out and named", () => {
		const { board, run, design } = working()
		run("DesignSetMotion", { design, motion: "fade-in", steps: SPIN })
		const answer = run("DesignDraw", {
			design,
			html: `<style>@keyframes fadeIn { from { opacity: 0 } to { opacity: 1 } } @keyframes unused { to { opacity: 1 } }</style>
<div data-name="Card" style="width: 200px; animation: fadeIn 300ms ease-out"><div data-name="Lost" style="width: 20px; animation: gone 1s"></div></div>`,
		})
		assert.include(answer.done, "the motion gone, which the design has none of")
		const canvas = board.designs.canvas(design)
		const named = (name: string) =>
			[...canvas.layers.values()].find((each) => each.name === name)?.styles.get("animation-name")
		// the design's own fade-in is another: what is drawn plays its own
		assert.strictEqual(named("Card"), "fade-in-2")
		assert.strictEqual(named("Lost"), "none")
		assert.deepStrictEqual(canvas.motions.get("fade-in-2")?.steps, FADE)
		assert.deepStrictEqual(canvas.motions.get("fade-in")?.steps, SPIN)
		assert.isFalse(canvas.motions.has("unused"))
	})
})
