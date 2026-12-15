import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { archivedWords } from "../src/design/FileMenu.ts"
import { DocsSidebar } from "../src/DocsSidebar.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { pictureOf } from "../src/whiteboard/BoardPictures.ts"
import { Track } from "../src/ui/uicontext/components/canvas/Viewport.ts"
import { NOWHERE, sayingOf } from "../src/whiteboard/Peers.ts"
import { WhiteboardSaver } from "../src/whiteboard/Saver.ts"
import { WhiteboardPage } from "../src/whiteboard/WhiteboardPage.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A whiteboard on its page, beside the list of them, over a real board.

const File = Html.component({
	name: "File",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						Toaster(h, {
							children: [
								h.div.children(
									DocsSidebar(h, {
										key: "whiteboards",
										props: { kind: "whiteboard", current: "w" },
									}),
									WhiteboardSaver(h, {
										key: "saver",
										open: "w",
										children: WhiteboardPage(h, { key: "page", props: { id: "w" } }),
									}),
								),
							],
						}),
				}),
		}),
})

/** What is in the page header's trail, where the whiteboard's name stands. */
const inTrail = (locator: Locator.Locator) =>
	Locator.inside(HtmlLocator.role("navigation", { name: "Breadcrumb" }), locator)

const seeded = () =>
	world((board) => {
		board.docs.create({ id: "w", kind: "whiteboard", title: "Launch sketch" }, person(BEA, 2), "k1")
		board.whiteboards.change(
			"w",
			[
				{
					_tag: "Create",
					shapes: [
						{ id: "n1", kind: "text", name: "Text", x: 40, y: 40, w: 120, h: 24, text: "Ship it" },
						// a shape of a kind the canvas doesn't know is left out, not the board
						{ id: "n2", kind: "hologram", name: "?", x: 0, y: 0, w: 1, h: 1 },
					],
				},
			],
			person(BEA, 3),
			"k2",
		)
	})

