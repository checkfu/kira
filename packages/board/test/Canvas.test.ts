import { assert, describe, it } from "vitest"
import { drawnLayers } from "../src/Instances.ts"
import {
	apply,
	applyAll,
	checkStyle,
	DRAWN_APART,
	empty,
	layersIn,
	pageOf,
	pagesOf,
	PROPERTIES,
} from "../src/Canvas.ts"
import type { Canvas, Home, Layer, Op } from "../src/Canvas.ts"

// The canvas engine's rules, on op sequences made from a seed: the same seed makes the same
// sequence, so a failure names the seed that shows it.

/** A small seeded generator (mulberry32): numbers in [0, 1). */
const seeded = (seed: number) => {
	let state = seed >>> 0
	return () => {
		state = (state + 0x6d_2b_79_f5) >>> 0
		let mixed = state
		mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1)
		mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61)
		return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296
	}
}

const SEEDS = Array.from({ length: 200 }, (_, index) => index + 1)
const PAGES = ["p1", "p2"] as const
const LAYERS = ["a", "b", "c", "d"] as const
const KINDS = ["frame", "frame", "text", "image", "vector", "later-kind"] as const
const PLACES = ["1", "5", "5", "c", "z", "not a place"] as const
// a place, not a size: a size takes only lengths (StyleValues.ts), which would turn most of these away
const PROPS = [
	"left",
	"color",
	"display",
	"position",
	"background-image",
	"padding",
	"behavior",
] as const
const VALUES = [
	"10px",
	"red",
	"flex",
	"absolute",
	"fixed",
	'url("mine.png")',
	'url("https://elsewhere.example/x.png")',
	"url(mine.png)",
	"red; position: fixed",
	"expression(alert(1))",
	"calc(100% - 4px)",
] as const

/** This file's one image. */
const mayLoad = (address: string) => address === "mine.png"

