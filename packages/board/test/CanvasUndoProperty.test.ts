import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { apply, applyAll, empty, loadsNothing } from "../src/Canvas.ts"
import type { Canvas, Home, Layer, Op } from "../src/Canvas.ts"
import { undoneOver, undoOps } from "../src/CanvasUndo.ts"

// An edit of a canvas undone after any later edits, whatever they are: the canvas it leaves is one
// the engine would have let be, what others changed since stays, and what went back or was left is
// counted as it was.

const Which = Schema.Literals([0, 1, 2])
/** In one of the three layers, or on the page. */
const Where = Schema.Union([Which, Schema.Literal("page")])
const Place = Schema.Literals(["b", "f", "k", "p", "t"])
const On = Schema.Literals(["1", ""])

/** What changes one value of a layer that is there, and nothing else. */
const Valued = Schema.Union([
	Schema.TaggedStruct("Name", { layer: Which, value: Schema.Literals(["n1", "n2"]) }),
	Schema.TaggedStruct("Content", { layer: Which, value: Schema.Literals(["", "Hi", "Bye"]) }),
	Schema.TaggedStruct("Shown", {
		layer: Which,
		slot: Schema.Literals(["hidden", "locked", "opening"]),
		value: On,
	}),
	Schema.TaggedStruct("Given", {
		value: Schema.NullOr(Schema.Literals(["1", "words"])),
	}),
	Schema.TaggedStruct("Style", {
		layer: Which,
		prop: Schema.Literals(["color", "font-size", "width"]),
		value: Schema.NullOr(Schema.Literals(["red", "10px", "20px"])),
	}),
])
/** Any change to a canvas's layers, its page, its shared values and its type. */
const Change = Schema.Union([
	Valued,
	Schema.TaggedStruct("Add", {
		layer: Which,
		kind: Schema.Literals(["frame", "text"]),
		home: Where,
		place: Place,
	}),
	Schema.TaggedStruct("Move", { layer: Which, home: Where, place: Place }),
	Schema.TaggedStruct("Flag", {
		layer: Which,
		slot: Schema.Literals(["deleted", "component"]),
		value: On,
	}),
	Schema.TaggedStruct("Slot", { layer: Which, on: Schema.Boolean }),
	Schema.TaggedStruct("Props", { layer: Which }),
	Schema.TaggedStruct("Instance", { layer: Which, of: Schema.Union([Which, Schema.Null]) }),
	Schema.TaggedStruct("Page", {
		slot: Schema.Literals(["name", "background", "deleted"]),
		value: Schema.Literals(["red", "1", ""]),
	}),
	Schema.TaggedStruct("Token", { value: Schema.NullOr(Schema.Literals(["red", "10px"])) }),
	Schema.TaggedStruct("TextStyle", { size: Schema.NullOr(Schema.Literals(["10px", "20px"])) }),
	Schema.TaggedStruct("UseTextStyle", { layer: Which, on: Schema.Boolean }),
	Schema.TaggedStruct("Motion", {
		opacity: Schema.NullOr(Schema.Literals(["0", "0.5"])),
	}),
	Schema.TaggedStruct("Plays", { layer: Which, on: Schema.Boolean }),
	Schema.TaggedStruct("PartStyle", {
		layer: Which,
		prop: Schema.Literals(["color", "width"]),
		value: Schema.NullOr(Schema.Literals(["red", "10px", ""])),
	}),
	Schema.TaggedStruct("PartLayer", {
		layer: Which,
		slot: Schema.Literals(["content", "hidden", "master"]),
		value: Schema.NullOr(Schema.Literals(["Send", "1", "", "a", "b"])),
	}),
])
type Change = typeof Change.Type
const changes = (most: number) => Schema.Array(Change).check(Schema.isMaxLength(most))
/** An edit: one change at least. */
const Edit = Schema.Array(Change).check(Schema.isMinLength(1), Schema.isMaxLength(4))