describe("a whiteboard's page", () => {
	it("lists the whiteboard, draws what the board holds, and offers the tools", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("navigation", { name: "Whiteboards" }),
						HtmlLocator.role("link", { name: "Launch sketch" }),
					),
				)
				.toExist()
			yield* page.expect(Locator.text("Ship it")).toExist()
			// and the one left out is counted
			yield* page.expect(Locator.text("1 shape couldn't be shown.")).toExist()
			yield* page.expect(HtmlLocator.role("toolbar", { name: "Tools" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// the header's buttons stand as close as a design's: nothing waits between File and Comments,
	// and the saving sign, empty at rest, is first in the row, where its words grow away from them
	it("keeps File and Comments side by side, the saving sign before them", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Ship it")).toExist()
			const comments = page.root.get(HtmlLocator.role("button", { name: "Comments" }))
			const row = page.root
				.all(Locator.tag("div"))
				.find((each) => each.children?.includes(comments))
			assert.deepStrictEqual(
				// a part the page draws only to listen (a hidden span) takes no place in the row
				(row?.children ?? [])
					.filter((each) => each.attrs?.["hidden"] === undefined)
					.map((each) => (each.attrs?.["role"] === "status" ? "status" : Locator.textOf(each))),
				["status", "File", "Comments"],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// A bookmark or a notice to a whiteboard that was erased: a blank page reads as an empty board.
	it("says there is no such whiteboard, in place of a board to draw on", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("There's no such whiteboard.")).toExist()
			yield* page.expect(HtmlLocator.role("toolbar", { name: "Tools" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN by touch: a shape locked from its look sheet could not be picked again, so nothing
	// offered to unlock it. Undo was the only way back, and not after leaving the board.
	// SEEN: an archived board's tools were just gone and nothing said why
	it("says a whiteboard is archived, where its File menu was", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const open = yield* HtmlPlay.make(File, {})
			yield* open.expect(HtmlLocator.role("button", { name: "File" })).toExist()
			yield* open.expect(Locator.text(archivedWords("whiteboards"))).toBeAbsent()
			board.docs.edit("w", "archived", false, true, person(BEA, 30), "arch")
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text(archivedWords("whiteboards"))).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: the bar's button says Q keeps the tool picked, and Q did nothing
	it("keeps the tool picked on Q, as the bar's button says", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const keep = HtmlLocator.role("button", { name: "Keep the tool picked after drawing, Q" })
			yield* page.expect(keep).toHaveAttribute("aria-pressed", "false")
			yield* page.press("q")
			yield* page.expect(keep).toHaveAttribute("aria-pressed", "true")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("offers to unlock every locked shape, since a locked one can't be picked", async () => {
		const { board, layer } = seeded()
		board.whiteboards.change(
			"w",
			[{ _tag: "Patch", patches: [{ id: "n1", patch: { locked: true } }] }],
			person(BEA, 4),
			"k3",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Unlock all" }))
			// with none locked there is nothing to offer
			yield* page.expect(HtmlLocator.role("button", { name: "Unlock all" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.notStrictEqual(board.whiteboards.shape("w", "n1")?.locked, true)
	})

	// SEEN: a shape hidden by its key was gone from the board, and only Undo brought it back
	it("offers to show every hidden shape, since a hidden one can't be picked", async () => {
		const { board, layer } = seeded()
		board.whiteboards.change(
			"w",
			[{ _tag: "Patch", patches: [{ id: "n1", patch: { hidden: true } }] }],
			person(BEA, 4),
			"k3",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Show hidden" }))
			// with none hidden there is nothing to offer
			yield* page.expect(HtmlLocator.role("button", { name: "Show hidden" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.notStrictEqual(board.whiteboards.shape("w", "n1")?.hidden, true)
	})

	it("is named from its own page, and the list says the new name", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Rename" }))
			yield* page.change(HtmlLocator.label("Name"), "  Launch plan  ")
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("navigation", { name: "Whiteboards" }),
						HtmlLocator.role("link", { name: "Launch plan" }),
					),
				)
				.toExist()
			// the menu is back, for the next thing
			yield* page.expect(HtmlLocator.role("button", { name: "File" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.docs.get("w")?.title, "Launch plan")
	})

	// one way to each: the board has no buttons of its own for them
	it("offers a picture of the board in File, and only there", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			for (const name of ["Save as picture", "Copy as picture"]) {
				yield* page.expect(HtmlLocator.role("button", { name })).toBeAbsent()
			}
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			// with something drawn, both are there to pick (a browser draws the picture itself)
			for (const name of ["Save as picture", "Copy as picture"]) {
				yield* page
					.expect(
						HtmlLocator.role("menuitem", { name }).pipe(Locator.and(Locator.attr("aria-disabled"))),
					)
					.toBeAbsent()
				yield* page.expect(HtmlLocator.role("menuitem", { name })).toExist()
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("offers it as an SVG, and as a picture with no background, in File", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			for (const name of [
				"Save as picture",
				"Save as picture, no background",
				"Save as SVG",
				"Copy as picture",
				"Copy as picture, no background",
				"Copy as SVG",
			]) {
				yield* page
					.expect(
						HtmlLocator.role("menuitem", { name }).pipe(Locator.and(Locator.attr("aria-disabled"))),
					)
					.toBeAbsent()
				yield* page.expect(HtmlLocator.role("menuitem", { name })).toExist()
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps its name when the field is left empty or Escape is pressed", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Rename" }))
			// the field has the caret as it opens: the next keys are the name
			yield* page.expect(HtmlLocator.label("Name")).toBeFocused()
			yield* page.change(HtmlLocator.label("Name"), "   ")
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Rename" }))
			// and the second time too, which an attribute read once for a page did not give
			yield* page.expect(HtmlLocator.label("Name")).toBeFocused()
			yield* page.keydown(HtmlLocator.label("Name"), "Escape")
			yield* page.expect(HtmlLocator.role("button", { name: "File" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.docs.get("w")?.title, "Launch sketch")
	})

	// SEEN on the live app: a click on the name did nothing, and Rename opened a field at the
	// header's far end, away from the name it renamed
	it("is renamed where its name stands, by a click on the name", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(inTrail(HtmlLocator.role("button", { name: "Launch sketch" })))
			// the name becomes a field in its place, holding the name, with the caret
			yield* page.expect(inTrail(HtmlLocator.label("Name"))).toHaveValue("Launch sketch")
			yield* page.expect(inTrail(HtmlLocator.label("Name"))).toBeFocused()
			yield* page.change(inTrail(HtmlLocator.label("Name")), "Launch plan")
			yield* page.expect(inTrail(HtmlLocator.label("Name"))).toBeAbsent()
			yield* page.expect(inTrail(HtmlLocator.role("button", { name: "Launch plan" }))).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.docs.get("w")?.title, "Launch plan")
	})

	it("puts its name back on Escape, and keeps no empty name", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(inTrail(HtmlLocator.role("button", { name: "Launch sketch" })))
			yield* page.keydown(inTrail(HtmlLocator.label("Name")), "Escape")
			yield* page.expect(inTrail(HtmlLocator.label("Name"))).toBeAbsent()
			yield* page.click(inTrail(HtmlLocator.role("button", { name: "Launch sketch" })))
			yield* page.change(inTrail(HtmlLocator.label("Name")), "   ")
			yield* page.expect(inTrail(HtmlLocator.role("button", { name: "Launch sketch" }))).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.docs.get("w")?.title, "Launch sketch")
	})

	it("opens the same field from File > Rename, where the name stands", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Rename" }))
			yield* page.expect(inTrail(HtmlLocator.label("Name"))).toHaveValue("Launch sketch")
			yield* page.expect(inTrail(HtmlLocator.label("Name"))).toBeFocused()
			// one field: none beside the menu
			yield* page.expect(HtmlLocator.label("Name")).toHaveCount(1)
			yield* page.keydown(inTrail(HtmlLocator.label("Name")), "Enter")
			yield* page.expect(inTrail(HtmlLocator.role("button", { name: "Launch sketch" }))).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("does not offer an archived whiteboard's name to rename", async () => {
		const { board, layer } = seeded()
		board.docs.edit("w", "archived", false, true, person(BEA, 30), "arch")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text(archivedWords("whiteboards"))).toExist()
			yield* page
				.expect(inTrail(HtmlLocator.role("button", { name: "Launch sketch" })))
				.toBeAbsent()
			yield* page.expect(inTrail(Locator.text("Launch sketch"))).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: archiving threw the person to the app's first page, with no word and no way back
	it("is archived from its own page and stays there, with Restore", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Archive" }))
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("navigation", { name: "Whiteboards" }),
						HtmlLocator.role("link", { name: "Launch sketch" }),
					),
				)
				.toBeAbsent()
			assert.strictEqual(board.docs.get("w")?.archived, true)
			yield* page.expect(Locator.text(archivedWords("whiteboards"))).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Restore" }))
			yield* page.expect(HtmlLocator.role("button", { name: "File" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.docs.get("w")?.archived, false)
	})

	it("shows what someone else drew when the workspace nudges it, before any pulse", async () => {
		const { board, layer, nudge } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Ship it")).toExist()
			board.whiteboards.change(
				"w",
				[
					{
						_tag: "Create",
						shapes: [
							{ id: "n9", kind: "text", name: "Text", x: 40, y: 90, w: 120, h: 24, text: "By Cy" },
						],
					},
				],
				person("cy@example.com", 60_000),
				"k9",
			)
			// a nudge for another whiteboard reads nothing here
			yield* nudge("other")
			yield* TestHost.settle
			yield* page.expect(Locator.text("By Cy")).toBeAbsent()
			// no pulse and no time passing: the nudge alone brings it
			yield* nudge("w")
			yield* TestHost.settle
			yield* page.expect(Locator.text("By Cy")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// the board refuses a step on a whiteboard archived meanwhile: the canvas must not keep
	// showing what the board does not have
	it("takes a refused step off the canvas, and says why", async () => {
		const { board, layer } = seeded()
		board.messages.post(
			{
				id: "c1",
				homeType: "doc",
				home: "w",
				body: "Say when, too",
				spot: { quote: "Ship it", at: 0, item: "n1", place: { page: "board", x: 160, y: 40 } },
			},
			person(BEA, 9),
			"k9",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Ship it")).toExist()
			// the comment's shape is picked from the comments, as a press on it would
			yield* page.click(HtmlLocator.role("button", { name: "Comments 1" }))
			yield* page.click(
				Locator.inside(
					HtmlLocator.role("complementary", { name: "Comments" }),
					HtmlLocator.role("button", { name: /Ship it/u }),
				),
			)
			// the words are in the comments too: it is the canvas's own drawing that is looked for
			const drawn = Locator.inside(
				HtmlLocator.role("application", { name: "Launch sketch" }),
				Locator.text("Ship it"),
			)
			yield* page.expect(drawn).toExist()
			// someone archives the whiteboard, and this page has not heard
			board.docs.edit("w", "archived", false, true, person("cy@example.com", 50), "k-arch")
			yield* page.click(HtmlLocator.role("button", { name: "Delete" }))
			// the refusal is said: the step was taken here and sent
			yield* page.expect(Locator.text("This is archived. Restore it to change it.")).toExist()
			// the board refused it, so the canvas draws what the board has
			yield* page.expect(drawn).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		// the board never took it
		assert.notStrictEqual(board.whiteboards.shape("w", "n1"), undefined)
	})

	it("counts the comments on its shapes and shows them, pinned, when asked", async () => {
		const { board, layer } = seeded()
		board.messages.post(
			{
				id: "c1",
				homeType: "doc",
				home: "w",
				body: "Say when, too",
				spot: { quote: "Ship it", at: 0, item: "n1", place: { page: "board", x: 160, y: 40 } },
			},
			person(BEA, 9),
			"k9",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const comments = HtmlLocator.role("button", { name: "Comments 1" })
			yield* page.expect(comments).toExist()
			yield* page.expect(Locator.text("Say when, too")).toBeAbsent()
			yield* page.click(comments)
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("complementary", { name: "Comments" }),
						Locator.text("Say when, too"),
					),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

// a box with a line around it and nothing inside: any white in its picture is the background
const BOX = [
	{
		id: "b",
		kind: "rect",
		name: "Rectangle",
		x: 0,
		y: 0,
		w: 80,
		h: 40,
		strokes: [{ id: "b-s", color: "#1E1E1E" }],
	},
] as const

describe("a picture of a whiteboard", () => {
	it("is on white as the board is drawn, or on nothing when asked with no background", () => {
		const white = 'fill="#FFFFFF"'
		const saved = pictureOf("saved", BOX, [])
		assert.strictEqual(saved?.to, "png")
		assert.isTrue(saved?.svg.includes(white))
		const clear = pictureOf("saved-clear", BOX, [])
		assert.strictEqual(clear?.to, "png")
		assert.isFalse(clear?.svg.includes(white))
		const copied = pictureOf("copied-clear", BOX, [])
		assert.strictEqual(copied?.to, "clipboard")
		assert.isFalse(copied?.svg.includes(white))
	})

	it("is saved as an SVG file, the drawing as it is", () => {
		const svg = pictureOf("svg", BOX, [])
		assert.strictEqual(svg?.to, "svg")
		assert.isTrue(svg?.svg.startsWith("<svg"))
	})
})

describe("the others on a whiteboard", () => {
	const ADA = "ada@example.com"
	const view = { x: 0, y: 0, w: 800, h: 600 }

	it("are followed by a press on their picture, until the board is moved", async () => {
		const { layer, here, points, sent } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Ship it")).toExist()
			yield* here("w", [ADA, BEA])
			yield* TestHost.settle
			const face = HtmlLocator.role("button", { name: `Follow ${ADA}` })
			const on = face.pipe(Locator.and(Locator.attr("aria-pressed", "true")))
			yield* page.expect(on).toBeAbsent()
			yield* page.click(face)
			yield* page.expect(on).toExist()
			yield* points("w", {
				from: ADA,
				tab: 1,
				at: sayingOf({ at: { x: 1, y: 1 }, laser: true, view }, []),
			})
			yield* TestHost.settle
			yield* page.expect(Locator.attr("data-laser", `${ADA}:1`)).toExist()
			yield* page.expect(on).toExist()
			// a view led by theirs is not told back to them: two who follow each other stay still
			const told = () => sent.at(-1)?.at
			yield* page.mounted(Track, { _tag: "MeasuredViewport", w: 400, h: 400 })
			yield* TestHost.settle
			const before = told()
			yield* points("w", {
				from: ADA,
				tab: 1,
				at: sayingOf({ ...NOWHERE, view: { ...view, x: 500 } }, []),
			})
			yield* TestHost.settle
			yield* page.expect(on).toExist()
			assert.deepEqual(told(), before)
			// moving the board stops it, and that is told
			yield* page.mounted(Track, { _tag: "ScrolledWheel", x: 0, y: 0, dx: 100, dy: 0, zoom: false })
			yield* TestHost.settle
			yield* page.expect(on).toBeAbsent()
			// half their scale, so the same view is as wide as theirs, 100 pixels further on
			assert.deepInclude(told(), { view: [700, -100, 800, 800] })
			// they leave, and there is no one to follow
			yield* here("w", [BEA])
			yield* TestHost.settle
			yield* page.expect(face).toBeAbsent()
			// whoever is here is told of this page each time that changes
			assert.isAbove(sent.filter((each) => each.here === "w").length, 1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
