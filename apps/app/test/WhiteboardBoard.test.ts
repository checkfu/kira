import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it, vi } from "vitest"
import { AttachFiles } from "../src/Kira.ts"
import { Board, MeasureWidth } from "../src/whiteboard/Board.ts"
import { FIRST, ReadChoices } from "../src/whiteboard/Choices.ts"
import { offered } from "../src/whiteboard/Offered.ts"
import { world } from "./world.ts"

// The whiteboard's canvas with its bars, by itself: what it offers, locked and not.

const TheBoard = Html.component({
	name: "TheBoard",
	model: Schema.Struct({ shown: Schema.NullOr(Schema.String) }),
	message: Schema.TaggedStruct("Showed", {}),
	props: Schema.Struct({
		locked: Schema.Boolean,
		bare: Schema.Boolean,
		links: Schema.optional(Schema.Boolean),
	}),
}).make({
	init: () => ({ shown: null }),
	update: ($) => $.evolve({ shown: "a" }),
	view: (h, m) =>
		h.div.children(
			// the page showing one of its shapes picks it: how these scenes select without a pointer
			h.button
				.attrs({ type: "button" })
				.on("click", { _tag: "Showed" as const })
				.children("Show a"),
			Board(h, {
				key: "board",
				props: {
					id: "w",
					label: "Roadmap sketch",
					shapes: h.props.bare
						? []
						: h.props.links === true
							? [
									{
										id: "a",
										kind: "rect",
										name: "Plan",
										x: 0,
										y: 0,
										w: 80,
										h: 40,
										link: "https://example.com/plan",
									},
									// a board edited by hand: nothing but a web address is ever a link
									{
										id: "b",
										kind: "rect",
										name: "Trap",
										x: 200,
										y: 0,
										w: 80,
										h: 40,
										link: "javascript:alert(1)",
									},
								]
							: [{ id: "a", kind: "rect", name: "Rectangle", x: 0, y: 0, w: 80, h: 40 }],
					mark: 1,
					sending: false,
					peers: [],
					pins: [],
					shown: m.shown,
					locked: h.props.locked,
					prefix: "t",
				},
			}),
		),
})

const tool = (name: RegExp) => HtmlLocator.role("button", { name })

// Two boxes, one red, bold and dashed, the other as a box is drawn; the page shows either, which
// picks it: how this scene picks one without a pointer
const TwoBoxes = Html.component({
	name: "TwoBoxes",
	model: Schema.Struct({ shown: Schema.NullOr(Schema.String), asked: Schema.Int }),
	message: Schema.TaggedStruct("Showed", { id: Schema.String }),
}).make({
	init: () => ({ shown: null, asked: 0 }),
	update: ($, { id }) =>
		$.evolve({ shown: `${id}:${$.model.asked + 1}`, asked: $.model.asked + 1 }),
	view: (h, m) =>
		h.div.children(
			["a", "b"].map((id) =>
				h.button
					.key(id)
					.attrs({ type: "button" })
					.on("click", { _tag: "Showed" as const, id })
					.children(`Pick ${id}`),
			),
			Board(h, {
				key: "board",
				props: {
					id: "w",
					label: "Two boxes",
					shapes: [
						{
							id: "a",
							kind: "rect",
							name: "Rectangle",
							x: 0,
							y: 0,
							w: 80,
							h: 40,
							strokes: [{ id: "a-s", color: "#E03131" }],
							strokeWidth: 4,
							dash: "dashed",
						},
						{
							id: "b",
							kind: "rect",
							name: "Rectangle",
							x: 200,
							y: 0,
							w: 80,
							h: 40,
							strokes: [{ id: "b-s", color: "#1E1E1E" }],
							strokeWidth: 2,
							dash: "solid",
						},
					],
					mark: 1,
					sending: false,
					peers: [],
					pins: [],
					shown: m.shown,
					locked: false,
					prefix: "t",
				},
			}),
		),
})

// as a Mac sends them: Alt makes C a ç and V a √, so the key's place is what names them
const COPY_LOOK = { code: "KeyC", meta: true, alt: true } as const
const PASTE_LOOK = { code: "KeyV", meta: true, alt: true } as const