/** What a run of changes works on: three layers, a page, a token and a text style of its own. */
interface Part {
	readonly layers: readonly [string, string, string]
	readonly page: string
	readonly name: string
}
const LEFT: Part = { layers: ["a", "b", "c"], page: "p", name: "ink" }
const RIGHT: Part = { layers: ["d", "e", "f"], page: "q", name: "paper" }
/** One that reaches into both. */
const ACROSS: Part = { layers: ["a", "b", "d"], page: "p", name: "ink" }

const opOf = (part: Part, change: Change, id: string): Op => {
	const home = (where: typeof Where.Type): Home =>
		where === "page" ? { page: part.page } : { parent: part.layers[where] }
	switch (change._tag) {
		case "Name":
		case "Content": {
			const slot = change._tag === "Name" ? "name" : "content"
			return { id, _tag: "SetLayer", layer: part.layers[change.layer], slot, value: change.value }
		}
		case "Shown":
		case "Flag": {
			const { slot, value } = change
			return { id, _tag: "SetLayer", layer: part.layers[change.layer], slot, value }
		}
		case "Style": {
			const { prop, value } = change
			return { id, _tag: "SetStyle", layer: part.layers[change.layer], prop, value }
		}
		case "Add": {
			const { kind, place } = change
			const layer = part.layers[change.layer]
			return { id, _tag: "AddLayer", layer, kind, home: home(change.home), place }
		}
		case "Move": {
			const layer = part.layers[change.layer]
			return { id, _tag: "MoveLayer", layer, home: home(change.home), place: change.place }
		}
		case "Instance": {
			const value = change.of === null ? "" : part.layers[change.of]
			return { id, _tag: "SetLayer", layer: part.layers[change.layer], slot: "master", value }
		}
		case "Page": {
			return { id, _tag: "SetPage", page: part.page, slot: change.slot, value: change.value }
		}
		case "Token": {
			return { id, _tag: "SetToken", token: part.name, value: change.value }
		}
		case "TextStyle": {
			const value =
				change.size === null
					? null
					: {
							fontFamily: "serif",
							fontSize: change.size,
							fontWeight: "400",
							lineHeight: "20px",
							letterSpacing: "0px",
						}
			return { id, _tag: "SetTextStyle", style: part.name, value }
		}
		case "Motion": {
			const { opacity } = change
			const steps = opacity === null ? null : [{ at: 0, styles: { opacity } }]
			return { id, _tag: "SetMotion", motion: part.name, steps }
		}
		case "Plays": {
			const value = change.on ? part.name : null
			const layer = part.layers[change.layer]
			return { id, _tag: "SetStyle", layer, prop: "animation-name", value }
		}
		case "UseTextStyle": {
			const value = change.on ? part.name : ""
			return { id, _tag: "SetLayer", layer: part.layers[change.layer], slot: "textStyle", value }
		}
		case "Slot":
			return {
				id,
				_tag: "SetLayer",
				layer: part.layers[change.layer],
				slot: "opening",
				value: change.on ? "1" : "",
			}
		case "Props":
			// the inputs a component takes: a text bound to its first drawn layer
			return {
				id,
				_tag: "SetLayer",
				layer: part.layers[change.layer],
				slot: "props",
				value: JSON.stringify([{ _tag: "Text", id: "tone", name: "Tone", layer: part.layers[0] }]),
			}
		case "Given":
			// the instance's value for that prop: refused unless its component declares it
			return {
				id,
				_tag: "SetGiven",
				layer: part.layers[0],
				part: "",
				prop: "tone",
				value: change.value,
			}
		case "PartStyle":
			return {
				id,
				_tag: "SetPartStyle",
				layer: part.layers[change.layer],
				part: part.layers[0],
				prop: change.prop,
				value: change.value,
			}
		case "PartLayer":
			return {
				id,
				_tag: "SetPartLayer",
				layer: part.layers[change.layer],
				part: part.layers[0],
				slot: change.slot,
				value: change.value,
			}
	}
}

/** The canvas after these, each applied if the engine takes it, as for any caller. */
const after = (canvas: Canvas, part: Part, stem: string, all: ReadonlyArray<Change>): Canvas =>
	all.reduce(
		(held, change, index) => apply(held, opOf(part, change, `${stem}${index}`)).canvas,
		canvas,
	)

