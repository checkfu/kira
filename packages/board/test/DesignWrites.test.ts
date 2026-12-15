import { assert, describe, it } from "vitest"
import { apply, empty } from "../src/Canvas.ts"
import type { Canvas, Op } from "../src/Canvas.ts"
import { changeOps, copyOps } from "../src/DesignWrites.ts"

const made = (canvas: Canvas, ops: ReadonlyArray<Op>): Canvas =>
	ops.reduce((before, op) => {
		const { canvas: after, outcome } = apply(before, op)
		assert.strictEqual(outcome, "applied", `${op._tag} ${op.id}`)
		return after
	}, canvas)

const add = (layer: string, kind: string, home: string, content = "", page = false): Op => ({
	id: `add-${layer}`,
	_tag: "AddLayer",
	layer,
	kind,
	home: page ? { page: home } : { parent: home },
	place: `p${layer}`,
	content,
})
const set = (
	layer: string,
	slot: Extract<Op, { _tag: "SetLayer" }>["slot"],
	value: string,
): Op => ({ id: `${slot}-${layer}`, _tag: "SetLayer", layer, slot, value })

const HEADING = {
	fontFamily: "Inter",
	fontSize: "32px",
	fontWeight: "700",
	lineHeight: "1.2",
	letterSpacing: "0px",
}

describe("an agent's writes to a design", () => {
	it("a copy keeps text styles, links, instances and locks", () => {
		const canvas = made(empty, [
			{ id: "1", _tag: "AddPage", page: "one", name: "Page 1", place: "a" },
			{ id: "2", _tag: "SetTextStyle", style: "heading", value: HEADING },
			add("next", "frame", "one", "", true),
			add("screen", "frame", "one", "", true),
			add("button", "frame", "screen"),
			add("label", "text", "button", "Go"),
			set("button", "component", "1"),
			add("again", "frame", "screen"),
			set("again", "master", "button"),
			add("title", "text", "screen", "Hello"),
			set("title", "textStyle", "heading"),
			set("title", "link", "next"),
			set("title", "locked", "1"),
		])
		const source = canvas.layers.get("screen")
		assert.isDefined(source)
		const { ops, copies } = copyOps(canvas, source, { page: "one" }, "q", "new-")
		assert.sameMembers([...copies.keys()], ["screen", "button", "label", "again", "title"])
		const after = made(canvas, ops)
		const copy = (id: string) => after.layers.get(copies.get(id) ?? "")
		const title = copy("title")
		assert.deepStrictEqual(
			[title?.textStyle, title?.styles.get("font-size"), title?.link, title?.locked],
			["heading", "32px", "next", true],
		)
		assert.deepStrictEqual([copy("again")?.master, copy("button")?.component], ["button", false])
		assert.strictEqual(copy("label")?.parent, copies.get("button"))
	})

	it("a text given a text style follows it, whatever type is given with it", () => {
		const canvas = made(empty, [
			{ id: "1", _tag: "AddPage", page: "one", name: "Page 1", place: "a" },
			{ id: "2", _tag: "SetTextStyle", style: "heading", value: HEADING },
			add("screen", "frame", "one", "", true),
			add("title", "text", "screen", "Hello"),
		])
		const after = made(
			canvas,
			changeOps({ layer: "title", textStyle: "heading", styles: { "font-size": "40px" } }, "s-"),
		)
		assert.strictEqual(after.layers.get("title")?.styles.get("font-size"), "32px")
		assert.strictEqual(after.layers.get("title")?.styles.get("font-weight"), "700")
		assert.strictEqual(after.layers.get("title")?.textStyle, "heading")
	})
})
