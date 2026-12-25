import { assert, describe, it } from "vitest"
import { apply, empty } from "../src/Canvas.ts"
import type { Canvas, Op } from "../src/Canvas.ts"
import { infoOf, READ_LAYERS, readDesign, unknownStyles } from "../src/DesignReads.ts"
import { readVersion, versionText } from "../src/CanvasStore.ts"
import { framesOf } from "../src/Looks.ts"
import { isRefused } from "../src/Refused.ts"

const made = (ops: ReadonlyArray<Op>): Canvas =>
	ops.reduce((canvas, op) => apply(canvas, op, () => true).canvas, empty)

const add = (
	layer: string,
	home: { readonly page: string } | { readonly parent: string },
	styles: Readonly<Record<string, string>>,
	more: { readonly name?: string; readonly content?: string } = {},
): Op => ({
	id: `add-${layer}`,
	_tag: "AddLayer",
	layer,
	kind: more.content === undefined ? "frame" : "text",
	home,
	place: `p${layer}`,
	styles,
	...more,
})

/** Two pages: a screen with a card and its words, and a frame using a token whose name starts the same. */
const CANVAS = made([
	{ id: "1", _tag: "AddPage", page: "one", name: "Phone", place: "a" },
	{ id: "2", _tag: "AddPage", page: "two", name: "Desk", place: "b" },
	{ id: "3", _tag: "SetToken", token: "brand", value: "#3355ff" },
	{ id: "4", _tag: "SetToken", token: "brand-soft", value: "#ddeeff" },
	add("screen", { page: "one" }, { width: "390px", "min-height": "844px" }, { name: "Home" }),
	add("card", { parent: "screen" }, { "background-color": "var(--brand)" }, { name: "Card" }),
	add(
		"words",
		{ parent: "card" },
		{ color: "#FFFFFF", "font-family": "Inter" },
		{ content: "Sign in" },
	),
	add("wide", { page: "two" }, { "background-color": "var(--brand-soft)" }, { name: "Wide" }),
	{
		id: "add-icon",
		_tag: "AddLayer",
		layer: "icon",
		kind: "vector",
		home: { parent: "wide" },
		place: "z",
		content: '<svg viewBox="0 0 9 9" stroke="var(--line)"></svg>',
	},
	{ id: "5", _tag: "SetLayer", layer: "card", slot: "component", value: "1" },
])

const find = (asked: {
	readonly style?: string
	readonly value?: string
	readonly token?: string
	readonly text?: string
	readonly page?: string
}) => {
	const answer = readDesign(CANVAS, { what: "find", ...asked }, "")
	return answer.what === "find" ? answer.layers.map((layer) => layer.id) : []
}