const pages = applyAll(empty, [
	{ id: "page1", _tag: "AddPage", page: "p", name: "One", place: "k" },
	{ id: "page2", _tag: "AddPage", page: "q", name: "Two", place: "p" },
]).canvas
/** Both pages, each with a frame, a text in it and a frame beside it. */
const start = [LEFT, RIGHT].reduce(
	(canvas, part) =>
		after(canvas, part, `start-${part.page}`, [
			{ _tag: "Add", layer: 0, kind: "frame", home: "page", place: "b" },
			{ _tag: "Add", layer: 1, kind: "text", home: 0, place: "b" },
			{ _tag: "Add", layer: 2, kind: "frame", home: "page", place: "f" },
		]),
	pages,
)

const styled = ({ styles, ...layer }: Layer) => ({
	...layer,
	styles: Object.fromEntries([...styles].toSorted(([one], [other]) => one.localeCompare(other))),
})
/** A canvas as it is compared: what was deleted is only that. */
const seen = (canvas: Canvas) => {
	const there = <A extends { readonly deleted: boolean }>(parts: ReadonlyMap<string, A>) =>
		Object.fromEntries(
			[...parts]
				.filter(([, part]) => !part.deleted)
				.toSorted(([one], [other]) => one.localeCompare(other)),
		)
	return {
		pages: there(canvas.pages),
		layers: there(new Map([...canvas.layers].map(([id, layer]) => [id, styled(layer)]))),
		tokens: there(canvas.tokens),
		textStyles: there(canvas.textStyles),
		motions: there(canvas.motions),
	}
}

/** What the engine never lets be. */
const assertWhole = (canvas: Canvas) => {
	for (const layer of canvas.layers.values()) {
		if (layer.parent === null) {
			assert.isTrue(canvas.pages.has(layer.page ?? ""), `${layer.id} is on no page`)
			assert.strictEqual(layer.kind, "frame", `${layer.id} is on a page and no frame`)
		} else {
			assert.strictEqual(canvas.layers.get(layer.parent)?.kind, "frame", `${layer.id} in no frame`)
		}
		const inside = new Set<string>()
		let at: string | null = layer.id
		while (at !== null) {
			assert.isFalse(inside.has(at), `${layer.id} is inside itself`)
			inside.add(at)
			at = canvas.layers.get(at)?.parent ?? null
		}
		// an instance names a layer the canvas has: its component may have gone since, as it may
		assert.isTrue(
			layer.master === null || canvas.layers.has(layer.master),
			`${layer.id} is an instance of nothing`,
		)
	}
}

/** Each value of each layer, by name. */
const valuesOf = (canvas: Canvas): ReadonlyMap<string, string | boolean | null> =>
	new Map(
		[...canvas.layers.values()].flatMap((layer) => [
			...(["name", "content", "hidden", "locked"] as const).map(
				(slot) => [`${layer.id} ${slot}`, layer[slot]] as const,
			),
			...["color", "font-size", "width"].map(
				(prop) => [`${layer.id} ${prop}`, layer.styles.get(prop) ?? null] as const,
			),
		]),
	)

const RUNS = { arbitrary: { runs: 500 } }