const checked = (name: string) =>
	HtmlLocator.role("radio", { name }).pipe(Locator.and(Locator.attr("aria-checked", "true")))

// SEEN: C and Shift+P picked a comment pin and a highlighter the bar does not show:
// the tool changed with nothing on the bar to say so, and the keys sheet listed a Laser.
describe("the tools a whiteboard offers", () => {
	it("are the ones its bar shows: a key picks no other", () => {
		for (const tool of ["select", "hand", "rect", "diamond", "ellipse", "arrow", "line"] as const) {
			assert.isTrue(offered(tool), tool)
		}
		for (const tool of ["pen", "text", "image", "eraser", "sticky", "frame", "laser"] as const) {
			assert.isTrue(offered(tool), tool)
		}
		for (const tool of ["highlighter", "comment", "path"] as const) {
			assert.isFalse(offered(tool), tool)
		}
	})
})

// KIR-365: a shape's link is a mark at its top right. A press of the mark opens it in a new tab; a
// shape that is only selected opens nothing, and an address that is not http or https is no link.
describe("a link on a shape", () => {
	it("is a mark that opens its address in a new tab, and only for a web address", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBoard, { locked: false, bare: false, links: true })
			const mark = HtmlLocator.role("link", { name: "Open the link on Plan" })
			yield* page.expect(mark).toHaveAttribute("href", "https://example.com/plan")
			yield* page.expect(mark).toHaveAttribute("target", "_blank")
			yield* page.expect(mark).toHaveAttribute("rel", "noopener noreferrer")
			yield* page.expect(HtmlLocator.role("link", { name: "Open the link on Trap" })).toBeAbsent()
			// picking the shape is not a press of its mark
			yield* page.click(HtmlLocator.role("button", { name: "Show a" }))
			yield* page.expect(mark).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

const mark = (name: string) => HtmlLocator.role("link", { name: `Open the link on ${name}` })

describe("setting a shape's link", () => {
	const MOD_K = { code: "KeyK", meta: true } as const

	it("is Mod+K on the one shape picked: a field takes a web address, saves it, and takes it off", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBoard, { locked: false, bare: false })
			// nothing picked: the key is the workspace search's, and the board does not take it
			yield* page.press("k", MOD_K)
			yield* page.expectIgnored()
			yield* page.expect(HtmlLocator.role("dialog", { name: "Link on Rectangle" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Show a" }))
			yield* page.press("k", MOD_K)
			yield* page.expect(HtmlLocator.role("dialog", { name: "Link on Rectangle" })).toExist()
			// what is not a web address is told so, and cannot be saved
			yield* page.type(HtmlLocator.label("Link"), "javascript:alert(1)")
			yield* page.expect(Locator.text("A link starts with http:// or https://")).toExist()
			yield* page
				.expect(HtmlLocator.role("button", { name: "Save" }))
				.toHaveAttribute("disabled", "")
			yield* page.type(HtmlLocator.label("Link"), "https://example.com/plan")
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
			yield* page.expect(mark("Rectangle")).toHaveAttribute("href", "https://example.com/plan")
			// again: the field holds it, and Remove takes it off
			yield* page.press("k", MOD_K)
			yield* page.expect(HtmlLocator.label("Link")).toHaveValue("https://example.com/plan")
			yield* page.click(HtmlLocator.role("button", { name: "Remove link" }))
			yield* page.expect(mark("Rectangle")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

const opened = <Model, Msg, Events, Props>(page: HtmlPlay.HtmlPlay<Model, Msg, Events, Props>) =>
	Effect.gen(function* () {
		yield* page.click(HtmlLocator.role("button", { name: "Board menu" }))
		yield* page.fire(HtmlLocator.role("menuitem", { name: "Preferences" }), "keydown", {
			key: "ArrowRight",
		})
		yield* TestHost.settle
	})

describe("a whiteboard's canvas", () => {
	it("offers its tools, picks one, and shows the look of what it will draw", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBoard, { locked: false, bare: false })
			yield* page.expect(HtmlLocator.role("toolbar", { name: "Tools" })).toExist()
			yield* page.expect(tool(/^Select/u)).toHaveAttribute("aria-pressed", "true")
			// nothing done yet: no step to take back
			yield* page
				.expect(HtmlLocator.role("button", { name: "Undo" }))
				.toHaveAttribute("disabled", "")
			yield* page.click(tool(/^Rectangle/u))
			yield* page.expect(tool(/^Rectangle/u)).toHaveAttribute("aria-pressed", "true")
			yield* page.expect(tool(/^Select/u)).toHaveAttribute("aria-pressed", "false")
			// a tool's digit picks it, as its button says
			yield* page.press("4")
			yield* page.expect(tool(/^Ellipse/u)).toHaveAttribute("aria-pressed", "true")
			yield* page.expect(tool(/^Image/u)).toExist()
			// and so does pointing things out to the others
			yield* page.click(tool(/^Laser/u))
			yield* page.expect(tool(/^Laser/u)).toHaveAttribute("aria-pressed", "true")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("on a phone keeps the everyday tools in its bar, and the rest a press away in More", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBoard, { locked: false, bare: false })
			yield* page.expect(tool(/^Diamond/u)).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "More tools" })).toBeAbsent()
			yield* page.mounted(MeasureWidth, { _tag: "MeasuredWidth", narrow: true })
			for (const name of [/^Select/u, /^Draw/u, /^Sticky note/u, /^Rectangle/u, /^Arrow/u]) {
				yield* page.expect(tool(name)).toExist()
			}
			yield* page.expect(tool(/^Diamond/u)).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "More tools" })).toExist()
			// one picked from More takes the place of the last: as many in the bar, so More and Style
			// stay on a 390px screen. The one that left is in More, and back once another is picked
			yield* page.click(HtmlLocator.role("button", { name: "More tools" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Diamond" }))
			yield* page.expect(tool(/^Diamond/u)).toHaveAttribute("aria-pressed", "true")
			yield* page.expect(tool(/^Arrow/u)).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "More tools" }))
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Diamond" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("menuitem", { name: "Arrow" }))
			yield* page.expect(tool(/^Arrow/u)).toHaveAttribute("aria-pressed", "true")
			yield* page.expect(tool(/^Diamond/u)).toBeAbsent()
			// a tool alone opens no look on a phone, where it would cover the top of the board
			yield* page.click(tool(/^Rectangle/u))
			yield* page.expect(HtmlLocator.role("group", { name: "Style" })).toBeAbsent()
			// wide again: every tool in the bar, and the look of what the tool draws
			yield* page.mounted(MeasureWidth, { _tag: "MeasuredWidth", narrow: false })
			yield* page.expect(tool(/^Diamond/u)).toExist()
			yield* page.expect(HtmlLocator.role("group", { name: "Style" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("on a phone says that a picture chosen waits to be placed: a wide board's hint does", async () => {
		const { layer } = world(() => {})
		// it is still being kept with the whiteboard, which takes nothing from placing it
		const keeping = AttachFiles.toLayer(Effect.succeed(() => Effect.never))
		// a browser's picture, there as soon as it is asked for
		vi.stubGlobal(
			"Image",
			class extends EventTarget {
				naturalWidth = 200
				naturalHeight = 100
				set src(_: string) {
					queueMicrotask(() => this.dispatchEvent(new Event("load")))
				}
			},
		)
		const says = Locator.text("Tap where the picture goes")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBoard, { locked: false, bare: false })
			yield* page.mounted(MeasureWidth, { _tag: "MeasuredWidth", narrow: true })
			yield* page.expect(says).toBeAbsent()
			yield* page.fire(HtmlLocator.label("Add a picture"), "change", {
				files: [new File(["x"], "photo.png", { type: "image/png" })],
			})
			yield* Effect.promise(
				() =>
					new Promise<void>((done) => {
						setTimeout(done, 50)
					}),
			)
			yield* page.expect(says).toExist()
			yield* page.mounted(MeasureWidth, { _tag: "MeasuredWidth", narrow: false })
			yield* page.expect(says).toBeAbsent()
			yield* page.mounted(MeasureWidth, { _tag: "MeasuredWidth", narrow: true })
			yield* page.click(tool(/^Select/u))
			yield* page.expect(says).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([layer, keeping]), Effect.runPromise)
		vi.unstubAllGlobals()
	})

	it("on a phone keeps the look off the board: a sheet over the tools, opened from the bar, closed by a touch of the board", async () => {
		const { layer } = world(() => {})
		const look = HtmlLocator.role("group", { name: "Style" })
		const opener = HtmlLocator.role("button", { name: "Style" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBoard, { locked: false, bare: false })
			yield* page.mounted(MeasureWidth, { _tag: "MeasuredWidth", narrow: true })
			// nothing picked: nothing to style
			yield* page.expect(opener).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Show a" }))
			// picked: the board stays clear, and the bar offers the look
			yield* page.expect(look).toBeAbsent()
			yield* page.expect(opener).toHaveAttribute("aria-expanded", "false")
			yield* page.click(opener)
			yield* page.expect(look).toExist()
			yield* page.expect(opener).toHaveAttribute("aria-expanded", "true")
			// any touch of the board puts it away
			yield* page.fire(Locator.attr("data-board-canvas", ""), "pointerdown", {})
			yield* page.expect(look).toBeAbsent()
			yield* page.expect(opener).toHaveAttribute("aria-expanded", "false")
			// the button closes it too
			yield* page.click(opener)
			yield* page.click(opener)
			yield* page.expect(look).toBeAbsent()
			// wide: the look is beside the board whenever something is picked, with no button for it
			yield* page.mounted(MeasureWidth, { _tag: "MeasuredWidth", narrow: false })
			yield* page.expect(look).toExist()
			yield* page.expect(opener).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("offers nothing to change it with when it is locked", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBoard, { locked: true, bare: false })
			yield* page.expect(HtmlLocator.role("toolbar", { name: "Tools" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Undo" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says what to do while there is nothing on it, to those who can draw", async () => {
		const { layer } = world(() => {})
		const hint = Locator.text("Nothing on this board yet")
		await Effect.gen(function* () {
			const bare = yield* HtmlPlay.make(TheBoard, { locked: false, bare: true })
			yield* bare.expect(hint).toExist()
			// with the keys that draw, and the double-click that writes
			yield* bare
				.expect(Locator.text("Pick a tool above and drag on the board, or press "))
				.toExist()
			yield* bare.expect(Locator.text(" for an arrow. Double-click anywhere to write.")).toExist()
			for (const key of ["R", "O", "A"]) {
				yield* bare.expect(Locator.inside(Locator.tag("kbd"), Locator.text(key))).toExist()
			}
			// what each bar is for is written beside it, and a file opens from here
			for (const note of ["Open, save and export", "Shortcuts and help"]) {
				yield* bare.expect(Locator.text(note)).toExist()
			}
			// the middle says to pick a tool once: no second hint under the toolbar saying the same
			yield* bare.expect(Locator.text("Pick a tool and start drawing")).toBeAbsent()
			yield* bare.expect(HtmlLocator.role("button", { name: "Add shapes from file…" })).toExist()
			// gone with a tool in hand, and back without one
			yield* bare.press("2")
			yield* bare.expect(hint).toBeAbsent()
			yield* bare.press("1")
			yield* bare.expect(hint).toExist()
			// a phone has no keys: the tools are below
			yield* bare.mounted(MeasureWidth, { _tag: "MeasuredWidth", narrow: true })
			yield* bare
				.expect(Locator.text("Pick a tool below, then drag on the board to draw."))
				.toExist()
			yield* bare.expect(Locator.text("Shortcuts and help")).toBeAbsent()
			// with something on it, or locked, there is nothing to say
			const drawn = yield* HtmlPlay.make(TheBoard, { locked: false, bare: false })
			yield* drawn.expect(hint).toBeAbsent()
			const locked = yield* HtmlPlay.make(TheBoard, { locked: true, bare: true })
			yield* locked.expect(hint).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// a board is a plain sheet by default; the grid is a choice its person makes once, for every board
	it("is a plain sheet until its person asks for the grid, and keeps the grid for those who did", async () => {
		const { layer } = world(() => {})
		const grid = HtmlLocator.role("menuitemcheckbox", { name: "Show grid" })
		const shown = grid.pipe(Locator.and(Locator.attr("aria-checked", "true")))
		// this browser's storage, as a page has it
		const kept = new Map<string, string>()
		Object.assign(globalThis, {
			localStorage: {
				getItem: (key: string) => kept.get(key) ?? null,
				setItem: (key: string, value: string) => void kept.set(key, value),
				removeItem: (key: string) => void kept.delete(key),
			},
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBoard, { locked: false, bare: false })
			yield* page.mounted(ReadChoices, { ...FIRST, grid: false, marquee: "enclosed" })
			yield* opened(page)
			yield* page.click(grid)
			// the grid is drawn now, and this browser keeps the choice for the next board
			yield* page.expect(shown).toExist()
			assert.strictEqual(kept.get("whiteboard-grid"), "shown")
			// someone who chose the grid before finds it on the next board they open
			const next = yield* HtmlPlay.make(TheBoard, { locked: false, bare: false })
			yield* next.mounted(ReadChoices, { ...FIRST, grid: true, marquee: "enclosed" })
			yield* opened(next)
			yield* next.expect(shown).toExist()
			// and taking it away is kept too
			yield* next.click(grid)
			assert.isFalse(kept.has("whiteboard-grid"))
		}).pipe(
			Effect.scoped,
			Effect.provide(layer),
			Effect.ensuring(Effect.sync(() => Reflect.deleteProperty(globalThis, "localStorage"))),
			Effect.runPromise,
		)
	})

	it("copies the look of one shape with Mod+Alt+C and pastes it on another with Mod+Alt+V, as one step", async () => {
		const { layer } = world(() => {})
		const undo = HtmlLocator.role("button", { name: "Undo" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TwoBoxes, {})
			// nothing picked, nothing copied: the keys change nothing
			yield* page.press("ç", COPY_LOOK)
			yield* page.click(HtmlLocator.role("button", { name: "Pick b" }))
			yield* page.press("√", PASTE_LOOK)
			yield* page.expect(checked("Black")).toExist()
			yield* page.expect(undo).toHaveAttribute("disabled", "")
			// the red box's look, copied, and put on the other
			yield* page.click(HtmlLocator.role("button", { name: "Pick a" }))
			yield* page.press("ç", COPY_LOOK)
			yield* page.click(HtmlLocator.role("button", { name: "Pick b" }))
			yield* page.press("√", PASTE_LOOK)
			for (const name of ["Red", "Extra bold", "Dashed"]) {
				yield* page.expect(checked(name)).toExist()
			}
			// one undo takes all of it back
			yield* page.click(undo)
			yield* page.expect(checked("Black")).toExist()
			yield* page.expect(checked("Bold")).toExist()
			yield* page.expect(checked("Solid")).toExist()
			yield* page.expect(undo).toHaveAttribute("disabled", "")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("draws round arrows until another type is picked, and names the types as they look", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBoard, { locked: false, bare: false })
			yield* page.press("5")
			const type = HtmlLocator.role("radiogroup", { name: "Arrow type" })
			yield* page
				.expect(Locator.inside(type, HtmlLocator.role("radio", { name: "Round" })))
				.toHaveAttribute("aria-checked", "true")
			for (const name of ["Sharp", "Elbow"]) {
				yield* page.click(Locator.inside(type, HtmlLocator.role("radio", { name })))
				yield* page
					.expect(Locator.inside(type, HtmlLocator.role("radio", { name })))
					.toHaveAttribute("aria-checked", "true")
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// undo, Delete and the arrows are the canvas's; a tool just clicked must not keep them from it
	it("has the canvas hear its keys while one of its bars is focused", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBoard, { locked: false, bare: false })
			// the region the canvas takes keys from holds the canvas and the bars alike
			const region = Locator.attr("data-canvas-keys", "")
			yield* page.expect(region).toExist()
			yield* page
				.expect(Locator.inside(region, HtmlLocator.role("toolbar", { name: "Tools" })))
				.toExist()
			yield* page
				.expect(Locator.inside(region, HtmlLocator.role("button", { name: "Undo" })))
				.toExist()
			yield* page
				.expect(Locator.inside(region, HtmlLocator.role("application", { name: "Roadmap sketch" })))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
