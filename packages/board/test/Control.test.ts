import { assert, describe, it } from "vitest"
import { applyAll, checkStyle, empty } from "../src/Canvas.ts"
import type { Canvas, Op } from "../src/Canvas.ts"
import { aloneHtml, fromHtml, layerHtml, picturesHtml } from "../src/CanvasHtml.ts"
import { layerReact } from "../src/CanvasReact.ts"
import { layerTailwind } from "../src/CanvasTailwind.ts"
import {
	controlIn,
	controlLook,
	controlText,
	FIRST_CONTROLS,
	standing,
	wordsIn,
} from "../src/Control.ts"
import type { Control } from "../src/Control.ts"
import { readStyles } from "../src/CanvasHtml.ts"
import { changeOps } from "../src/DesignWrites.ts"
import { filled } from "../src/LookDocument.ts"

const added = (id: string, content: string, styles: Record<string, string> = {}): Op => ({
	_tag: "AddLayer",
	id: `add:${id}`,
	layer: id,
	home: { parent: "card" },
	kind: "control",
	place: id,
	name: id,
	styles,
	content,
})

const holding = (
	controls: Readonly<Record<string, Control>>,
	styles: Record<string, string> = {},
): Canvas => {
	const { canvas, outcomes } = applyAll(empty, [
		{ _tag: "AddPage", id: "page", page: "p", name: "Page", place: "a" },
		{
			_tag: "AddLayer",
			id: "card",
			layer: "card",
			home: { page: "p" },
			kind: "frame",
			place: "a",
			name: "Card",
			styles: { width: "300px" },
			content: "",
		},
		...Object.entries(controls).map(([id, control]) => added(id, controlText(control), styles)),
	])
	assert.isTrue(outcomes.every((each) => each === "applied"))
	return canvas
}

const layerOf = (canvas: Canvas, id: string) => {
	const layer = canvas.layers.get(id)
	if (layer === undefined) {
		throw new Error(`no ${id}`)
	}
	return layer
}

const ALL: Readonly<Record<string, Control>> = {
	email: {
		_tag: "Field",
		type: "email",
		placeholder: 'you@"there" <x>',
		value: "",
		disabled: false,
	},
	secret: { _tag: "Field", type: "password", placeholder: "", value: "a & b", disabled: true },
	notes: {
		_tag: "Area",
		placeholder: "Notes",
		value: "\none\ntwo </textarea>",
		disabled: false,
	},
	terms: { _tag: "Check", checked: true, disabled: false },
	small: { _tag: "Radio", group: "Size", checked: false, disabled: false },
	alerts: { _tag: "Switch", checked: true, disabled: true },
	plan: { _tag: "Select", options: ["Free", "Team & co"], value: "Team & co", disabled: false },
	volume: { _tag: "Range", min: -10, max: 10, value: 2.5, disabled: false },
}