describe("an edit of a canvas undone", () => {
	it.prop(
		"leaves a canvas the engine would have let be, whatever came since",
		{ before: changes(8), edit: Edit, since: changes(5) },
		({ before, edit, since }) => {
			const was = after(start, LEFT, "w", before)
			const now = after(was, ACROSS, "n", edit)
			const current = after(now, ACROSS, "c", since)
			const { canvas, putBack, leftAlone } = undoneOver(was, now, current, "u", loadsNothing)
			assertWhole(canvas)
			assert.strictEqual(putBack + leftAlone, undoOps(was, now, "u").length)
		},
		RUNS,
	)

	it.prop(
		"with nothing after it, leaves the canvas as it was",
		{ before: changes(8), edit: Edit },
		({ before, edit }) => {
			const was = after(start, LEFT, "w", before)
			const now = after(was, LEFT, "n", edit)
			const undone = undoneOver(was, now, now, "u", loadsNothing)
			assert.deepStrictEqual(seen(undone.canvas), seen(was))
			assert.strictEqual(undone.leftAlone, 0)
		},
		RUNS,
	)

	it("puts a layer back in a frame that the same edit made an instance", () => {
		// a frame that is an instance takes no layers: it is a plain frame again before its text comes home
		const now = after(start, LEFT, "n", [
			{ _tag: "Flag", layer: 2, slot: "component", value: "1" },
			{ _tag: "Move", layer: 1, home: 2, place: "t" },
			{ _tag: "Instance", layer: 0, of: 2 },
		])
		const undone = undoneOver(start, now, now, "u", loadsNothing)
		assert.deepStrictEqual(seen(undone.canvas), seen(start))
		assert.strictEqual(undone.leftAlone, 0)
	})

	it("puts two frames back that the edit turned inside out: the one that held the other, now inside it", () => {
		// a is in c; the edit takes a out to the page and c into a. Putting a back into c first would
		// make a loop, so c goes out to the page before a goes back into it
		const was = after(start, LEFT, "w", [{ _tag: "Move", layer: 0, home: 2, place: "k" }])
		const now = after(was, LEFT, "n", [
			{ _tag: "Move", layer: 0, home: "page", place: "b" },
			{ _tag: "Move", layer: 2, home: 0, place: "b" },
		])
		const undone = undoneOver(was, now, now, "u", loadsNothing)
		assert.deepStrictEqual(seen(undone.canvas), seen(was))
		assert.strictEqual(undone.leftAlone, 0)
	})

	it("puts a text back that the same edit deleted from a frame it made an instance", () => {
		// a frame that is an instance takes no layers: it is a plain frame again before its text comes back
		const was = after(start, LEFT, "w", [{ _tag: "Flag", layer: 2, slot: "component", value: "1" }])
		const now = after(was, LEFT, "n", [
			{ _tag: "Flag", layer: 1, slot: "deleted", value: "1" },
			{ _tag: "Instance", layer: 0, of: 2 },
		])
		const undone = undoneOver(was, now, now, "u", loadsNothing)
		assert.deepStrictEqual(seen(undone.canvas), seen(was))
		assert.strictEqual(undone.leftAlone, 0)
	})

	it.prop(
		"after an edit of other parts, leaves the canvas with that one alone",
		{ before: changes(6), beside: changes(6), edit: Edit, since: changes(4) },
		({ before, beside, edit, since }) => {
			const was = after(after(start, LEFT, "w", before), RIGHT, "x", beside)
			const now = after(was, LEFT, "n", edit)
			const current = after(now, RIGHT, "c", since)
			const undone = undoneOver(was, now, current, "u", loadsNothing)
			assert.deepStrictEqual(seen(undone.canvas), seen(after(was, RIGHT, "c", since)))
			assert.strictEqual(undone.leftAlone, 0)
		},
		RUNS,
	)

	it.prop(
		"puts back each value no one changed since, leaves each that someone did, and counts both",
		{ edit: Schema.Array(Valued).check(Schema.isMinLength(1)), since: Schema.Array(Valued) },
		({ edit, since }) => {
			const now = after(start, LEFT, "n", edit)
			const current = after(now, LEFT, "c", since)
			const undone = undoneOver(start, now, current, "u", loadsNothing)
			const [wasHeld, nowHeld, held] = [valuesOf(start), valuesOf(now), valuesOf(current)]
			const moved = [...nowHeld.keys()].filter((name) => nowHeld.get(name) !== wasHeld.get(name))
			const left = moved.filter((name) => held.get(name) !== nowHeld.get(name))
			assert.deepStrictEqual(
				valuesOf(undone.canvas),
				new Map(
					[...held].map(([name, value]) => [
						name,
						moved.includes(name) && !left.includes(name) ? (wasHeld.get(name) ?? null) : value,
					]),
				),
			)
			assert.strictEqual(undone.leftAlone, left.length)
			assert.strictEqual(undone.putBack, moved.length - left.length)
		},
		RUNS,
	)
})
