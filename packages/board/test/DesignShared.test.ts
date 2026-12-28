import { Option } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { apply, empty } from "../src/Canvas.ts"
import type { Canvas, Layer, Op } from "../src/Canvas.ts"
import { dropOld, dropUnnamed } from "../src/CanvasStore.ts"
import { FIRST_PAGE } from "../src/Designs.ts"
import { guestFiles, guestPage, hiddenIn } from "../src/DesignGuest.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import type { Sql } from "../src/Sql.ts"
import { memory } from "./sqlite.ts"

const add = (
	layer: string,
	kind: Layer["kind"],
	home: { readonly page: string } | { readonly parent: string },
	styles: Readonly<Record<string, string>> = {},
	content = "",
): Extract<Op, { readonly _tag: "AddLayer" }> => ({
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

describe("what looks like a key in a design", () => {
	const KEY = "sk_test_madeup0123456789"
	const keyed = drawnOn([
		{ id: "1", _tag: "AddPage", page: "p", name: `Page ${KEY}`, place: "i" },
		add("frame", "frame", { page: "p" }),
		add("words", "text", { parent: "frame" }, {}, `Hello\nPayments: ${KEY}`),
		add(
			"field",
			"control",
			{ parent: "frame" },
			{},
			JSON.stringify({ _tag: "Field", type: "text", placeholder: "Key", value: `Field ${KEY}` }),
		),
		add(
			"pick",
			"control",
			{ parent: "frame" },
			{},
			JSON.stringify({ _tag: "Select", options: ["None", `Pick ${KEY}`], value: `Pick ${KEY}` }),
		),
		add(
			"mark",
			"vector",
			{ parent: "frame" },
			{},
			`<svg viewBox="0 0 9 9"><style>.a{fill:#112233}</style><a href="https://x.example/?token=${KEY}"><text>Drawn > ${KEY}</text></a><text><![CDATA[Raw ${KEY}]]></text><path d="M10h20v30h40v50h60v70h80z"/></svg>`,
		),
	])
	const pageWith = (lets: string | null) => {
		const page = guestPage(`Shop ${KEY}`, keyed, at, lets)
		return decodeURIComponent(JSON.stringify(page).replaceAll(/%(?![0-9A-F]{2})/gu, "%25"))
	}

	it("is put as … wherever a guest would read it, and nothing else is changed", () => {
		const page = pageWith(null)
		assert.notInclude(page, KEY)
		for (const said of ["Hello", "Payments: …", "Page …", "Shop …", "Field …", "Pick …", "Raw …"]) {
			assert.include(page, said)
		}
		// a shape and a style sheet read like keys, and are none
		assert.include(page, "M10h20v30h40v50h60v70h80z")
		assert.include(page, ".a{fill:#112233}")
	})

	it("is named by its line without the key, and shown once those lines are let be seen", () => {
		const { lines, lets } = hiddenIn(`Shop ${KEY}`, keyed)
		assert.include(lines, "Payments: …")
		assert.notInclude(JSON.stringify([lines, lets]), KEY)
		for (const said of ["Payments: ", "Page ", "Shop ", "Field ", "Pick ", "Drawn > ", "Raw "]) {
			assert.include(pageWith(lets), `${said}${KEY}`)
		}
	})

	it("is asked about nowhere in a design that has none", () => {
		assert.deepStrictEqual(hiddenIn("Shop", CANVAS).lines, [])
	})
})

describe("a drawing as a guest is given it", () => {
	const sourceOf = (markup: string) => {
		const canvas = drawnOn([
			{ id: "1", _tag: "AddPage", page: "p", name: "Home", place: "i" },
			add("frame", "frame", { page: "p" }),
			add("mark", "vector", { parent: "frame" }, {}, markup),
		])
		const [, source = ""] =
			/src="data:image\/svg\+xml[^,]*,([^"]*)"/u.exec(guestPage("One", canvas, at).body) ?? []
		return decodeURIComponent(source)
	}

	it("has nothing its maker wrote that is not drawn", () => {
		const body = sourceOf(
			'<svg viewBox="0 0 9 9"><title/><!-- one --><TITLE id="t">two</TITLE ><desc>three</desc><metadata a="b"><x>four</x></metadata><path d="M0 0h9"/><!-- five</svg>',
		)
		assert.include(body, "M0 0h9")
		assert.notMatch(body, /one|two|three|four|five|TITLE/u)
	})

	it("keeps its quotes and ends where a key right before one is hidden", () => {
		assert.include(
			sourceOf(
				`<svg viewBox="0 0 9 9"><g aria-label="password: madeup0123"><text aria-label='token: madeup0123'><![CDATA[secret: madeup0123]]></text><text><![CDATA[a > secret: madeup0123]]></text></g></svg>`,
			),
			`<g aria-label="password: …"><text aria-label='token: …'><![CDATA[secret: …]]></text><text><![CDATA[a > secret: …]]></text></g>`,
		)
	})

	it("is gone through once, however much of it is left open", () => {
		// each of these took a search to the end of the text for every place it might have begun: ten seconds and more
		for (const open of ["<title>", "<title ", "<!--", "<desc", "</title "]) {
			const from = performance.now()
			sourceOf(`<svg viewBox="0 0 9 9">${open.repeat(Math.floor(199_000 / open.length))}</svg>`)
			assert.isBelow(performance.now() - from, 3000, open)
		}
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
		keys: null,
	})

	it("keeps page and frame positions stable within one link when earlier items are inserted", () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.docs.create({ id: "f", kind: "design", title: "Shop" }, person(ADA, 2), "create")
		board.designs.canvas("f")
		board.designs.change(
			"f",
			[
				{ id: "page", _tag: "AddPage", page: "internal-page", name: "Checkout", place: "r" },
				add("internal-frame", "frame", { page: "internal-page" }),
			],
			person(ADA, 3),
			"setup",
		)
		board.publicLinks.make(link("live", null), person(ADA, 4))
		board.publicLinks.make(link("other", null), person(ADA, 5))
		const positions = (digest: string) => {
			const { body } = Option.getOrThrow(board.publicLinks.view(digest, 7, at))
			assert.notMatch(body, /internal-page|internal-frame|link_live|link_other/u)
			return [...body.matchAll(/data-position="([^"]+)"/gu)].map(([, key = ""]) => key)
		}
		const first = positions("live")
		assert.lengthOf(first, 3)
		for (const key of first) {
			assert.match(key, /^[pf][0-9a-f]{16}$/u)
		}
		assert.strictEqual(new Set([...first, ...positions("other")]).size, 6)
		board.designs.change(
			"f",
			[
				{ id: "cover", _tag: "AddPage", page: "cover", name: "Cover", place: "a" },
				{ ...add("new-frame", "frame", { page: "internal-page" }), place: "a" },
			],
			person(ADA, 8),
			"insert",
		)
		const after = positions("live")
		assert.lengthOf(after, 5)
		assert.deepStrictEqual([after[1], after[2], after[4]], first)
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

	it("hides a key written after it was shared, until a member lets that line be seen", () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.docs.create({ id: "f", kind: "design", title: "Shop" }, person(ADA, 2), "create")
		const write = (id: string, content: string, now: number) =>
			board.designs.change(
				"f",
				[
					add(`${id}-frame`, "frame", { page: FIRST_PAGE }),
					add(id, "text", { parent: `${id}-frame` }, {}, content),
				],
				person(ADA, now),
				id,
			)
		const item = { kind: "design" as const, id: "f" }
		const seenNow = () => Option.getOrThrow(board.publicLinks.view("live", 90, at))
		const refresh = (keys: string | null, now: number) =>
			board.publicLinks.refresh(
				"link_live",
				{ site: null, confirmed: null, keys },
				person(ADA, now),
			)
		board.designs.canvas("f")
		write("first", "Nothing secret", 10)
		board.publicLinks.make(link("live", null), person(ADA, 11))
		assert.deepStrictEqual(board.publicLinks.hides(item, null).lines, [])

		write("later", "Payments: sk_test_madeup0123456789", 20)
		assert.include(seenNow().body, "Payments: …")
		const { lines, digest } = board.publicLinks.hides(item, null)
		assert.deepStrictEqual(lines, ["Payments: …"])
		const before = seenNow().mark
		refresh(digest, 21)
		assert.include(seenNow().body, "sk_test_madeup0123456789")
		// an open page is told
		assert.notStrictEqual(seenNow().mark, before)
		// it is no copy: what is drawn next is seen at once, but another key is not
		assert.isNull(board.publicLinks.list(22)[0]?.keptAt)
		write("next", "Mail: sk_test_another9876543210", 30)
		assert.include(seenNow().body, "sk_test_madeup0123456789")
		assert.include(seenNow().body, "Mail: …")
		// a yes to what was there before is no yes to this
		try {
			refresh(digest, 31)
			assert.fail("it was let")
		} catch (error) {
			assert.isTrue(isRefused(error) && error.tag === "Changed", String(error))
		}
		refresh(null, 32)
		assert.notInclude(seenNow().body, "sk_test_madeup0123456789")
	})

	it("keeps the version it was made for when that loses its label, until the link is turned off", () => {
		const sql = memory()
		const board = makeBoard(sql)
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.docs.create({ id: "f", kind: "design", title: "Shop" }, person(ADA, 2), "create")
		board.designs.edit("f", 0, [add("top", "frame", { page: FIRST_PAGE })], person(ADA, 3))
		const mark = board.designs.nameVersion("f", { label: "Shown" }, person(ADA, 4))
		board.publicLinks.make(link("then", String(mark)), person(ADA, 5))
		board.designs.nameVersion("f", { label: "", mark }, person(ADA, 6))
		const thinned = () => {
			dropUnnamed(sql, "f", -1)
			dropOld(sql, "f", 0)
			return Option.isSome(board.publicLinks.view("then", 7, at))
		}
		assert.isTrue(thinned())
		board.publicLinks.revoke("link_then", person(ADA, 8))
		thinned()
		assert.deepStrictEqual(sql.all("SELECT mark FROM design_versions WHERE file = 'f'"), [])
	})

	it("has a mark that moves with what the link shows, and costs the same however much is drawn", () => {
		const inner = memory()
		let read: Array<string> = []
		let rowsRead = 0
		const sql: Sql = {
			...inner,
			all: (query, ...binds) => {
				const found = inner.all(query, ...binds)
				read.push(query)
				rowsRead += found.length
				return found
			},
		}
		const board = makeBoard(sql)
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.docs.create({ id: "f", kind: "design", title: "Shop" }, person(ADA, 2), "create")
		board.designs.edit("f", 0, [add("top", "frame", { page: FIRST_PAGE })], person(ADA, 3))
		const pinned = String(board.designs.nameVersion("f", { label: "Shown" }, person(ADA, 4)))
		const share = (id: string, version: string | null) => {
			const item = { kind: "design" as const, id: "f" }
			board.publicLinks.make(
				{ id, digest: id, item, version, expiresAt: null, site: null, confirmed: null, keys: null },
				person(ADA, 5),
			)
		}
		share("live", null)
		share("then", pinned)
		const markOf = (id: string) => Option.getOrUndefined(board.publicLinks.mark(id, 6))
		const cost = (work: () => void) => {
			read = []
			rowsRead = 0
			work()
			return { statements: read.length, rows: rowsRead, queries: read.join("\n") }
		}
		markOf("live")
		const small = cost(() => void markOf("live"))
		const edit = (id: string, op: Op) => {
			const { outcomes } = board.designs.edit("f", 0, [{ ...op, id }], person(ADA, 10))
			assert.deepStrictEqual(outcomes, ["applied"], id)
		}
		let live = markOf("live")
		const then = markOf("then")
		const moved = (what: string, work: () => void) => {
			work()
			const now = markOf("live")
			assert.notStrictEqual(now, live, what)
			// the page and the page's own question agree, or it would load itself again for ever
			const page = Option.getOrThrow(board.publicLinks.view("live", 6, at))
			assert.strictEqual(page.mark, now, what)
			live = now
		}
		moved("a layer", () => edit("a", add("words", "text", { parent: "top" }, {}, "Hello")))
		moved("its words", () => edit("b", set("words", "content", "Bye")))
		moved("a token", () =>
			edit("c", { id: "", _tag: "SetToken", token: "color-brand", value: "#112233" }),
		)
		moved("a page", () =>
			edit("d", { id: "", _tag: "AddPage", page: "p2", name: "Two", place: "r" }),
		)
		moved("an undo", () => {
			const line = board.history("doc", "f").findLast(({ field }) => field === "canvas")
			board.undo(line?.seq ?? 0, person(ADA, 11), "undo")
		})
		assert.strictEqual(markOf("then"), then, "a version stands still")
		moved("its title", () => {
			board.docs.edit("f", "title", "Shop", "Store", person(ADA, 12), "title")
		})
		assert.notStrictEqual(markOf("then"), then, "but its title is the design's")

		const many = Array.from({ length: 200 }, (_, n) => ({
			...add(`many-${n}`, "text", { parent: "top" }, {}, "More words"),
		}))
		board.designs.edit("f", 0, many, person(ADA, 13))
		const large = cost(() => void markOf("live"))
		assert.deepStrictEqual([large.statements, large.rows], [small.statements, small.rows])
		assert.notMatch(large.queries, /design_(?:layers|pages|tokens|fonts|text_styles|motions)/u)
		// the counter counts: a page drawn reads every layer
		assert.isAbove(cost(() => void board.publicLinks.view("live", 6, at)).rows, 200)

		board.publicLinks.revoke("live", person(ADA, 14))
		assert.isUndefined(markOf("live"))
		board.docs.edit("f", "archived", false, true, person(ADA, 15), "archive")
		assert.isUndefined(markOf("then"))
	})
})
