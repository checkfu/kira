import { assert, describe, it } from "@effect/vitest"
import { layersIn, pagesOf } from "../src/Canvas.ts"
import type { Layer } from "../src/Canvas.ts"
import { drawnOf } from "../src/Instances.ts"
import { makeBoard } from "../src/Board.ts"
import { FIRST_PAGE } from "../src/Designs.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// One drawing that brings its own components, instances, hidden layers and tokens, as one edit.

const ada = (at: number) => person("ada@example.com", at)
const board = () => {
	const made = makeBoard(memory())
	made.people.join("ada@example.com", "Ada", ada(1))
	made.docs.create({ id: "f", kind: "design", title: "Home" }, ada(2), "k")
	let at = 3
	const draw = (html: string) =>
		made.designs.paste("f", { page: FIRST_PAGE }, html, ada((at += 1)), `draw-${at}`)
	const canvas = () => made.designs.canvas("f")
	const named = (name: string, from: Iterable<Layer> = canvas().layers.values()) =>
		[...from].find((each) => each.name === name && !each.deleted)
	return { ...made, draw, canvas, named }
}

const BUTTONS = `<div data-name="Row" style="display: flex; gap: 8px; width: 400px">
	<div data-instance-of="Button" data-name="First" data-overrides='{"Label": {"content": "Save", "styles": {"color": "#ff0000"}}, "Badge": {"hidden": false}}'></div>
	<div data-component="Button" data-name="Button" style="display: flex; left: 40px; padding: 8px; background: #111111"><p data-name="Label">Button</p><div hidden data-name="Badge" style="width: 8px; height: 8px"></div></div>
	<div data-instance-of="Button" data-name="Second" style="background: #222222"></div>
</div>`

describe("a drawing that brings its own components", () => {
	it("makes the component and its instances, each with what it changes, in one undo", () => {
		const { draw, canvas, named, undo, history } = board()
		draw(BUTTONS)
		const button = named("Button")
		const first = named("First")
		assert.isTrue(button?.component)
		assert.deepStrictEqual([first?.master, named("Second")?.master], [button?.id, button?.id])
		const drawn = drawnOf(canvas(), first?.id ?? "")
		const parts = layersIn(drawn, { parent: first?.id ?? "" })
		assert.deepStrictEqual(
			parts.map((each) => [each.name, each.content, each.hidden, each.styles.get("color")]),
			[
				["Label", "Save", false, "#ff0000"],
				["Badge", "", false, undefined],
			],
		)
		assert.isTrue(named("Badge")?.hidden)
		const second = drawnOf(canvas(), named("Second")?.id ?? "").layers.get(
			named("Second")?.id ?? "",
		)
		assert.strictEqual(second?.styles.get("background-color"), "#222222")
		assert.strictEqual(second?.styles.get("left"), "auto")
		undo(history("doc", "f").findLast((line) => line.field === "canvas")?.seq ?? 0, ada(90), "u")
		assert.deepStrictEqual(
			pagesOf(canvas()).flatMap((page) => layersIn(canvas(), { page: page.id })),
			[],
		)
	})

	it("follows an instance inside a component to what it changes there", () => {
		const { draw, canvas, named } = board()
		draw(`<div data-component="Icon" data-name="Icon" style="width: 40px"><p data-name="Sign">x</p></div>
			<div data-component="Chip" data-name="Chip" style="width: 90px"><div data-instance-of="Icon" data-name="Lead"></div></div>
			<div data-instance-of="Chip" data-name="Used" data-overrides='{"Lead~Sign": {"content": "y"}}'></div>`)
		const used = named("Used")?.id ?? ""
		const drawn = drawnOf(canvas(), used)
		assert.include(
			[...drawn.layers.values()]
				.filter((each) => each.id.startsWith(`${used}~`))
				.map((each) => each.content),
			"y",
		)
	})

	it("finds a part inside frames of its component, with the frames named or not", () => {
		for (const path of ["Label", "Row~Label"]) {
			const { draw, canvas, named } = board()
			draw(`<div data-component="Card" data-name="Card" style="width: 90px"><div data-name="Row" style="display: flex; padding: 4px"><p data-name="Label">x</p></div></div>
				<div data-instance-of="Card" data-name="Used" data-overrides='{"${path}": {"content": "y"}}'></div>`)
			const used = named("Used")?.id ?? ""
			assert.include(
				[...drawnOf(canvas(), used).layers.values()]
					.filter((each) => each.id.startsWith(`${used}~`))
					.map((each) => each.content),
				"y",
			)
		}
	})

	it("draws a copied component as the frame it is, not another component", () => {
		const { draw, named } = board()
		draw('<div data-component="" data-name="Copied" style="width: 40px"></div>')
		assert.isFalse(named("Copied")?.component)
	})
})

describe("a drawing that brings its tokens", () => {
	const theme = (brand: string) =>
		`<style>@theme { --color-brand: ${brand}; --color-title: var(--color-brand); }
[data-theme="dark"] { --color-brand: #000000; }</style>
<div data-name="Card" style="width: 200px; background: var(--color-title)"></div>`

	it("makes those the design has not, and uses those it has", () => {
		const { draw, canvas, named } = board()
		draw(theme("#ff0000"))
		draw(theme("#ff0000"))
		assert.deepStrictEqual(
			[...canvas().tokens.values()].map(({ name, value, dark }) => [name, value, dark]),
			[
				["color-brand", "#ff0000", "#000000"],
				["color-title", "var(--color-brand)", undefined],
			],
		)
		assert.strictEqual(named("Card")?.styles.get("background-color"), "var(--color-title)")
	})

	it("leaves one of another value as it is, and draws with its own beside it", () => {
		const { draw, canvas } = board()
		draw(theme("#ff0000"))
		draw(theme("#00ff00"))
		const { tokens, layers } = canvas()
		assert.strictEqual(tokens.get("color-brand")?.value, "#ff0000")
		assert.strictEqual(tokens.get("color-brand-2")?.value, "#00ff00")
		assert.strictEqual(tokens.get("color-title-2")?.value, "var(--color-brand-2)")
		assert.deepStrictEqual(
			[...layers.values()].map((each) => each.styles.get("background-color")),
			["var(--color-title)", "var(--color-title-2)"],
		)
	})

	it("reads no token from a page's own style sheet", () => {
		const { draw, canvas } = board()
		draw('<style>:root { --color-brand: #ff0000 }</style><div style="width: 20px"></div>')
		assert.strictEqual(canvas().tokens.size, 0)
	})

	it("draws no component inside itself, straight or by way of another", () => {
		for (const html of [
			`<div data-component="A" data-name="A"><div data-instance-of="A"></div></div>`,
			`<div data-component="A" data-name="A"><div data-instance-of="B"></div></div>
			<div data-component="B" data-name="B"><div data-instance-of="A"></div></div>`,
		]) {
			const { draw, canvas } = board()
			assert.throws(() => draw(html), /nor an instance draw itself/u)
			assert.strictEqual(canvas().layers.size, 0)
		}
	})
})
