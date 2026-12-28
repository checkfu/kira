import { person } from "@kira/board/Values"
import { Effect, Layer, Option, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { archivedWords } from "../src/design/FileMenu.ts"
import { DocsSidebar } from "../src/DocsSidebar.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Track } from "../src/ui/uicontext/components/canvas/Viewport.ts"
import { lookCovers } from "../src/whiteboard/LookRoom.ts"
import { NOWHERE, sayingOf } from "../src/whiteboard/Peers.ts"
import { WhiteboardSaver } from "../src/whiteboard/Saver.ts"
import { ReadView, restoredView } from "../src/whiteboard/ViewKept.ts"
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
	it.each([
		{ command: "Duplicate", keys: ["d"] },
		{ command: "Copy and Paste", keys: ["c", "v"] },
		{ command: "Group", keys: ["g"] },
	])("keeps the saved copy when using $command after Back", async ({ command, keys }) => {
		const { board, layer } = seeded()
		const history = Router.memoryHistory("/whiteboard/w")
		const services = () => Layer.mergeAll(layer, Router.memory({ routes: AppRoute, history }))
		const texts = () => board.whiteboards.read("w").shapes.filter((shape) => shape.kind === "text")
		const onAll = (...shortcuts: ReadonlyArray<string>) =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.mounted(Track, { _tag: "MeasuredViewport", w: 800, h: 600 })
				for (const key of ["a", ...shortcuts]) {
					yield* page.mounted(Track, {
						_tag: "PressedKey",
						key,
						repeat: false,
						shift: false,
						alt: false,
						mod: true,
					})
				}
				yield* TestHost.settle
			})
		await Effect.gen(function* () {
			yield* onAll("d")
			assert.lengthOf(texts(), 2)
			const router = yield* Router.Router
			yield* router.push(AppRoute.Whiteboards())
		}).pipe(Effect.scoped, Effect.provide(services()), Effect.runPromise)
		history.go(-1)
		await onAll(...keys).pipe(Effect.scoped, Effect.provide(services()), Effect.runPromise)
		if (command === "Group") {
			const group = board.whiteboards.read("w").shapes.find((shape) => shape.kind === "group")
			assert.isDefined(group)
			assert.deepStrictEqual(
				texts().map((shape) => shape.parent),
				[group.id, group.id],
			)
		} else {
			assert.lengthOf(texts(), 4)
		}
	})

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

	// the header's buttons stand as close as a design's: nothing waits between Share, File and
	// Comments, and the saving sign, empty at rest, is first in the row, where its words grow away
	it("keeps Share, File and Comments side by side, the saving sign before them", async () => {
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
				["status", "Share", "File", "Comments"],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// A bookmark or a notice to a whiteboard that was erased: a blank page reads as an empty board.
	it("says there is no such whiteboard, in place of a board to draw on", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("There's no such whiteboard")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Comments" })).toBeAbsent()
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

	// KIR-1029: Export image is in the board's own menu, once, and the header's File holds the page's own
	it("opens Export image from the board's menu, and File has none", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Ship it")).toExist()
			const exportItem = HtmlLocator.role("menuitem", { name: /^Export image/u })
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Rename" })).toExist()
			yield* page.expect(exportItem).toBeAbsent()
			const dialog = HtmlLocator.role("dialog", { name: "Export image" })
			yield* page.click(HtmlLocator.role("button", { name: "Board menu" }))
			yield* page.click(exportItem)
			yield* page.expect(dialog).toExist()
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

/** What a page tells others of its view: the part of the board on its screen, x first. */
const Told = Schema.Struct({ view: Schema.optional(Schema.Array(Schema.Finite)) })

describe("a look beside the board", () => {
	it("brings what is picked out from under it, so it is seen beside it", async () => {
		// SEEN: a shape at the board's left edge was picked, and the look then covered it
		const { layer, here, sent } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Ship it")).toExist()
			yield* here("w", [BEA, "ada@example.com"])
			yield* TestHost.settle
			yield* page.mounted(Track, { _tag: "MeasuredViewport", w: 800, h: 600 })
			yield* TestHost.settle
			const viewX = () =>
				Option.getOrUndefined(Schema.decodeUnknownOption(Told)(sent.at(-1)?.at))?.view?.[0]
			// the board is moved so the text is by the left edge, where the look would cover it
			yield* page.mounted(Track, { _tag: "ScrolledWheel", x: 0, y: 0, dx: 400, dy: 0, zoom: false })
			yield* TestHost.settle
			assert.isBelow(40 - (viewX() ?? 0), lookCovers(true))
			yield* page.mounted(Track, {
				_tag: "PressedKey",
				key: "a",
				repeat: false,
				shift: false,
				alt: false,
				mod: true,
			})
			yield* TestHost.settle
			// the text starts 40 in, the view at its own size: it is on the screen past the look
			assert.isAtLeast(40 - (viewX() ?? 0), lookCovers(true))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a shape made beside the look", () => {
	it("is where it was made: the view is not moved to bring it clear of the look", async () => {
		const { layer, here, sent } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Ship it")).toExist()
			yield* here("w", [BEA, "ada@example.com"])
			yield* TestHost.settle
			yield* page.mounted(Track, { _tag: "MeasuredViewport", w: 800, h: 600 })
			yield* TestHost.settle
			const view = () =>
				Option.getOrUndefined(Schema.decodeUnknownOption(Told)(sent.at(-1)?.at))?.view ?? []
			const key = (name: string) =>
				page.mounted(Track, {
					_tag: "PressedKey",
					key: name,
					repeat: false,
					shift: false,
					alt: false,
					mod: true,
				})
			// the text is picked, and brought clear of the look
			yield* page.mounted(Track, { _tag: "ScrolledWheel", x: 0, y: 0, dx: 400, dy: 0, zoom: false })
			yield* key("a")
			yield* TestHost.settle
			const before = view()
			// moved back to the board's edge, a copy of it made is where it is made, under the look
			yield* page.mounted(Track, {
				_tag: "ScrolledWheel",
				x: 0,
				y: 0,
				dx: -200,
				dy: 0,
				zoom: false,
			})
			yield* TestHost.settle
			const scrolled = view()
			assert.notDeepEqual(scrolled, before)
			yield* key("d")
			yield* TestHost.settle
			assert.deepStrictEqual(view(), scrolled)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
	// SEEN: a box drawn from under the look threw the view half a screen to the side at the release
	it("is where it was drawn too, and is brought clear once it is picked again", async () => {
		const { layer, here, sent } = seeded()
		const mods = { shift: false, alt: false, mod: false }
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Ship it")).toExist()
			yield* here("w", [BEA, "ada@example.com"])
			yield* TestHost.settle
			yield* page.mounted(Track, { _tag: "MeasuredViewport", w: 800, h: 600 })
			// far from the text, so only what is drawn here is at the press
			yield* page.mounted(Track, { _tag: "ScrolledWheel", x: 0, y: 0, dx: 0, dy: 900, zoom: false })
			yield* TestHost.settle
			const view = () =>
				Option.getOrUndefined(Schema.decodeUnknownOption(Told)(sent.at(-1)?.at))?.view ?? []
			const press = (x: number, y: number) =>
				page.mounted(Track, {
					_tag: "PressedPointer",
					by: "mouse",
					x,
					y,
					button: 0,
					clicks: 1,
					...mods,
				})
			const release = (x: number, y: number) =>
				page.mounted(Track, { _tag: "ReleasedPointer", x, y, ...mods })
			const start = view()
			yield* page.click(HtmlLocator.role("button", { name: /^Rectangle/u }))
			yield* press(100, 200)
			yield* page.mounted(Track, { _tag: "MovedPointer", by: "mouse", x: 300, y: 300, ...mods })
			yield* release(300, 300)
			yield* TestHost.settle
			assert.deepStrictEqual(view(), start)
			// let go of, then picked by its edge
			yield* press(600, 500)
			yield* release(600, 500)
			yield* press(300, 250)
			yield* release(300, 250)
			yield* TestHost.settle
			assert.notDeepEqual(view(), start)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a press on a shape beside the look", () => {
	const mods = { shift: false, alt: false, mod: false }
	const text = { x: 40, y: 40, w: 120, h: 24 }

	/** A press at the text's middle, `by` pixels of drag, then the release: the view before and after each. */
	const pressed = async (by: number) => {
		const { layer, here, sent, board } = seeded()
		return await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Ship it")).toExist()
			yield* here("w", [BEA, "ada@example.com"])
			yield* TestHost.settle
			yield* page.mounted(Track, { _tag: "MeasuredViewport", w: 800, h: 600 })
			yield* page.mounted(Track, { _tag: "ScrolledWheel", x: 0, y: 0, dx: 200, dy: 0, zoom: false })
			yield* TestHost.settle
			const view = () =>
				Option.getOrUndefined(Schema.decodeUnknownOption(Told)(sent.at(-1)?.at))?.view ?? []
			const start = view()
			// the text's middle, on the screen, as the view is now
			const x = text.x - (start[0] ?? 0) + text.w / 2
			const y = text.y - (start[1] ?? 0) + text.h / 2
			yield* page.mounted(Track, {
				_tag: "PressedPointer",
				by: "mouse",
				x,
				y,
				button: 0,
				clicks: 1,
				...mods,
			})
			yield* TestHost.settle
			const pressedAt = view()
			for (let step = 1; step <= 4; step++) {
				yield* page.mounted(Track, {
					_tag: "MovedPointer",
					by: "mouse",
					x: x + (by * step) / 4,
					y,
					...mods,
				})
			}
			yield* TestHost.settle
			const draggedAt = view()
			yield* page.mounted(Track, { _tag: "ReleasedPointer", x: x + by, y, ...mods })
			yield* TestHost.settle
			return {
				start,
				pressedAt,
				draggedAt,
				end: view(),
				moved: board.whiteboards.read("w").shapes.find((shape) => shape.id === "n1")?.x,
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	}

	it("leaves the view where it is through a drag, so the shape stays under the pointer", async () => {
		// SEEN as a risk: the pick at the press brought the shape clear of the look, mid-drag
		const run = await pressed(100)
		assert.deepStrictEqual(run.pressedAt, run.start)
		assert.deepStrictEqual(run.draggedAt, run.start)
		assert.deepStrictEqual(run.end, run.start)
		assert.strictEqual(run.moved, text.x + 100)
	})

	it("is brought clear of the look when it is only picked", async () => {
		const run = await pressed(0)
		assert.isAtLeast(text.x - (run.end[0] ?? 0), lookCovers(true))
	})
})

describe("where a person last looked", () => {
	const around = async (
		kept: { x: number; y: number; w: number; h: number } | null,
		level: string,
	) => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Ship it")).toExist()
			// what this browser kept, as the page's reading of it answers, and then the board measured
			yield* page.mounted(ReadView, kept)
			yield* page.mounted(Track, { _tag: "MeasuredViewport", w: 400, h: 400 })
			yield* TestHost.settle
			yield* page.expect(Locator.text(level)).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	}

	it("is where the board opens again, while a shape is there", async () => {
		// SEEN by a newcomer: a reload went back to the start, whatever zoom and pan had been left
		await around({ x: 20, y: 20, w: 200, h: 150 }, "200%")
		// nothing kept, or a view with nothing of the board in it: as it always opened
		await around(null, "100%")
		await around({ x: 9000, y: 9000, w: 200, h: 150 }, "100%")
	})

	it("is kept as the box the board is told to keep in view, centred, and only while a shape is in it", () => {
		const shape = { x: 40, y: 40, w: 120, h: 24 }
		assert.deepStrictEqual(restoredView({ x: 20, y: 20, w: 200, h: 150 }, [shape]), {
			x: 120,
			y: 95,
			w: 200,
			h: 150,
		})
		assert.isNull(restoredView({ x: 5000, y: 5000, w: 200, h: 150 }, [shape]))
		assert.isNull(restoredView({ x: 20, y: 20, w: 200, h: 150 }, []))
		assert.isNull(restoredView(null, [shape]))
		assert.isNull(restoredView(undefined, [shape]))
	})
})
