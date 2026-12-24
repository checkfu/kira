import { Option } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { apply, empty } from "../src/Canvas.ts"
import type { Canvas, Layer, Op } from "../src/Canvas.ts"
import { FIRST_PAGE } from "../src/Designs.ts"
import { guestFiles, guestPage } from "../src/DesignGuest.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const add = (
	layer: string,
	kind: Layer["kind"],
	home: { readonly page: string } | { readonly parent: string },
	styles: Readonly<Record<string, string>> = {},
	content = "",
): Op => ({
	id: `add:${layer}`,
	_tag: "AddLayer",
	layer,
	kind,
	home,
	place: "i",
	name: `named-${layer}`,
	content,
	styles,
})
type Slot = Extract<Op, { readonly _tag: "SetLayer" }>["slot"]
const set = (layer: string, slot: Slot, value: string): Op => ({
	id: `set:${layer}:${slot}`,
	_tag: "SetLayer",
	layer,
	slot,
	value,
})
const file = (id: string) => `/api/files/${id}`
const drawnOn = (ops: ReadonlyArray<Op>): Canvas =>
	ops.reduce<Canvas>((canvas, op) => {
		const { canvas: next, outcome } = apply(canvas, op, () => true)
		assert.strictEqual(outcome, "applied", op.id)
		return next
	}, empty)

const CANVAS = drawnOn([
	{ id: "1", _tag: "AddPage", page: "p", name: "Home & <b>", place: "i" },
	{ id: "2", _tag: "AddPage", page: "parts", name: "Parts", place: "r" },
	{ id: "3", _tag: "SetToken", token: "color-brand", value: "#112233", dark: "#aabbcc" },
	{ id: "4", _tag: "SetToken", token: "color-link", value: "var(--color-brand)" },
	{ id: "5", _tag: "SetFont", family: "Used Sans", file: file("font_used") },
	{ id: "6", _tag: "SetFont", family: "Spare Sans", file: file("font_spare") },
	add("button", "frame", { page: "parts" }, { width: "80px" }),
	add("button-words", "text", { parent: "button" }, {}, "Buy now"),
	set("button", "component", "1"),
	set("button", "source", JSON.stringify({ path: "src/secret/Button.tsx", export: "BuyButton" })),
	add("screen", "frame", { page: "p" }, { left: "40px", top: "20px", width: "400px" }),
	set(
		"screen",
		"guides",
		JSON.stringify([{ id: "guide-one", pattern: "grid", count: 1, gutter: 0, margin: 0, size: 8 }]),
	),
	add(
		"title",
		"text",
		{ parent: "screen" },
		{ color: "var(--color-link)", "font-family": "Used Sans" },
		"Hello <i>",
	),
	add("use", "frame", { parent: "screen" }),
	set("use", "master", "button"),
	add("shown", "image", { parent: "screen" }, {}, file("picture_shown")),
	add(
		"behind",
		"frame",
		{ parent: "screen" },
		{ "background-image": `url("${file("picture_behind")}")` },
	),
	add("away", "frame", { parent: "screen" }),
	add("away-words", "text", { parent: "away" }, {}, "The price we will not say"),
	add("away-picture", "image", { parent: "away" }, {}, file("picture_hidden")),
	set("away", "hidden", "1"),
	add("narrow", "text", { parent: "screen" }, { display: "none" }, "Only on a phone"),
	add(
		"icon",
		"vector",
		{ parent: "screen" },
		{ width: "24px", color: "var(--color-brand)" },
		'<svg viewBox="0 0 9 9"><!-- drawn by Ada --><title>Old logo</title><path data-name="Draft 3" fill="currentColor" stroke="var(--color-brand)" d="M0 0h9v9z"/></svg>',
	),
	add("dark", "frame", { page: "p" }, { "color-scheme": "dark" }),
	add("dark-words", "text", { parent: "dark" }, { color: "var(--color-brand)" }, "Night"),
	add("gone", "image", { parent: "screen" }, {}, file("picture_gone")),
	set("gone", "deleted", "1"),
	set("use", "link", "dark"),
])
const at = (id: string) => `/s/x/files/${id}`
const seen = guestPage("Shop <1>", CANVAS, at)
const all = JSON.stringify(seen)