const refusedAs = (work: () => void): string => {
	try {
		work()
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
	return "answered"
}

const as = (form?: "html" | "outline" | "react" | "tailwind") => {
	const answer = readDesign(
		CANVAS,
		{ what: "layer", layer: "card", ...(form === undefined ? {} : { as: form }) },
		"https://kira.example",
	)
	return answer.what === "layer" ? answer.text : ""
}

describe("narrow reads of a design", () => {
	it("an overview lists pages, top frames, components, tokens and the fonts used", () => {
		assert.deepStrictEqual(readDesign(CANVAS, { what: "overview" }, ""), {
			what: "overview",
			pages: [
				{
					name: "Phone",
					frames: [{ id: "screen", name: "Home", width: "390px", height: "844px" }],
				},
				{ name: "Desk", frames: [{ id: "wide", name: "Wide" }] },
			],
			components: [{ id: "card", name: "Card", props: [], slots: [], instances: 0 }],
			tokens: [
				{ name: "brand", value: "#3355ff" },
				{ name: "brand-soft", value: "#ddeeff" },
			],
			textStyles: [],
			publicLinks: 0,
			motions: [],
			fonts: { carried: [], used: ["Inter"], missing: [] },
		})
	})

	it("an overview names a font the design is set in and doesn't hold", () => {
		const canvas = apply(CANVAS, {
			id: "f",
			_tag: "SetStyle",
			layer: "words",
			prop: "font-family",
			value: '"Sohne", sans-serif',
		}).canvas
		const answer = readDesign(canvas, { what: "overview" }, "")
		assert.deepStrictEqual(answer.what === "overview" ? answer.fonts : undefined, {
			carried: [],
			used: ["Sohne"],
			missing: ["Sohne"],
		})
	})

	it("one layer comes as html, as an outline or as a component, without what is around it", () => {
		assert.isTrue(as().startsWith('<div data-layer="card"'))
		assert.notInclude(as(), "screen")
		assert.strictEqual(as("outline").split("\n").length, 2)
		assert.include(as("react"), "export function Card()")
		assert.include(as("tailwind"), "className=")
		assert.strictEqual(
			refusedAs(() => readDesign(CANVAS, { what: "layer", layer: "nowhere" }, "")),
			"NotFound",
		)
	})

	it("finds layers by a style, a value, a token or words, and by all of them together", () => {
		assert.deepStrictEqual(find({ token: "brand" }), ["card"])
		assert.deepStrictEqual(find({ token: "--brand-soft" }), ["wide"])
		// a drawing names one in its markup
		assert.deepStrictEqual(find({ token: "line" }), ["icon"])
		assert.deepStrictEqual(find({ value: "#ffffff" }), ["words"])
		assert.deepStrictEqual(find({ style: "background-color" }), ["card", "wide"])
		assert.deepStrictEqual(find({ style: "background-color", page: "Desk" }), ["wide"])
		assert.deepStrictEqual(find({ text: "sign" }), ["words"])
		assert.deepStrictEqual(find({ text: "card", token: "brand-soft" }), [])
		assert.strictEqual(
			refusedAs(() => find({})),
			"BadInput",
		)
		assert.strictEqual(
			refusedAs(() => find({ token: "a)(" })),
			"BadInput",
		)
		assert.strictEqual(
			refusedAs(() => find({ text: "a", page: "Nope" })),
			"NotFound",
		)
	})

	it("lists a search's first matches and says how many more there are", () => {
		const many = Array.from({ length: READ_LAYERS + 5 }, (_, at) =>
			add(`t${at}`, { parent: "wide" }, {}, { content: "row" }),
		).reduce((canvas, op) => apply(canvas, op).canvas, CANVAS)
		const answer = readDesign(many, { what: "find", text: "row" }, "")
		assert.strictEqual(answer.what === "find" ? answer.layers.length : 0, READ_LAYERS)
		assert.strictEqual(answer.what === "find" ? answer.more : 0, 5)
	})

	it("says what layers are, names the ids that are none's, and the styles that are none", () => {
		const { layers, missing } = infoOf(CANVAS, ["words", "card", "nowhere", "words"])
		assert.deepStrictEqual(layers, [
			{
				id: "words",
				kind: "text",
				name: "",
				page: "Phone",
				parent: "card",
				children: [],
				text: "Sign in",
			},
			{
				id: "card",
				kind: "frame",
				name: "Card",
				page: "Phone",
				parent: "screen",
				children: ["words"],
				component: true,
			},
		])
		assert.deepStrictEqual(missing, ["nowhere"])
		assert.deepStrictEqual(unknownStyles(["font-size", "colour"]), ["colour"])
	})

	it("a layer under a deleted frame is none", () => {
		const gone = apply(CANVAS, {
			id: "9",
			_tag: "SetLayer",
			layer: "screen",
			slot: "deleted",
			value: "1",
		}).canvas
		assert.deepStrictEqual(infoOf(gone, ["words"]).missing, ["words"])
	})

	it("layers to measure come with their whole top frames, each once", () => {
		const { html } = framesOf(CANVAS, ["words", "card", "wide"])
		assert.strictEqual(html.split('data-layer="screen"').length, 2)
		assert.strictEqual(html.split('data-layer="wide"').length, 2)
	})
})

it("exports the enclosing frame's palette through a nested instance in each code format", () => {
	const canvas = made([
		{ id: "page", _tag: "AddPage", page: "one", name: "Page", place: "a" },
		{ id: "brand", _tag: "SetToken", token: "color-brand", value: "#fff", dark: "#333" },
		{ id: "text", _tag: "SetToken", token: "color-title", value: "var(--color-brand)" },
		{ id: "line", _tag: "SetToken", token: "color-line", value: "#abc" },
		{ id: "unused", _tag: "SetToken", token: "color-unused", value: "#cba" },
		add("master", { page: "one" }, {}),
		add(
			"words",
			{ parent: "master" },
			{ color: "var(--color-title)", "background-color": "var(--color-line)" },
			{ content: "Save" },
		),
		{ id: "component", _tag: "SetLayer", layer: "master", slot: "component", value: "1" },
		add("dark", { page: "one" }, { "color-scheme": "dark", color: "var(--color-brand)" }),
		add("instance", { parent: "dark" }, {}),
		{ id: "mastered", _tag: "SetLayer", layer: "instance", slot: "master", value: "master" },
	])
	for (const as of ["html", "react", "tailwind"] as const) {
		for (const layer of ["words", "dark", "instance", "instance~words"]) {
			const read = readDesign(canvas, { what: "layer", layer, as }, "")
			if (read.what !== "layer") {
				throw new Error("Expected an exported layer")
			}
			const message = as + " " + layer
			assert.include(read.text, layer === "words" ? "#fff" : "#333", message)
			assert.include(read.text, "#abc", message)
			assert.include(read.text, "var(--color-brand)", message)
			if (as === "tailwind") {
				assert.notInclude(read.text, "#cba", message)
			}
		}
	}
})

it("rejects unsafe export settings and keeps them out of the rendered HTML", () => {
	const setting = { as: "png", size: { _tag: "Width", px: 160 }, suffix: "-release" }
	const save = (settings: ReadonlyArray<unknown>) =>
		apply(CANVAS, {
			_tag: "SetLayer",
			id: "export",
			layer: "card",
			slot: "exportSettings",
			value: JSON.stringify(settings),
		}).canvas
	for (const bad of [
		[{ ...setting, as: "gif" }],
		[{ ...setting, suffix: "/folder" }],
		[{ ...setting, suffix: "a".repeat(41) }],
		[{ ...setting, size: { _tag: "Width", px: 16_001 } }],
		Array.from({ length: 13 }, () => setting),
	]) {
		assert.isUndefined(save(bad).layers.get("card")?.exportSettings)
	}
	assert.isNull(readVersion(versionText(CANVAS)).layers.get("card")?.exportSettings)
	const saved = save([setting])
	assert.strictEqual(
		readVersion(versionText(saved)).layers.get("card")?.exportSettings,
		JSON.stringify([setting]),
	)
	assert.isDefined(saved.layers.get("card")?.exportSettings)
	assert.notInclude(framesOf(saved, ["screen"]).html, "-release")
})