/** Ops over two pages and four layers, many of them ones the engine must refuse, some sent twice. */
const sequence = (seed: number, length = 60): ReadonlyArray<Op> => {
	const next = seeded(seed)
	const pick = <A>(from: readonly [A, ...Array<A>]): A =>
		from[Math.floor(next() * from.length)] ?? from[0]
	const home = (): Home =>
		next() < 0.4
			? { page: pick(PAGES) }
			: next() < 0.15
				? // a drawn id: an instance's slot, which only a live instance's opening takes
					{ parent: `${pick(LAYERS)}${DRAWN_APART}${pick(LAYERS)}` }
				: { parent: pick(LAYERS) }
	// half the sequences start from a page with frames on it, so later ops meet layers that are there
	const ops: Array<Op> =
		seed % 2 === 0
			? [
					{ id: `${seed}:p`, _tag: "AddPage", page: "p1", name: "Page", place: "5" },
					{
						id: `${seed}:a`,
						_tag: "AddLayer",
						layer: "a",
						kind: "frame",
						home: { page: "p1" },
						place: "1",
					},
					{
						id: `${seed}:b`,
						_tag: "AddLayer",
						layer: "b",
						kind: "frame",
						home: { page: "p1" },
						place: "5",
					},
					{
						id: `${seed}:c`,
						_tag: "AddLayer",
						layer: "c",
						kind: "text",
						home: { parent: "a" },
						place: "5",
					},
				]
			: []
	let mastered: string | undefined
	for (let index = 0; index < length; index += 1) {
		const id = `${seed}:${index}`
		const roll = next()
		const [sent, ...others] = ops
		if (roll < 0.08 && sent !== undefined) {
			// a retry: the same op again
			ops.push(pick([sent, ...others]))
		} else if (roll < 0.18) {
			ops.push({ id, _tag: "AddPage", page: pick(PAGES), name: "Page", place: pick(PLACES) })
		} else if (roll < 0.24) {
			ops.push({
				id,
				_tag: "SetPage",
				page: pick(PAGES),
				slot: pick(["name", "place", "deleted"]),
				value: pick(["", "1", "5", "Renamed"]),
			})
		} else if (roll < 0.5) {
			ops.push({
				id,
				_tag: "AddLayer",
				layer: pick(LAYERS),
				kind: pick(KINDS),
				home: home(),
				place: pick(PLACES),
				styles: next() < 0.3 ? { [pick(PROPS)]: pick(VALUES) } : undefined,
			})
		} else if (roll < 0.7) {
			ops.push({ id, _tag: "MoveLayer", layer: pick(LAYERS), home: home(), place: pick(PLACES) })
		} else if (roll < 0.72) {
			ops.push({
				id,
				_tag: "SetLayer",
				layer: pick(LAYERS),
				slot: pick(["name", "content", "deleted"]),
				value: pick(["", "1", "words"]),
			})
		} else if (roll < 0.8) {
			// components, and instances of them: the layers name each other
			const component = next() < 0.4
			const layer = pick(LAYERS)
			const value = component ? pick(["", "1", "1"]) : pick(["", ...LAYERS])
			if (!component && value !== "") {
				mastered = value
				// the component is made one first, half the time: its instances then have a master
				if (next() < 0.5) {
					ops.push({
						id: `${id}c`,
						_tag: "SetLayer",
						layer: value,
						slot: "component",
						value: "1",
					})
				}
			}
			ops.push({
				id,
				_tag: "SetLayer",
				// the layer an instance names is unmade sometimes: that is refused while it is used
				layer:
					component && value === "" && mastered !== undefined && next() < 0.5 ? mastered : layer,
				slot: component ? "component" : "master",
				value,
			})
		} else if (roll < 0.9) {
			// an instance's change to what its component draws, at the first part of it: often
			// refused, since the layer named is not always an instance that draws such a part
			const layer = mastered ?? pick(LAYERS)
			const part = pick(LAYERS)
			const which = next()
			if (which < 0.15) {
				// a component's inputs, whole as the door writes them: often refused, since the
				// layer named is not always a component that draws what a prop names
				ops.push({
					id,
					_tag: "SetLayer",
					layer,
					slot: "props",
					value: JSON.stringify([{ _tag: "Text", id: "tone", name: "Tone", layer: pick(LAYERS) }]),
				})
			} else if (which < 0.3) {
				// an instance's value for a prop: refused unless its component declares one
				ops.push({
					id,
					_tag: "SetGiven",
					layer,
					part: "",
					prop: "tone",
					value: next() < 0.2 ? null : pick(["1", "words", ""]),
				})
			} else if (which < 0.45) {
				// a slot, on a frame inside a component
				ops.push({
					id,
					_tag: "SetLayer",
					layer: pick(LAYERS),
					slot: "opening",
					value: pick(["1", ""]),
				})
			} else if (next() < 0.5) {
				ops.push({
					id,
					_tag: "SetPartStyle",
					layer,
					part,
					prop: pick(["color", "width"]),
					value: next() < 0.2 ? null : pick(["red", "10px", ""]),
				})
			} else {
				ops.push({
					id,
					_tag: "SetPartLayer",
					layer,
					part,
					slot: pick(["content", "hidden", "master"]),
					value: next() < 0.15 ? null : pick(["words", "1", "", "a"]),
				})
			}
		} else {
			ops.push({
				id,
				_tag: "SetStyle",
				layer: pick(LAYERS),
				prop: pick(PROPS),
				value: next() < 0.15 ? null : pick(VALUES),
				strict: next() < 0.2,
				before: next() < 0.5 ? null : pick(VALUES),
			})
		}
	}
	return ops
}

/** Every canvas a sequence passes through, with the op that made it and what the engine said. */
const walk = (seed: number) => {
	const steps: Array<{ before: Canvas; op: Op; after: Canvas; outcome: string }> = []
	let canvas = empty
	for (const op of sequence(seed)) {
		const result = apply(canvas, op, mayLoad)
		steps.push({ before: canvas, op, after: result.canvas, outcome: result.outcome })
		canvas = result.canvas
	}
	return steps
}

const everyCanvas = (check: (canvas: Canvas, seed: number) => void) => {
	for (const seed of SEEDS) {
		for (const { after } of walk(seed)) {
			check(after, seed)
		}
	}
}

const colored = (canvas: Canvas, id: string, value: string) =>
	apply(canvas, { id, _tag: "SetPage", page: "p", slot: "background", value })