describe("a design as a guest is given it", () => {
	it("is its pages and what is drawn on them, an instance whole though its component is on another page", () => {
		assert.include(seen.body, "<h1>Shop &lt;1&gt;</h1>")
		assert.include(seen.body, '<button type="button">Home &amp; &lt;b&gt;</button>')
		const [home = ""] = seen.body.split('aria-label="Parts" hidden')
		assert.include(home, "Buy now")
		assert.include(home, "Hello &lt;i&gt;")
		assert.include(home, 'style="position: absolute; left: 40px; top: 20px"')
	})

	it("holds nothing of a hidden layer, of what is in it, or of one deleted, nor lets its picture be read", () => {
		for (const left of [
			"price we will not say",
			"Only on a phone",
			"picture_hidden",
			"picture_gone",
		]) {
			assert.notInclude(all, left)
		}
		assert.deepStrictEqual([...guestFiles(CANVAS)].sort(), [
			"font_used",
			"picture_behind",
			"picture_shown",
		])
		assert.include(seen.body, 'src="/s/x/files/picture_shown"')
		assert.include(seen.body, "url(&quot;/s/x/files/picture_behind&quot;)")
		assert.notInclude(all, "/api/files/")
	})

	it("says no layer's name or id, no component, where it is in code, guide, or token's name", () => {
		for (const left of [
			"named-",
			"screen",
			"button-words",
			"data-instance-of",
			"data-component",
			"src/secret",
			"BuyButton",
			"guide-one",
			"color-brand",
			"color-link",
			"var(",
			"Spare Sans",
		]) {
			assert.notInclude(all, left)
		}
	})

	it("draws a token as its value, in the scheme of the frame it is in", () => {
		assert.include(seen.body, "color: #112233; font-family: Used Sans")
		assert.include(seen.body, "color: #aabbcc")
		assert.include(seen.style, 'font-family: "Used Sans"; src: url("/s/x/files/font_used")')
	})

	it("sends a drawing as a picture, without what was written in it that is not drawn", () => {
		const [, src = ""] = /src="data:image\/svg\+xml;charset=utf-8,([^"]+)"/u.exec(seen.body) ?? []
		const markup = decodeURIComponent(src)
		assert.include(markup, 'stroke="#112233"')
		assert.include(markup, '<svg xmlns="http://www.w3.org/2000/svg" color="#112233"')
		for (const left of ["Ada", "Old logo", "Draft 3"]) {
			assert.notInclude(markup, left)
		}
		assert.notInclude(seen.body, "<svg")
	})

	it("keeps a link to a frame that is shown, and drops one to a frame that is not", () => {
		const [, to = ""] = /data-link="([^"]+)"/u.exec(seen.body) ?? []
		const top = new RegExp(`data-top="${to}"[^>]*>.*?Night`, "su")
		assert.match(seen.body, top)
		const hidden = apply(CANVAS, set("dark", "hidden", "1"), () => true).canvas
		assert.notInclude(guestPage("", hidden, at).body, "data-link=")
	})
})

describe("a public link to a design", () => {
	const ADA = "ada@example.com"
	const link = (digest: string, version: string | null) => ({
		id: `link_${digest}`,
		digest,
		item: { kind: "design" as const, id: "f" },
		version,
		expiresAt: null,
		site: null,
		confirmed: null,
	})

	it("follows the design, or stays at the labelled version it was made for, and closes with it", () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.docs.create({ id: "f", kind: "design", title: "Shop" }, person(ADA, 2), "create")
		const words = (id: string, content: string, now: number) => {
			board.designs.change(
				"f",
				[
					add(`${id}-frame`, "frame", { page: FIRST_PAGE }),
					add(id, "text", { parent: `${id}-frame` }, {}, content),
				],
				person(ADA, now),
				id,
			)
		}
		board.designs.canvas("f")
		words("first", "As we showed it", 10)
		const mark = String(board.designs.nameVersion("f", { label: "Shown" }, person(ADA, 11)))
		words("second", "Not ready", 20)
		const bodyOf = (digest: string) =>
			Option.getOrUndefined(board.publicLinks.view(digest, 30, at))?.body
		board.publicLinks.make(link("live", null), person(ADA, 30))
		board.publicLinks.make(link("then", mark), person(ADA, 30))
		assert.include(bodyOf("live"), "Not ready")
		assert.include(bodyOf("then"), "As we showed it")
		assert.notInclude(bodyOf("then"), "Not ready")
		// a version nobody labelled may be dropped at any edit: it is not one to share
		try {
			board.publicLinks.make(link("bare", "999"), person(ADA, 30))
			assert.fail("it was made")
		} catch (error) {
			assert.isTrue(isRefused(error) && error.tag === "NotFound", String(error))
		}
		board.docs.edit("f", "archived", false, true, person(ADA, 40), "archive")
		assert.isUndefined(bodyOf("live"))
		assert.isUndefined(bodyOf("then"))
	})
})