describe("a control in a design", () => {
	it("holds only settings a control takes", () => {
		const canvas = holding({})
		const refused = (content: string) =>
			applyAll(canvas, [added("bad", content)]).outcomes[0] !== "applied"
		assert.isTrue(refused(""))
		assert.isTrue(refused("words"))
		assert.isTrue(refused('{"_tag":"Field","type":"file"}'))
		assert.isTrue(refused('{"_tag":"Select","options":[],"value":""}'))
		assert.isTrue(refused('{"_tag":"Select","options":["A"],"value":"B"}'))
		assert.isTrue(refused('{"_tag":"Range","min":5,"max":1,"value":3}'))
		assert.isFalse(refused('{"_tag":"Check"}'))
		assert.deepStrictEqual(controlIn('{"_tag":"Field"}'), {
			_tag: "Field",
			type: "text",
			placeholder: "",
			value: "",
			disabled: false,
		})
	})

	it("is written as the element it is, and read back the same", () => {
		const canvas = holding(ALL, { "accent-color": "#ff0000", "placeholder:color": "#999999" })
		for (const written of [
			layerHtml(canvas, layerOf(canvas, "card")),
			aloneHtml(canvas, layerOf(canvas, "card")),
		]) {
			const read = fromHtml(written)
			if (typeof read === "string") {
				throw new Error(read)
			}
			const inside = read.layers[0]?.inside ?? []
			assert.deepStrictEqual(
				Object.fromEntries(inside.map((each) => [each.name, controlIn(each.content)])),
				ALL,
			)
			assert.isTrue(inside.every((each) => each.kind === "control"))
			assert.strictEqual(inside[0]?.styles.get("accent-color"), "#ff0000")
		}
		const read = fromHtml(layerHtml(canvas, layerOf(canvas, "email")))
		assert.strictEqual(
			typeof read === "string" ? read : read.layers[0]?.styles.get("placeholder:color"),
			"#999999",
		)
	})

	it("is read from a page's own HTML with a plain look, its own style over it", () => {
		const read = fromHtml(
			'<div><input type="tel" placeholder="Phone" style="border: none; checked:color: red"><input type="submit" value="Go"><select><optgroup label="x"><option>A</option><option selected>B</option></optgroup></select><input type="hidden" value="x"></div>',
		)
		if (typeof read === "string") {
			throw new Error(read)
		}
		const [phone, go, select, ...rest] = read.layers[0]?.inside ?? []
		assert.deepStrictEqual(rest, [])
		assert.include(controlIn(phone?.content ?? ""), { _tag: "Field", placeholder: "Phone" })
		assert.strictEqual(phone?.styles.get("border-top-style"), "none")
		assert.strictEqual(phone?.styles.get("padding-left"), "12px")
		assert.isTrue(read.left.some((each) => each.includes("tel")))
		assert.strictEqual(go?.kind, "frame")
		assert.strictEqual(go?.styles.get("press"), "button")
		assert.strictEqual(go?.inside[0]?.content, "Go")
		assert.include(controlIn(select?.content ?? ""), { _tag: "Select", value: "B" })
	})

	it("has a first look the board takes, whole", () => {
		for (const { control } of Object.values(FIRST_CONTROLS)) {
			assert.deepStrictEqual(readStyles(controlLook(control._tag)).left, [])
			assert.deepStrictEqual(controlIn(controlText(control)), control)
		}
		assert.isTrue(checkStyle("caret-color", "#fff"))
		assert.isFalse(checkStyle("accent-color", "wide"))
	})

	it("draws its states in rules, and as it stands where there are none", () => {
		const canvas = holding(
			{
				on: { _tag: "Switch", checked: true, disabled: false },
				name: { _tag: "Field", type: "password", placeholder: "Name", value: "", disabled: false },
			},
			{ "background-color": "#cccccc", "checked:background-color": "#00ff00" },
		)
		const html = aloneHtml(canvas, layerOf(canvas, "card"))
		assert.include(
			html,
			'[data-layer="on"]:where(:checked) { background-color: #00ff00 !important; }',
		)
		assert.include(html, '[data-layer="on"] { appearance: none;')
		assert.include(html, '[data-layer="name"]::placeholder {')
		const picture = picturesHtml(canvas, layerOf(canvas, "card"))
		assert.include(picture, "background-color: #00ff00")
		// no rule can draw a placeholder there: it is the words, and is no password
		assert.match(picture, /<input type="text" value="Name"[^>]*color-mix/u)
		assert.match(filled(picture, new Map()), /<input [^>]*\/>/u)
		assert.strictEqual(standing(layerOf(canvas, "on")).get("background-color"), "#00ff00")
		assert.strictEqual(
			wordsIn({ _tag: "Area", placeholder: "a", value: "b", disabled: false }),
			"b",
		)
	})

	it("is an element a person can change in React and Tailwind", () => {
		const canvas = holding(ALL, { "placeholder:color": "#999999" })
		const react = layerReact(canvas, layerOf(canvas, "card"))
		assert.include(react, `<input type="email" placeholder={"you@\\"there\\" <x>"}`)
		assert.include(react, '<input type="password" disabled defaultValue={"a & b"}')
		assert.include(react, '<input type="checkbox" defaultChecked aria-label="terms"')
		assert.include(react, 'defaultValue={"Team & co"}')
		assert.include(react, '<option>{"Team & co"}</option></select>')
		assert.include(react, 'type="range" min="-10" max="10" defaultValue={2.5}')
		assert.include(react, "::placeholder { color: #999999 !important; }")
		const tailwind = layerTailwind(canvas, layerOf(canvas, "card"))
		assert.include(tailwind, "placeholder:text-[#999999]")
		assert.include(tailwind, "appearance-none")
	})

	it("is changed whole at the door, and only a control is", () => {
		const canvas = holding(ALL)
		const off = { _tag: "Check", checked: false, disabled: false } as const
		const ops = changeOps({ layer: "terms", control: off }, "x:", canvas)
		const { canvas: next } = applyAll(canvas, ops)
		assert.deepStrictEqual(controlIn(layerOf(next, "terms").content), off)
		assert.throws(() => changeOps({ layer: "card", control: off }, "x:", canvas))
	})
})