describe("the canvas engine's rules", () => {
	it("NoLayerInsideItself: from any layer, going up ends at a top layer", () => {
		everyCanvas((canvas, seed) => {
			for (const layer of canvas.layers.values()) {
				let at = layer
				let steps = 0
				while (at.parent !== null) {
					const parent = canvas.layers.get(at.parent)
					assert.isDefined(parent, `seed ${seed}: ${at.id} is in a layer that is not there`)
					at = parent
					steps += 1
					assert.isAtMost(steps, canvas.layers.size, `seed ${seed}: ${layer.id} is inside itself`)
				}
			}
		})
	})

	it("OnlyFramesHoldLayers: what a layer is in is a frame", () => {
		everyCanvas((canvas, seed) => {
			for (const layer of canvas.layers.values()) {
				if (layer.parent !== null) {
					assert.strictEqual(canvas.layers.get(layer.parent)?.kind, "frame", `seed ${seed}`)
					assert.isNull(layer.page, `seed ${seed}: a layer in a frame names no page of its own`)
				}
			}
		})
	})

	it("TopIsAFrame: a layer straight on a page is a frame, and the page is there", () => {
		everyCanvas((canvas, seed) => {
			for (const layer of canvas.layers.values()) {
				if (layer.parent === null) {
					assert.strictEqual(layer.kind, "frame", `seed ${seed}`)
					assert.isTrue(layer.page !== null && canvas.pages.has(layer.page), `seed ${seed}`)
					assert.strictEqual(pageOf(canvas, layer.id), layer.page ?? undefined)
				}
			}
		})
	})

	it("EveryStyleWasChecked: no layer holds a style the check would not let through", () => {
		everyCanvas((canvas, seed) => {
			for (const layer of canvas.layers.values()) {
				for (const [prop, value] of layer.styles) {
					assert.isTrue(checkStyle(prop, value, mayLoad), `seed ${seed}: ${prop}: ${value}`)
				}
			}
		})
	})

	it("KindNeverChanges: a layer keeps the kind it was added with", () => {
		for (const seed of SEEDS) {
			const kinds = new Map<string, string>()
			for (const { after } of walk(seed)) {
				for (const layer of after.layers.values()) {
					const first = kinds.get(layer.id) ?? layer.kind
					kinds.set(layer.id, first)
					assert.strictEqual(layer.kind, first, `seed ${seed}: ${layer.id}`)
				}
			}
		}
	})

	it("OpAppliesOnce: only an applied op changes the canvas, and sent again it changes nothing", () => {
		for (const seed of SEEDS) {
			for (const { before, op, after, outcome } of walk(seed)) {
				if (outcome === "applied") {
					assert.notStrictEqual(after, before)
					const again = apply(after, op, mayLoad)
					assert.strictEqual(again.outcome, "nothing", `seed ${seed}: ${op.id}`)
					assert.strictEqual(again.canvas, after)
				} else {
					assert.strictEqual(
						after,
						before,
						`seed ${seed}: ${op.id} was ${outcome} yet changed the canvas`,
					)
				}
			}
		}
	})

	it("NoInstanceDrawsItself: drawing every instance ends, each part drawn once", () => {
		everyCanvas((canvas, seed) => {
			const drawn = drawnLayers<ReadonlyMap<string, string>, Layer>(
				[...canvas.layers.values()],
				(component, own) => new Map([...component, ...own]),
				(under, change) => {
					const drawn =
						change === undefined ? new Map(under) : new Map([...under, ...Object.entries(change)])
					for (const [prop, value] of drawn) {
						if (value === "") {
							drawn.delete(prop)
						}
					}
					return drawn
				},
			)
			assert.strictEqual(new Set(drawn.map((layer) => layer.id)).size, drawn.length, `seed ${seed}`)
			for (const layer of drawn) {
				// a part drawn inside an instance never stands for the instance it is in
				const parts = layer.id.split("~")
				assert.strictEqual(new Set(parts).size, parts.length, `seed ${seed}: ${layer.id}`)
			}
		})
	})

	it("InstanceHoldsNothing: an instance is a frame, with no layers of its own", () => {
		everyCanvas((canvas, seed) => {
			for (const layer of canvas.layers.values()) {
				if (layer.master === null) {
					continue
				}
				assert.strictEqual(layer.kind, "frame", `seed ${seed}`)
				const own = [...canvas.layers.values()].filter(
					(each) => each.parent === layer.id && !each.deleted,
				)
				assert.deepStrictEqual(own, [], `seed ${seed}: ${layer.id}`)
			}
		})
	})
	it("NoLayerIsBoth: no layer is a component and an instance at once", () => {
		everyCanvas((canvas, seed) => {
			for (const layer of canvas.layers.values()) {
				assert.isTrue(!(layer.component && layer.master !== null), `seed ${seed}: ${layer.id}`)
			}
		})
	})

	it("the generated sequences reach every outcome, so the rules above were really tried", () => {
		const outcomes = new Set(SEEDS.flatMap((seed) => walk(seed).map((step) => step.outcome)))
		for (const outcome of [
			"applied",
			"nothing",
			"Changed",
			"NotThere",
			"AlreadyThere",
			"BadKind",
			"InsideItself",
			"NotAFrame",
			"TopNotAFrame",
			"BadStyle",
			"BadValue",
			"NotAComponent",
			"InInstance",
			"ComponentInInstance",
			"HasInstances",
		]) {
			assert.isTrue(outcomes.has(outcome), `no sequence was ever ${outcome}`)
		}
	})
})

/** A page with a frame on it, and a text in the frame. */
const small = applyAll(empty, [
	{ id: "1", _tag: "AddPage", page: "p", name: "Page 1", place: "5" },
	{ id: "2", _tag: "AddLayer", layer: "card", kind: "frame", home: { page: "p" }, place: "5" },
	{
		id: "3",
		_tag: "AddLayer",
		layer: "title",
		kind: "text",
		home: { parent: "card" },
		place: "5",
		content: "Hello",
	},
]).canvas

describe("the canvas engine", () => {
	it("two people changing different properties of one layer both keep their change", () => {
		const { canvas, outcomes } = applyAll(small, [
			{ id: "a", _tag: "SetStyle", layer: "title", prop: "color", value: "red" },
			{ id: "b", _tag: "SetStyle", layer: "title", prop: "font-size", value: "20px" },
		])
		assert.deepStrictEqual(outcomes, ["applied", "applied"])
		assert.deepStrictEqual(
			[...(canvas.layers.get("title")?.styles ?? [])],
			[
				["color", "red"],
				["font-size", "20px"],
			],
		)
	})

	it("the last writer of one property wins, and a strict op over a newer value is Changed", () => {
		const { canvas, outcomes } = applyAll(small, [
			{ id: "a", _tag: "SetStyle", layer: "title", prop: "color", value: "red" },
			{ id: "b", _tag: "SetStyle", layer: "title", prop: "color", value: "blue" },
			{
				id: "c",
				_tag: "SetStyle",
				layer: "title",
				prop: "color",
				value: null,
				strict: true,
				before: "red",
			},
			{
				id: "d",
				_tag: "SetStyle",
				layer: "title",
				prop: "color",
				value: null,
				strict: true,
				before: "blue",
			},
		])
		assert.deepStrictEqual(outcomes, ["applied", "applied", "Changed", "applied"])
		assert.isFalse(canvas.layers.get("title")?.styles.has("color"))
	})

	it("a frame cannot be moved into what is inside it", () => {
		const { canvas } = applyAll(small, [
			{
				id: "a",
				_tag: "AddLayer",
				layer: "inner",
				kind: "frame",
				home: { parent: "card" },
				place: "7",
			},
		])
		assert.strictEqual(
			apply(canvas, {
				id: "b",
				_tag: "MoveLayer",
				layer: "card",
				home: { parent: "inner" },
				place: "5",
			}).outcome,
			"InsideItself",
		)
		assert.strictEqual(
			apply(canvas, {
				id: "c",
				_tag: "MoveLayer",
				layer: "card",
				home: { parent: "card" },
				place: "5",
			}).outcome,
			"InsideItself",
		)
	})

	it("a text cannot sit straight on a page or hold a layer", () => {
		assert.strictEqual(
			apply(small, { id: "a", _tag: "MoveLayer", layer: "title", home: { page: "p" }, place: "5" })
				.outcome,
			"TopNotAFrame",
		)
		assert.strictEqual(
			apply(small, {
				id: "b",
				_tag: "AddLayer",
				layer: "x",
				kind: "text",
				home: { parent: "title" },
				place: "5",
			}).outcome,
			"NotAFrame",
		)
	})

	it("shows pages and layers in order, without the deleted", () => {
		const { canvas } = applyAll(small, [
			{ id: "a", _tag: "AddPage", page: "q", name: "Page 2", place: "3" },
			{
				id: "b",
				_tag: "AddLayer",
				layer: "sub",
				kind: "text",
				home: { parent: "card" },
				place: "3",
			},
			{
				id: "c",
				_tag: "AddLayer",
				layer: "gone",
				kind: "text",
				home: { parent: "card" },
				place: "4",
			},
			{ id: "d", _tag: "SetLayer", layer: "gone", slot: "deleted", value: "1" },
		])
		assert.deepStrictEqual(
			pagesOf(canvas).map((page) => page.name),
			["Page 2", "Page 1"],
		)
		assert.deepStrictEqual(
			layersIn(canvas, { parent: "card" }).map((layer) => layer.id),
			["sub", "title"],
		)
		assert.strictEqual(pageOf(canvas, "sub"), "p")
	})

	it("keeps a page's background, clears it with nothing, and refuses what is not a color", () => {
		assert.isUndefined(small.pages.get("p")?.background)
		const painted = colored(small, "a", "#112233")
		assert.strictEqual(painted.outcome, "applied")
		assert.strictEqual(painted.canvas.pages.get("p")?.background, "#112233")
		// a color token follows the theme: it is kept as written
		assert.strictEqual(colored(painted.canvas, "b", "var(--paper)").outcome, "applied")
		// what would end the declaration, or is no color's shape, is refused and changes nothing
		const refused = colored(painted.canvas, "c", "red; position: fixed")
		assert.strictEqual(refused.outcome, "NotAColour")
		assert.strictEqual(refused.canvas.pages.get("p")?.background, "#112233")
		assert.strictEqual(
			colored(painted.canvas, "d", 'url("https://elsewhere.example/x.png")').outcome,
			"NotAColour",
		)
		// nothing clears it: the page is drawn as it was before
		const cleared = colored(painted.canvas, "e", "")
		assert.strictEqual(cleared.outcome, "applied")
		assert.isUndefined(cleared.canvas.pages.get("p")?.background)
		// a strict op over a newer value is Changed
		const strict = apply(painted.canvas, {
			id: "f",
			_tag: "SetPage",
			page: "p",
			slot: "background",
			value: "#445566",
			strict: true,
			before: "",
		})
		assert.strictEqual(strict.outcome, "Changed")
	})
})

describe("a style's check", () => {
	const passes: ReadonlyArray<readonly [string, string]> = [
		["width", "calc(100% - 4px)"],
		["background-image", "linear-gradient(90deg, #fff 0%, oklch(60% 0.2 250) 100%)"],
		["background-image", 'url("mine.png"), linear-gradient(red, blue)'],
		["font-family", '"Inter Variable", system-ui, sans-serif'],
		["position", "absolute"],
		["box-shadow", "0 1px 2px rgb(0 0 0 / 20%), inset 0 0 0 1px #fff"],
		["grid-template-columns", "repeat(3, minmax(0, 1fr))"],
	]
	const fails: ReadonlyArray<readonly [string, string]> = [
		// off the list: shorthands, and what reaches outside a layer
		["padding", "4px"],
		["behavior", "url(x.htc)"],
		["content", '"x"'],
		["pointer-events", "none"],
		// a layer never leaves its canvas
		["position", "fixed"],
		["position", "sticky"],
		// a value that ends its declaration or starts another
		["color", "red; position: fixed"],
		["color", "red } body { display: none"],
		["color", "red /* */ ; x"],
		["width", "10px\\"],
		// loads what is not this file's, or says a url another way
		["background-image", 'url("https://elsewhere.example/x.png")'],
		["background-image", "url(mine.png)"],
		["background-image", "url('mine.png')"],
		["background-image", 'URL("https://elsewhere.example/x.png")'],
		["background-image", 'image-set("https://elsewhere.example/x.png" 1x)'],
		// runs
		["width", "expression(alert(1))"],
		["background-image", 'url("javascript:alert(1)")'],
		// brackets left open
		["width", "calc(100% - 4px"],
		["width", ""],
		["width", "1".repeat(2001)],
	]

	it("lets plain CSS through, with this file's own images", () => {
		for (const [prop, value] of passes) {
			assert.isTrue(checkStyle(prop, value, mayLoad), `${prop}: ${value}`)
		}
	})

	it("refuses what is off the list, ends its declaration, loads from elsewhere or runs", () => {
		for (const [prop, value] of fails) {
			assert.isFalse(checkStyle(prop, value, mayLoad), `${prop}: ${value}`)
		}
	})

	it("lists longhand properties only", () => {
		for (const shorthand of [
			"padding",
			"margin",
			"border",
			"border-radius",
			"gap",
			"inset",
			"overflow",
			"flex",
			"font",
			"background",
			"outline",
			"text-decoration",
			"transition",
			"animation",
		]) {
			assert.isFalse(PROPERTIES.has(shorthand), shorthand)
		}
	})
})
