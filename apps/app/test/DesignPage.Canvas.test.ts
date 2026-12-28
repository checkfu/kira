// the page asks for the set when the tab opens: here already, it answers before the next press
import "@kira/board/IconSet"
import { iconOf } from "@kira/board/Icons"
import { iconHtml } from "../src/design/IconPicker.ts"
import { layersIn } from "@kira/board/Canvas"
import { FIRST_PAGE } from "@kira/board/Designs"
import { person } from "@kira/board/Values"
import { Effect, Layer } from "effect"
import { TestClock } from "effect/testing"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ShowPicked } from "../src/design/Folds.ts"
import { Drag as TreeDrag } from "../src/design/LayerTree.ts"
import { centredOn, designTrail } from "../src/design/DesignPage.ts"
import { DesignPlayPage } from "../src/design/DesignPlayPage.ts"
import { familyOf } from "../src/design/Fonts.ts"
import type { Places } from "../src/design/ViewKept.ts"
import type { Box as StageBox } from "../src/design/StageTypes.ts"
import { boardBox, ReadPlaces, stillOnPage, withPlace } from "../src/design/ViewKept.ts"
import { dropped, droppedTogether, widened } from "../src/design/Layers.ts"
import { carriedOf } from "../src/design/Carried.ts"
import {
	framedOnView,
	onAPhone,
	openedOn,
	widthFitted,
	zoomPivot,
	FIT_FOOT,
	FIT_HEAD,
	stillThere,
} from "../src/design/DesignPageRead.ts"
import { PointTrack } from "../src/design/PathEdit.ts"
import { PenTrack } from "../src/design/Pen.ts"
import { Track } from "../src/design/StageTrack.ts"
import { ariaShortcut } from "../src/ui/uicontext/components/Menu.ts"
import { BEA } from "./world.ts"
import {
	labels,
	File,
	seeded,
	read,
	topFrames,
	frameNamed,
	canvasText,
	plain,
	ENTER,
	toolInBar,
	zoomLevel,
	boxAt,
	drawnAs,
	layerRow,
	cameraOf,
	px,
	item,
	row,
	pageItem,
} from "./designFile.ts"

// A design file's page on a real board, in parts of its own so the parts run side by side
// (designFile.ts has what they share).
const BELL = { name: "bell", words: [], shapes: '<path d="M0 0h9"/>' }

describe("a design file's page", () => {
	// SEEN (KIR-1405): two nameless frames side by side were both "Frame" in Layers and over the canvas
	it.each(["page", "card"])("numbers unnamed %s frames as in Layers", async (home) => {
		const { board, layer } = seeded()
		const nameless = (id: string, layerId: string, place: string) => ({
			id,
			_tag: "AddLayer" as const,
			layer: layerId,
			kind: "frame",
			home: home === "page" ? { page: FIRST_PAGE } : { parent: "card" },
			place,
			name: "",
			styles: { width: "100px", height: "100px" },
		})
		board.designs.edit(
			"f",
			0,
			[nameless("o9", "one", "m"), nameless("o10", "two", "n")],
			person(BEA, 12),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Frame" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Frame 2" })).toExist()
			if (home === "page") {
				yield* page.expect(Locator.text("Frame 2")).toHaveCount(2)
			}
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			const under = home === "page" ? ["two", "one"] : ["two", "card"]
			yield* page.mounted(Track, { _tag: "Listed", layers: under })
			yield* page.fire(canvas, "contextmenu", { clientX: 40, clientY: 40, button: 2 })
			yield* page
				.expect(HtmlLocator.role("menuitem", { name: home === "page" ? "Frame" : "Card" }))
				.toHaveCount(1)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Frame 2" }))
			yield* page.expect(canvas).toHaveAttribute("data-selected", "two")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("sets a drawing's stroke, its width and its fill on its svg", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o9",
					_tag: "AddLayer",
					layer: "mark",
					kind: "vector",
					home: { parent: "card" },
					place: "p",
					name: "Path",
					content:
						'<svg viewBox="0 0 10 10" fill="none" stroke="#18181b"><path d="M0 0h10"/></svg>',
				},
			],
			person(BEA, 12),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Path" }))
			yield* page.expect(HtmlLocator.label("Stroke")).toHaveValue("#18181b")
			yield* page.change(HtmlLocator.label("Stroke"), "#2563eb")
			yield* page.change(HtmlLocator.label("Stroke width"), "4")
			// a drawing's own fill is the one named Fill; the layer's behind it is its Background
			yield* page.expect(HtmlLocator.role("region", { name: "Background" })).toExist()
			yield* page.change(HtmlLocator.label("Fill", { exact: true }), "#fde68a")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(
			read(board).find((each) => each.id === "mark")?.content,
			// the wider stroke gets room: half its change on every side
			'<svg viewBox="-1 -1 12 12" stroke="#2563eb" stroke-width="4" fill="#fde68a"><path d="M0 0h10"/></svg>',
		)
	})

	it("gives a drawing's stroke a token of the design, and draws it in the token's color", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{ id: "line", _tag: "SetToken", token: "color-line", value: "#0f766e" },
				{
					id: "drawn",
					_tag: "AddLayer",
					layer: "mark",
					kind: "vector",
					home: { parent: "card" },
					place: "p",
					name: "Path",
					content: '<svg viewBox="0 0 10 10" fill="none" stroke="#18181b"></svg>',
				},
			],
			person(BEA, 12),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Path" }))
			yield* page.click(HtmlLocator.role("button", { name: "Pick stroke" }))
			yield* page.click(HtmlLocator.role("button", { name: "color-line" }))
			yield* page
				.expect(HtmlLocator.role("img", { name: "Path" }))
				.toHaveAttribute("src", /stroke%3D%22%230f766e%22/)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.include(
			read(board).find((each) => each.id === "mark")?.content ?? "",
			'stroke="var(--color-line)"',
		)
	})

	it("puts an icon in the picked frame, swaps it for another, and keeps its color", async () => {
		const { board, layer } = seeded()
		const icons = () => read(board).filter((each) => each.kind === "vector" && !each.deleted)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("radio", { name: "Icons" }))
			yield* page.type(HtmlLocator.label("Find an icon"), "bell")
			yield* page.click(HtmlLocator.role("button", { name: "bell" }))
			yield* page.expect(HtmlLocator.role("img", { name: "bell" })).toExist()
			yield* page.change(HtmlLocator.label("Stroke"), "#2563eb")
			yield* page.click(HtmlLocator.role("button", { name: "Swap" }))
			const inspector = HtmlLocator.role("complementary", { name: "Inspector" })
			yield* page.type(Locator.inside(inspector, HtmlLocator.label("Find an icon")), "star")
			yield* page.click(Locator.inside(inspector, HtmlLocator.role("button", { name: "star" })))
			yield* page.mounted(Track, { _tag: "DroppedIcon", html: iconHtml(BELL), frame: "card" })
			yield* page.expect(HtmlLocator.role("img", { name: "bell" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(
			icons().map((each) => [each.parent, iconOf(each.content), each.name]),
			[
				["card", "star", "star"],
				["card", "bell", "bell"],
			],
		)
		assert.include(icons()[0]?.content ?? "", 'stroke="#2563eb"')
	})

	it("shows a button as it looks on hover, and keeps what is set there for hover alone", async () => {
		const { board, layer } = seeded()
		const card = () => read(board).find((each) => each.id === "card")?.styles
		const rest = card()?.["opacity"]
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			const show = HtmlLocator.label("Show state")
			yield* page.change(HtmlLocator.label("Acts as"), "button")
			yield* page.change(show, "hover")
			yield* page.change(HtmlLocator.label("Opacity"), "50")
			yield* page.change(HtmlLocator.label("Width", { exact: true }), "300")
			yield* page.expect(HtmlLocator.label("Opacity")).toHaveValue("50")
			const reset = HtmlLocator.role("button", { name: "Reset opacity to default" })
			yield* page.expect(reset).toExist()
			yield* page.change(show, "")
			yield* page.expect(HtmlLocator.label("Opacity")).toHaveValue("")
			yield* page.change(show, "hover")
			assert.strictEqual(card()?.["hover:opacity"], "0.5")
			yield* page.click(reset)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(card()?.["press"], "button")
		assert.strictEqual(card()?.["opacity"], rest)
		assert.strictEqual(card()?.["width"], "300px")
		assert.isUndefined(card()?.["hover:opacity"])
	})

	// One use of the canvas at a time: each pair a person can reach, the second started while the
	// first is going.
	it("closes a drawing's points when the pen is taken up, and when the page is presented", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o9",
					_tag: "AddLayer",
					layer: "mark",
					kind: "vector",
					home: { parent: "card" },
					place: "p",
					name: "Path",
					content:
						'<svg viewBox="0 0 20 20" fill="none" stroke="#18181b"><path d="M2 2 L18 2 L18 18"/></svg>',
				},
			],
			person(BEA, 12),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const points = HtmlLocator.role("application", { name: "Points" })
			const pen = HtmlLocator.role("button", { name: "Pen" })
			const open = Effect.gen(function* () {
				yield* page.click(HtmlLocator.role("button", { name: "Path" }))
				yield* page.mounted(Track, {
					_tag: "Measured",
					box: { x: 100, y: 100, width: 20, height: 20 },
					lie: { width: 20, height: 20, turn: 0 },
				})
				yield* page.mounted(Track, { _tag: "PressedStageKey", ...ENTER })
				yield* page.expect(points).toExist()
			})
			// points, then the pen: the points close and the pen is up
			yield* open
			yield* page.click(pen)
			yield* page.expect(points).toBeAbsent()
			yield* page.expect(pen).toHaveAttribute("aria-pressed", "true")
			// the pen, then points: the pen is put away
			yield* page.click(pen)
			yield* open
			yield* page.expect(pen).toHaveAttribute("aria-pressed", "false")
			// points, then presenting: the points close
			yield* page.click(HtmlLocator.role("button", { name: "Present" }))
			yield* page.expect(points).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps the path the pen has drawn when the page is presented", async () => {
		const { board, layer } = seeded()
		const vectors = () => read(board).filter((each) => each.kind === "vector" && !each.deleted)
		assert.strictEqual(vectors().length, 0)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const pen = HtmlLocator.role("button", { name: "Pen" })
			yield* page.click(pen)
			const frame = { id: "card", left: 0, top: 0, borderLeft: 0, borderTop: 0 }
			yield* page.mounted(PenTrack, { _tag: "PenPressed", x: 10, y: 10, frame })
			yield* page.mounted(PenTrack, { _tag: "PenReleased" })
			yield* page.mounted(PenTrack, { _tag: "PenPressed", x: 60, y: 40, frame })
			yield* page.mounted(PenTrack, { _tag: "PenReleased" })
			yield* page.click(HtmlLocator.role("button", { name: "Present" }))
			// the pen is put away with what it drew kept, as Enter keeps it
			yield* page.expect(layerRow("Path")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(vectors().length, 1)
	})

	// SEEN in a browser: a path drawn in a frame took two presses of undo, one of which changed
	// nothing to see. The path and the frame's becoming its origin went as two edits.
	it("keeps a path drawn in a frame as one change: one undo takes all of it back", async () => {
		const { board, layer } = seeded()
		const lines = () => board.history("doc", "f").filter((each) => each.field === "canvas").length
		const card = () => read(board).find((each) => each.id === "card")?.styles["position"]
		const vectors = () => read(board).filter((each) => each.kind === "vector" && !each.deleted)
		const before = lines()
		assert.isUndefined(card())
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Pen" }))
			const frame = { id: "card", left: 0, top: 0, borderLeft: 0, borderTop: 0 }
			yield* page.mounted(PenTrack, { _tag: "PenPressed", x: 10, y: 10, frame })
			yield* page.mounted(PenTrack, { _tag: "PenReleased" })
			yield* page.mounted(PenTrack, { _tag: "PenPressed", x: 60, y: 40, frame })
			yield* page.mounted(PenTrack, { _tag: "PenReleased" })
			yield* page.mounted(PenTrack, { _tag: "PenKey", key: "Enter" })
			// what is drawn is selected, as anything added is
			yield* page.expect(HtmlLocator.label("Name")).toHaveValue("Path")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(vectors().length, 1)
		assert.strictEqual(vectors()[0]?.parent, "card")
		assert.strictEqual(card(), "relative")
		assert.strictEqual(lines(), before + 1)
	})

	// SEEN in a browser: a text was undone, a path was drawn where no frame is, and ⌘⇧Z then
	// brought the text back. A change of the page's own leaves nothing to redo; this one did not.
	it("leaves nothing to redo after a path is drawn where no frame is", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Hello there"))
			yield* page.change(HtmlLocator.label("Words"), "Goodbye")
			yield* page.click(layerRow("Card"))
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* page.click(HtmlLocator.role("button", { name: "Pen" }))
			yield* page.mounted(PenTrack, { _tag: "PenPressed", x: 500, y: 300, frame: null })
			yield* page.mounted(PenTrack, { _tag: "PenReleased" })
			yield* page.mounted(PenTrack, { _tag: "PenPressed", x: 560, y: 340, frame: null })
			yield* page.mounted(PenTrack, { _tag: "PenReleased" })
			yield* page.mounted(PenTrack, { _tag: "PenKey", key: "Enter" })
			yield* page.press("z", { code: "KeyZ", meta: true, shift: true })
			yield* page.expect(Locator.text("Nothing to redo")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// as a text or a rectangle does: on empty canvas, what the pen draws comes in a frame of its own
	it("keeps a path drawn where no frame is, in a frame of its own around it", async () => {
		const { board, layer } = seeded()
		const live = () => read(board).filter((each) => !each.deleted)
		const had = new Set(live().map((each) => each.id))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Pen" }))
			yield* page.expect(Locator.text("Click to start a path", { exact: false })).toExist()
			yield* page.mounted(PenTrack, { _tag: "PenPressed", x: 500, y: 300, frame: null })
			yield* page.mounted(PenTrack, { _tag: "PenReleased" })
			yield* page.expect(Locator.text("Start a path inside a frame.")).toBeAbsent()
			// a frame under a later point does not take the path: it began on its own
			const card = { id: "card", left: 0, top: 0, borderLeft: 0, borderTop: 0 }
			yield* page.mounted(PenTrack, { _tag: "PenPressed", x: 560, y: 340, frame: card })
			yield* page.mounted(PenTrack, { _tag: "PenReleased" })
			yield* page.mounted(PenTrack, { _tag: "PenKey", key: "Enter" })
			yield* page.expect(HtmlLocator.role("button", { name: "Path" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const made = live().filter((each) => !had.has(each.id))
		const path = made.find((each) => each.kind === "vector")
		const frame = made.find((each) => each.kind === "frame")
		assert.isDefined(path)
		assert.isDefined(frame)
		assert.strictEqual(path?.parent, frame?.id)
		assert.isNull(frame?.parent ?? null)
	})

	// SEEN in a browser (KIR-1186): the frame was kept at the page's corner, up and left of the
	// points, so the path jumped on Enter. A rectangle's frame stays where it was dragged; so does this.
	it("keeps a path drawn where no frame is at the place its points were clicked", async () => {
		const { board, layer } = seeded()
		const live = () => read(board).filter((each) => !each.deleted)
		const had = new Set(live().map((each) => each.id))
		let camera = { x: 0, y: 0, zoom: 1 }
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			camera = cameraOf(String(page.root.get(Locator.attr("data-plane", "")).attrs?.["style"]))
			yield* page.click(HtmlLocator.role("button", { name: "Pen" }))
			for (const [x, y] of [
				[500, 300],
				[650, 250],
				[700, 400],
			] as const) {
				yield* page.mounted(PenTrack, { _tag: "PenPressed", x, y, frame: null })
				yield* page.mounted(PenTrack, { _tag: "PenReleased" })
			}
			yield* page.mounted(PenTrack, { _tag: "PenKey", key: "Enter" })
			yield* page.expect(HtmlLocator.role("button", { name: "Path" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const made = live().filter((each) => !had.has(each.id))
		const frame = made.find((each) => each.kind === "frame")
		const path = made.find((each) => each.kind === "vector")
		const at = (screen: number, from: number) => screen / camera.zoom + from
		const frameLeft = px(frame?.styles.left ?? "")
		const frameTop = px(frame?.styles.top ?? "")
		const pathLeft = px(path?.styles.left ?? "")
		const pathTop = px(path?.styles.top ?? "")
		// the drawing's corner on the page is the frame's corner and its place in it: about the
		// leftmost and topmost points, less the stroke's room
		assert.approximately(frameLeft + pathLeft, at(500, camera.x), 4)
		assert.approximately(frameTop + pathTop, at(250, camera.y), 4)
	})

	it("keeps a top frame whose text cannot stand on the page, by key and menu", async () => {
		const { board, layer } = seeded()
		const before = read(board)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const card = layerRow("Card")
			yield* page.click(card)
			yield* page.keydown(card, "G", { code: "KeyG", meta: true, shift: true })
			assert.deepStrictEqual(read(board), before)
			yield* page.expect(layerRow("Hello there")).toExist()
			yield* page.fire(card, "contextmenu", { clientX: 40, clientY: 40, button: 2 })
			yield* page.expect(item(/^Ungroup/u)).toHaveAttribute("aria-disabled", "true")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN in a browser (KIR-1203): two rows picked in Layers, ⌘G made the frame and drew it picked,
	// and ⌘⇧G then did nothing. The row the caret was on went with the redrawn list.
	it("ungroups with ⌘⇧G straight after ⌘G pressed on the Layers rows", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o9",
					_tag: "AddLayer",
					layer: "mark",
					kind: "vector",
					home: { parent: "card" },
					place: "p",
					name: "Path",
					content:
						'<svg viewBox="0 0 20 20" fill="none" stroke="#18181b"><path d="M2 2 L18 2"/></svg>',
				},
			],
			person(BEA, 12),
		)
		const parentOf = (id: string) =>
			read(board).find((each) => each.id === id && !each.deleted)?.parent ?? null
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Hello there"))
			yield* page.focus(layerRow("Path"))
			yield* page.keydown(layerRow("Path"), "Enter", { shift: true })
			const spot = { wide: false, tall: false, slot: null, width: 40, height: 20 }
			yield* page.mounted(Track, {
				_tag: "MeasuredSpots",
				spots: [
					{ ...spot, layer: "title", left: 10, top: 10 },
					{ ...spot, layer: "mark", left: 10, top: 40 },
				],
			})
			yield* page.press("g", { code: "KeyG", meta: true })
			assert.notStrictEqual(parentOf("title"), "card")
			yield* page.expect(layerRow("Frame")).toBeFocused()
			yield* page.keydown(layerRow("Frame"), "G", { code: "KeyG", meta: true, shift: true })
			yield* page.expect(layerRow("Frame")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(parentOf("title"), "card")
		assert.strictEqual(parentOf("mark"), "card")
	})

	it("puts a point on a drawing's path and takes it away, leaving the drawing", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o9",
					_tag: "AddLayer",
					layer: "mark",
					kind: "vector",
					home: { parent: "card" },
					place: "p",
					name: "Path",
					content:
						'<svg viewBox="0 0 20 20" fill="none" stroke="#18181b"><path d="M2 2 L18 2 L18 18"/></svg>',
				},
			],
			person(BEA, 12),
		)
		const drawn = () => read(board).find((each) => each.id === "mark")?.content
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			yield* page.click(HtmlLocator.role("button", { name: "Path" }))
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 100, y: 100, width: 20, height: 20 },
				lie: { width: 20, height: 20, turn: 0 },
			})
			yield* page.mounted(Track, { _tag: "PressedStageKey", ...ENTER })
			const points = HtmlLocator.role("application", { name: "Points" })
			yield* page.expect(points).toExist()
			// a press on its first stretch, half way along: a point there, written when let go
			yield* page.mounted(PointTrack, { _tag: "PointAdded", x: 110, y: 103 })
			yield* page.mounted(PointTrack, { _tag: "PointReleased" })
			assert.strictEqual(
				drawn(),
				'<svg viewBox="0 0 20 20" fill="none" stroke="#18181b"><path d="M2 2 L10 2 L18 2 L18 18"/></svg>',
			)
			// the canvas's own Backspace stands down while the points are open: the drawing stays
			yield* page.keydown(canvas, "Backspace")
			yield* page.expect(points).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Path" })).toExist()
			// the points' Backspace takes away the point last pressed
			yield* page.mounted(PointTrack, { _tag: "PointDeleted" })
			yield* page.expect(points).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(
			drawn(),
			'<svg viewBox="0 0 20 20" fill="none" stroke="#18181b"><path d="M2 2 L18 2 L18 18"/></svg>',
		)
	})

	it("bends a drawing's path by a point's handles, and goes on with it by the pen", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o9",
					_tag: "AddLayer",
					layer: "mark",
					kind: "vector",
					home: { parent: "card" },
					place: "p",
					name: "Path",
					content: '<svg viewBox="0 0 40 20"><path d="M2 10 L20 10 L38 10"/></svg>',
				},
			],
			person(BEA, 12),
		)
		const d = () =>
			/ d="([^"]*)"/u.exec(read(board).find((each) => each.id === "mark")?.content ?? "")?.[1]
		const lies = {
			box: { x: 100, y: 100, width: 40, height: 20 },
			lie: { width: 40, height: 20, turn: 0 },
		}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Path" }))
			yield* page.mounted(Track, { _tag: "Measured", ...lies })
			yield* page.mounted(Track, { _tag: "PressedStageKey", ...ENTER })
			// the corner in the middle made smooth, then one side of it pulled down alone
			yield* page.mounted(PointTrack, { _tag: "PointTurned", index: 1 })
			assert.strictEqual(d(), "M2 2 C2 2 14 2 20 2 C26 2 38 2 38 2")
			yield* page.mounted(PointTrack, { _tag: "HandlePressed", side: "out" })
			yield* page.mounted(PointTrack, { _tag: "PointDragged", dx: 0, dy: 6, alt: true })
			yield* page.mounted(PointTrack, { _tag: "PointReleased" })
			assert.include(d() ?? "", "C2 2 14 2 20 2 C26 ")
			yield* page.mounted(PointTrack, { _tag: "PointsDone" })
			// the pen on its last point goes on from there, in the same drawing
			const before = read(board).length
			const end = { x: 138, y: 102 }
			yield* page.click(HtmlLocator.role("button", { name: "Pen" }))
			yield* page.mounted(PenTrack, {
				_tag: "PenPressed",
				...end,
				frame: null,
				drawings: [{ layer: "mark", ...lies }],
			})
			yield* page.mounted(PenTrack, { _tag: "PenReleased" })
			yield* page.mounted(PenTrack, { _tag: "PenPressed", x: 138, y: 150, frame: null })
			yield* page.mounted(PenTrack, { _tag: "PenReleased" })
			yield* page.mounted(PenTrack, { _tag: "PenKey", key: "Enter" })
			assert.lengthOf(read(board), before)
			assert.match(d() ?? "", / L38 \d+$/u)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN in a browser: Enter kept a path, and the next Enter and Backspace did nothing to it. The
	// pen's sheet had the caret, and went; the caret was left on the page.
	it("gives the canvas the caret back once the pen keeps a path", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			yield* page.click(HtmlLocator.role("button", { name: "Pen" }))
			const frame = { id: "card", left: 0, top: 0, borderLeft: 0, borderTop: 0 }
			for (const [x, y] of [
				[10, 10],
				[60, 40],
				[20, 70],
			] as const) {
				yield* page.mounted(PenTrack, { _tag: "PenPressed", x, y, frame })
				yield* page.mounted(PenTrack, { _tag: "PenReleased" })
			}
			yield* page.mounted(PenTrack, { _tag: "PenKey", key: "Enter" })
			yield* page.expect(HtmlLocator.label("Name")).toHaveValue("Path")
			yield* page.expect(canvas).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN in a browser: Escape closed a path's points, and Backspace then did nothing. The points'
	// sheet had the caret, and went; the caret was left on the page.
	it("gives the canvas the caret back once a path's points close", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o9",
					_tag: "AddLayer",
					layer: "mark",
					kind: "vector",
					home: { parent: "card" },
					place: "p",
					name: "Path",
					content:
						'<svg viewBox="0 0 20 20" fill="none" stroke="#18181b"><path d="M2 2 L18 2 L18 18"/></svg>',
				},
			],
			person(BEA, 12),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			const points = HtmlLocator.role("application", { name: "Points" })
			yield* page.click(HtmlLocator.role("button", { name: "Path" }))
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 100, y: 100, width: 20, height: 20 },
				lie: { width: 20, height: 20, turn: 0 },
			})
			yield* page.mounted(Track, { _tag: "PressedStageKey", ...ENTER })
			yield* page.expect(points).toExist()
			yield* page.mounted(PointTrack, { _tag: "PointsDone" })
			yield* page.expect(points).toBeAbsent()
			yield* page.expect(canvas).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("moves a layer into another frame, and renames the page with nothing selected", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.change(HtmlLocator.label("Page name"), "Sign in")
			yield* page.expect(HtmlLocator.role("button", { name: "Sign in" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Frame 2" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.change(HtmlLocator.label("Inside"), frameNamed(board, "Frame 2"))
			yield* page.expect(HtmlLocator.label("Inside")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(
			read(board).find((each) => each.id === "title")?.parent,
			frameNamed(board, "Frame 2"),
		)
		// a new screen keeps what is put in it off its edges, and apart: the room a frame starts with
		const screen = read(board).find((each) => each.id === frameNamed(board, "Frame 2"))?.styles
		assert.deepStrictEqual(
			["padding-top", "padding-right", "padding-bottom", "padding-left", "row-gap"].map(
				(prop) => screen?.[prop],
			),
			["16px", "16px", "16px", "16px", "8px"],
		)
	})

	it("moves and links every layer picked, and says Mixed while they differ", async () => {
		const { board, layer } = seeded()
		const inside = HtmlLocator.label("Inside")
		const link = HtmlLocator.label("Link to")
		const pressed = (id: string, shift: boolean) =>
			({ _tag: "PressedLayer", layer: id, shift }) as const
		const held = (field: "parent" | "link") => [
			...new Set(read(board).flatMap((each) => (moved.includes(each.id) ? [each[field]] : []))),
		]
		let moved: ReadonlyArray<string> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Frame 2" })).toExist()
			const second = frameNamed(board, "Frame 2")
			const first =
				read(board).find((each) => each.kind === "frame" && each.id !== second)?.id ?? ""
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.mounted(Track, { _tag: "PressedDuplicate" })
			moved = read(board).flatMap((each) => (each.content === "Hello there" ? [each.id] : []))
			const [one = "", other = ""] = moved
			assert.strictEqual(moved.length, 2)
			// one goes alone: the two stand in different frames, and only one links anywhere
			yield* page.mounted(Track, pressed(one, false))
			yield* page.change(inside, second)
			yield* page.change(link, second)
			yield* page.mounted(Track, pressed(other, true))
			yield* page.expect(Locator.inside(inside, Locator.text("Mixed"))).toExist()
			yield* page.expect(Locator.inside(link, Locator.text("Mixed"))).toExist()
			yield* page.change(inside, first)
			yield* page.change(link, first)
			yield* page.expect(Locator.inside(inside, Locator.text("Mixed"))).toBeAbsent()
			assert.deepStrictEqual([held("parent"), held("link")], [[first], [first]])
			yield* page.change(inside, second)
			assert.deepStrictEqual(held("parent"), [second])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("colors the page behind its layers from the Page section, and takes the color off again", async () => {
		const { board, layer } = seeded()
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		const background = () => board.designs.canvas("f").pages.get(FIRST_PAGE)?.background
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(canvas).toHaveAttribute("data-background", "")
			yield* page.change(HtmlLocator.label("Page background"), "#112233")
			// the stage is drawn with it, and the page keeps it
			yield* page.expect(canvas).toHaveAttribute("data-background", "#112233")
			assert.strictEqual(background(), "#112233")
			yield* page.change(HtmlLocator.label("Page background"), "")
			yield* page.expect(canvas).toHaveAttribute("data-background", "")
			assert.isUndefined(background())
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows who else has the design open", async () => {
		const { layer, here } = seeded()
		const also = HtmlLocator.role("group", { name: "Also here" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.expect(also).toBeAbsent()
			yield* here("f", ["ada@example.com", BEA])
			yield* TestHost.settle
			yield* page.expect(Locator.inside(also, HtmlLocator.role("img"))).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("holds the zoom's menu and who else is here at the top of the right panel", async () => {
		const { layer, here } = seeded()
		const top = HtmlLocator.role("group", { name: "View" })
		const level = (label: string) =>
			Locator.inside(top, HtmlLocator.role("button", { name: label }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.expect(Locator.inside(top, HtmlLocator.role("img"))).toBeAbsent()
			yield* here("f", ["ada@example.com", BEA])
			yield* TestHost.settle
			yield* page.expect(Locator.inside(top, HtmlLocator.role("img"))).toExist()
			// its menu zooms, as the one at the canvas's corner does
			yield* page.click(level("100%"))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Zoom in" }))
			yield* page.expect(level("150%")).toExist()
			// and holds the choices of how a press picks and snaps
			yield* page.click(level("150%"))
			yield* page
				.expect(HtmlLocator.role("menuitemcheckbox", { name: "Snap to whole pixels" }))
				.toExist()
			yield* page
				.expect(HtmlLocator.role("menuitemcheckbox", { name: "Click picks the deepest layer" }))
				.toExist()
			// and of what is drawn over the canvas: each is shown until it is picked away
			for (const name of ["Layout guides", "Other people's pointers", "Comments on the canvas"]) {
				const choice = HtmlLocator.role("menuitemcheckbox", { name })
				yield* page.expect(choice).toHaveAttribute("aria-checked", "true")
				yield* page.click(choice)
				yield* page.expect(choice).toHaveAttribute("aria-checked", "false")
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows a bot at work on its frame and beside the people, until it is done or quiet", async () => {
		const { layer, work } = seeded()
		const bot = { here: "f", bot: "agent_1", name: "Claude", mark: "blob-orange" }
		const onFrame = HtmlLocator.role("img", { name: "Claude is working here" })
		const beside = HtmlLocator.role("button", { name: "Follow Claude, working" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.expect(onFrame).toBeAbsent()
			// it changed a layer in the frame: the frame's label and the header say so
			yield* work({ ...bot, layers: ["title"], done: false })
			yield* TestHost.settle
			yield* page.expect(onFrame).toExist()
			yield* page.expect(beside).toExist()
			yield* work({ ...bot, layers: [], done: true })
			yield* TestHost.settle
			yield* page.expect(onFrame).toBeAbsent()
			yield* page.expect(beside).toBeAbsent()
			// one that never says it is done is gone once it has been quiet a while
			yield* work({ ...bot, layers: ["title"], done: false })
			yield* TestHost.settle
			yield* TestClock.adjust("20 seconds")
			yield* work({ ...bot, layers: ["card"], done: false })
			yield* TestHost.settle
			yield* TestClock.adjust("20 seconds")
			yield* TestHost.settle
			yield* page.expect(onFrame).toExist()
			yield* TestClock.adjust("10 seconds")
			yield* TestHost.settle
			yield* page.expect(onFrame).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("says how to connect an agent while nothing is picked", async () => {
		const { layer } = seeded()
		const connect = HtmlLocator.role("region", { name: "Connect your agent" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(connect).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.expect(connect).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("duplicates the selected layer beside it, with what is in it", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.mounted(Track, { _tag: "PressedDuplicate" })
			// what a copy or a cut puts on the clipboard: the selected layer as HTML
			yield* page
				.expect(HtmlLocator.role("application", { name: "Canvas" }))
				.toHaveAttribute("data-html", /^<div[^>]*>\n {2}<div[^>]*>Hello there<\/div>/u)
			yield* page.expect(HtmlLocator.role("button", { name: "Hello there" })).toHaveCount(2)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(topFrames(board), ["Card", "Card"])
		assert.strictEqual(read(board).filter((each) => each.content === "Hello there").length, 2)
	})

	// SEEN in a browser: a text cut and pasted straight back went nowhere. The cut left nothing
	// selected, so the paste aimed at the bare page, and the board said to "wrap it in a div".
	it("pastes a layer just cut back where it was cut from: its frame is what stays selected", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.mounted(Track, { _tag: "CutLayer" })
			yield* page.expect(HtmlLocator.role("button", { name: "Hello there" })).toBeAbsent()
			// the frame it was in is selected: its name is in the inspector
			yield* page.expect(HtmlLocator.label("Name")).toHaveValue("Card")
			yield* page.mounted(Track, { _tag: "Pasted", html: "<p>Hello there</p>", near: null })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const back = read(board).find((each) => each.content === "Hello there")
		assert.strictEqual(back?.parent, "card")
	})

	// SEEN in a browser: words pasted with nothing selected aimed at the bare page, which takes only
	// frames, and the page said to "wrap it in a div". They go into the frame in view instead.
	it("pastes into the frame in view when nothing is selected", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.mounted(Track, { _tag: "Pasted", html: "<p>Pasted words</p>", near: "card" })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(read(board).find((each) => each.content === "Pasted words")?.parent, "card")
	})

	// SEEN: each line's place was longer than the last, too long for any past the 385th, and none of
	// it was kept. A few hundred go in one call, more in parts (InParts.ts)
	for (const lines of [450, 1200]) {
		it(`pastes ${lines} lines into one frame, in their order`, async () => {
			const { board, layer } = seeded()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.expect(Locator.text("Hello there")).toExist()
				yield* page.mounted(Track, {
					_tag: "Pasted",
					html: Array.from({ length: lines }, (_, at) => `<p>Line ${at}</p>`).join(""),
					near: "card",
				})
				yield* TestHost.settle
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			assert.deepStrictEqual(
				layersIn(board.designs.canvas("f"), { parent: "card" })
					.map((each) => each.content)
					.filter((words) => words.startsWith("Line ")),
				Array.from({ length: lines }, (_, at) => `Line ${at}`),
			)
		})
	}

	// The board's own refusal there is written for a bot ("wrap it in a div"). A person is told what
	// to do, and nothing is sent to be refused.
	it("says to add a frame first when words are pasted with no frame to take them", async () => {
		const { board, layer } = seeded()
		const before = read(board).length
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.mounted(Track, { _tag: "Pasted", html: "<p>Loose words</p>", near: null })
			yield* page.expect(Locator.text("Add a frame first, then paste into it.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(read(board).length, before)
	})

	// SEEN in a browser: a frame's side dragged in, then ⌘Z. The page said "Undone" and went on
	// drawing the dragged size: the drag's size is drawn while the layer holds what it held
	// before, and an undo is exactly what makes it hold that again.
	it("draws a resize undone as the board has it, not as it was dragged", async () => {
		const { board, layer } = seeded()
		const width = Locator.inside(
			HtmlLocator.role("region", { name: "Layout" }),
			HtmlLocator.label("Width"),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 10, y: 10, width: 200, height: 100 },
				lie: { width: 200, height: 100, turn: 0 },
			})
			for (const phase of ["start", "move", "end"] as const) {
				yield* page.mounted(Track, { _tag: "DraggedHandle", edge: "right", phase, dx: 60, dy: 0 })
			}
			yield* TestHost.settle
			yield* page.expect(width).toHaveValue("260")
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* page.expect(width).toHaveValue("")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.isUndefined(read(board).find((each) => each.id === "card")?.styles["width"])
	})

	it("fits a layer by its handle pressed twice, fills with alt, and sizes it by the keys", async () => {
		const { board, layer } = seeded()
		const held = (prop: string) => read(board).find((each) => each.id === "card")?.styles[prop]
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 10, y: 10, width: 200, height: 100 },
				lie: { width: 200, height: 100, turn: 0 },
			})
			yield* page.expect(Locator.text("200 × 100")).toExist()
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			yield* page.keydown(canvas, "ArrowRight", { code: "ArrowRight", meta: true, shift: true })
			assert.strictEqual(held("width"), "208px")
			yield* page.mounted(Track, { _tag: "FittedHandle", edge: "bottom-right", fill: false })
			assert.deepStrictEqual([held("width"), held("height")], ["fit-content", "fit-content"])
			yield* page.mounted(Track, { _tag: "FittedHandle", edge: "left", fill: true })
			assert.deepStrictEqual([held("width"), held("height")], ["100%", "fit-content"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// The same by the field: a Height typed under the layer's least height changed nothing drawn.
	it("types a size past the layer's own least size: the least size goes with it", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Min and max sizes" }))
			yield* page.change(HtmlLocator.label("Min height"), "300")
			yield* page.change(
				Locator.inside(HtmlLocator.role("region", { name: "Layout" }), HtmlLocator.label("Height")),
				"200",
			)
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const card = read(board).find((each) => each.id === "card")?.styles
		assert.strictEqual(card?.["height"], "200px")
		assert.strictEqual(card?.["min-height"], "200px")
	})

	it("drags a side past the layer's own least size: the least size goes with it", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Min and max sizes" }))
			yield* page.change(HtmlLocator.label("Min height"), "300")
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 10, y: 10, width: 200, height: 300 },
				lie: { width: 200, height: 300, turn: 0 },
			})
			for (const phase of ["start", "move", "end"] as const) {
				yield* page.mounted(Track, {
					_tag: "DraggedHandle",
					edge: "bottom",
					phase,
					dx: 0,
					dy: -100,
				})
			}
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const card = read(board).find((each) => each.id === "card")?.styles
		assert.strictEqual(card?.["height"], "200px")
		assert.strictEqual(card?.["min-height"], "200px")
	})

	it("shows where someone else points on the canvas, until they leave", async () => {
		const { layer, here, points } = seeded()
		const pointer = HtmlLocator.role("img", { name: "ada@example.com's pointer" })
		const at = (place: unknown) => points("f", { from: "ada@example.com", tab: 1, at: place })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* here("f", ["ada@example.com", BEA])
			yield* at({ page: FIRST_PAGE, x: 40, y: 30, layer: "card" })
			yield* TestHost.settle
			yield* page.expect(pointer).toExist()
			// a value that is not a canvas's point is no pointer
			yield* at({ anchor: 3 })
			yield* TestHost.settle
			yield* page.expect(pointer).toBeAbsent()
			yield* at({ page: FIRST_PAGE, x: 40, y: 30, layer: null })
			yield* TestHost.settle
			yield* page.expect(pointer).toExist()
			yield* here("f", [BEA])
			yield* TestHost.settle
			yield* page.expect(pointer).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("draws a layer as someone else drags it, and as it is once they let go", async () => {
		const { board, layer, here, points } = seeded()
		const width = Locator.inside(
			HtmlLocator.role("region", { name: "Layout" }),
			HtmlLocator.label("Width"),
		)
		const at = (gesture: unknown) =>
			points("f", {
				from: "ada@example.com",
				tab: 1,
				at: { page: FIRST_PAGE, x: null, y: null, layer: "card", gesture },
			})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* here("f", ["ada@example.com", BEA])
			yield* at({ layer: "card", styles: { width: "321px" } })
			yield* TestHost.settle
			yield* page.expect(width).toHaveValue("321")
			// let go without keeping it: the card is as it was
			yield* at(null)
			yield* TestHost.settle
			yield* page.expect(width).toHaveValue("")
			// a page that leaves mid-drag leaves nothing drawn behind
			yield* at({ layer: "card", styles: { width: "400px" } })
			yield* TestHost.settle
			yield* page.expect(width).toHaveValue("400")
			yield* here("f", [BEA])
			yield* TestHost.settle
			yield* page.expect(width).toHaveValue("")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		// nothing of it is kept
		assert.strictEqual(read(board).find((each) => each.id === "card")?.styles["width"], undefined)
	})

	it("names a font from its file, keeping only what a family may hold", () => {
		assert.strictEqual(familyOf("Brand_Display-Bold.woff2"), "Brand Display Bold")
		assert.strictEqual(familyOf("  Inter (v4).ttf"), "Inter v4")
		assert.strictEqual(familyOf("___.otf"), "Font")
		assert.strictEqual(familyOf(`${"a".repeat(60)}.woff`).length, 40)
	})

	it("carries a font: listed, offered for a text, loaded, and let go", async () => {
		const { board, layer } = seeded()
		board.files.begin(
			{ id: "fnt", name: "Brand.woff2", kind: "font/woff2", size: 100, digest: "b".repeat(64) },
			"blob-fnt",
			person(BEA, 30),
		)
		board.files.attach("fnt", "doc", "f", person(BEA, 31), "a-fnt")
		board.designs.edit(
			"f",
			0,
			[{ id: "sf", _tag: "SetFont", family: "Brand", file: "/api/files/fnt" }],
			person(BEA, 32),
		)
		const fonts = HtmlLocator.role("region", { name: "Fonts" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			yield* page.expect(Locator.inside(fonts, Locator.text("Brand"))).toExist()
			yield* page.click(HtmlLocator.role("radio", { name: "Design" }))
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.click(HtmlLocator.role("button", { name: /^Font: / }))
			yield* page.click(HtmlLocator.role("menuitem", { name: /^Brand/ }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(
			read(board).find((each) => each.content === "Hello there")?.styles["font-family"],
			'"Brand", system-ui, sans-serif',
		)
		assert.include(
			board.designs.html("f")[0]?.html ?? "",
			'@font-face { font-family: "Brand"; src: url("/api/files/fnt"); }',
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			const stop = HtmlLocator.role("button", { name: "Stop carrying Brand" })
			yield* page.click(stop)
			yield* page.expect(stop).toBeAbsent()
			// the text still asks for it, so it is one the design is missing now
			const missing = HtmlLocator.role("group", { name: "Missing fonts" })
			yield* page.expect(Locator.inside(missing, Locator.text("Brand"))).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.notInclude(board.designs.html("f")[0]?.html ?? "", "@font-face")
	})

	it("shows a frame's picture fill, changes how it fits, and takes it off", async () => {
		const { board, layer } = seeded()
		board.files.begin(
			{ id: "pic", name: "sky.png", kind: "image/png", size: 100, digest: "c".repeat(64) },
			"blob-pic",
			person(BEA, 30),
		)
		board.files.attach("pic", "doc", "f", person(BEA, 31), "a-pic")
		const card = () => read(board).find((each) => each.id === "card")?.styles ?? {}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.expect(HtmlLocator.label("Add image fill")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "bg",
					_tag: "SetStyle",
					layer: "card",
					prop: "background-image",
					value: 'url("/api/files/pic")',
				},
				{ id: "bs", _tag: "SetStyle", layer: "card", prop: "background-size", value: "cover" },
			],
			person(BEA, 32),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			// over the color the card has
			yield* page.expect(Locator.text("Image", { exact: true })).toExist()
			yield* page.expect(HtmlLocator.label("Background")).toHaveValue("#ffffff")
			yield* page.click(HtmlLocator.role("button", { name: "Edit fill 1" }))
			yield* page.change(HtmlLocator.label("Image fit"), "contain")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(card()["background-size"], "contain")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Remove fill 1" }))
			yield* page.expect(HtmlLocator.label("Add image fill")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.isUndefined(card()["background-image"])
		// one neither reads, such as one that repeats, is written as CSS
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "rg",
					_tag: "SetStyle",
					layer: "card",
					prop: "background-image",
					value: "repeating-linear-gradient(red, blue 10%)",
				},
			],
			person(BEA, 40),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page
				.expect(HtmlLocator.label("Fill 1"))
				.toHaveValue("repeating-linear-gradient(red, blue 10%)")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("deletes the page shown when it is not the only one, and shows the one before it", async () => {
		const { board, layer } = seeded()
		const remove = HtmlLocator.role("button", { name: "Delete page" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.expect(remove).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Add a page" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Page 2" })).toExist()
			yield* page.click(remove)
			yield* page.expect(HtmlLocator.role("button", { name: "Page 2" })).toBeAbsent()
			yield* page.expect(Locator.text("Hello there")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.designs.html("f").length, 1)
	})

	it("says where a layer let go over another goes", () => {
		const layers = [
			plain("a", "frame", null, "b"),
			plain("b", "frame", null, "d"),
			plain("one", "text", "a", "b"),
			plain("two", "text", "a", "d"),
			plain("deep", "frame", "a", "f"),
		]
		// before a layer beside it: between the one before and it
		const first = dropped(layers, "two", "one", "before")
		assert.deepStrictEqual(first?.home, { parent: "a" })
		assert.isTrue((first?.place ?? "") < "b")
		// into another frame: at its end
		assert.deepStrictEqual(dropped(layers, "one", "b", "inside")?.home, { parent: "b" })
		// a text let go beside a top frame goes inside it: only a frame stands on a page
		assert.deepStrictEqual(dropped(layers, "one", "b", "after")?.home, { parent: "b" })
		// a frame let go beside a top frame stands on the page after it
		const stood = dropped(layers, "deep", "b", "after")
		assert.deepStrictEqual(stood?.home, { page: "p" })
		assert.isTrue((stood?.place ?? "") > "d")
		// never onto itself, into what is in it, or into what is not a frame
		assert.isUndefined(dropped(layers, "a", "deep", "inside"))
		assert.isUndefined(dropped(layers, "a", "a", "before"))
		assert.isUndefined(dropped(layers, "two", "one", "inside"))
	})

	// SEEN: two rows picked and dragged into a frame: only the one under the pointer went
	it("takes every layer picked where one of them is let go, in the order they stand", () => {
		const layers = [
			plain("a", "frame", null, "b"),
			plain("b", "frame", null, "d"),
			plain("one", "text", "a", "b"),
			plain("two", "text", "a", "d"),
			plain("three", "text", "a", "f"),
			plain("box", "frame", "a", "h"),
			plain("in", "text", "box", "b"),
		]
		// where each stands after the moves, as the list of what its frame holds
		const held = (
			ids: ReadonlyArray<string>,
			over: string,
			where: "before" | "after" | "inside",
		) => {
			const moves = droppedTogether(layers, new Set(ids), over, where)
			const homes = new Map(moves.map((move) => [move.layer, move]))
			const at = layers.map((each) => {
				const move = homes.get(each.id)
				return move === undefined
					? { id: each.id, parent: each.parent, place: each.place }
					: {
							id: each.id,
							parent: "parent" in move.home ? move.home.parent : null,
							place: move.place,
						}
			})
			return (parent: string | null) =>
				at
					.filter((each) => each.parent === parent)
					.toSorted((x, y) => (x.place < y.place ? -1 : 1))
					.map((each) => each.id)
		}
		const picked = ["three", "one"]
		assert.deepStrictEqual(held(picked, "box", "inside")("box"), ["in", "one", "three"])
		assert.deepStrictEqual(held(picked, "in", "after")("box"), ["in", "one", "three"])
		assert.deepStrictEqual(held(picked, "in", "before")("box"), ["one", "three", "in"])
		// beside a top frame a text goes inside it, in the same order
		assert.deepStrictEqual(held(picked, "b", "after")("b"), ["one", "three"])
		// one held in another picked goes with it, and the one they are let go over stays
		assert.deepStrictEqual(held(["box", "in"], "b", "after")(null), ["a", "b", "box"])
		assert.deepStrictEqual(held(["one", "two"], "two", "after")("a"), [
			"two",
			"one",
			"three",
			"box",
		])
		// one that cannot go there keeps them all
		assert.lengthOf(droppedTogether(layers, new Set(["one", "box"]), "in", "after"), 0)
	})

	it("sizes a frame on the page as a named screen", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.change(HtmlLocator.label("Screen"), "Desktop")
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("region", { name: "Layout" }),
						HtmlLocator.label("Width"),
					),
				)
				.toHaveValue("1440")
			yield* page.expect(HtmlLocator.label("Min height")).toHaveValue("1024")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const card = read(board).find((each) => each.id === "card")
		assert.strictEqual(card?.styles["width"], "1440px")
		assert.strictEqual(card?.styles["min-height"], "1024px")
	})

	it("zooms by the shortcuts, and back to 100%", async () => {
		const { layer } = seeded()
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.keydown(canvas, "=", { meta: true })
			yield* page.expect(Locator.text("150%")).toExist()
			yield* page.keydown(canvas, "-", { meta: true })
			yield* page.keydown(canvas, "-", { meta: true })
			yield* page.expect(Locator.text("75%")).toExist()
			yield* page.keydown(canvas, "0", { meta: true })
			yield* page.expect(Locator.text("100%")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: the zoom's keys and buttons zoomed about the stage's corner, and Mod+0 went back to the
	// page's start, so what you were looking at went off the screen
	it("zooms about the middle of the stage, or of what is picked, and keeps your place", async () => {
		const { layer } = seeded()
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 800, all: null })
			const camera = () =>
				cameraOf(String(page.root.get(Locator.attr("data-plane", "")).attrs?.["style"]))
			/** The point of the page under a point of the stage. */
			const under = (at: { x: number; y: number }) => {
				const { x, y, zoom } = camera()
				return { x: x + at.x / zoom, y: y + at.y / zoom }
			}
			const stays = (was: { x: number; y: number }, at: { x: number; y: number }, said: string) => {
				const now = under(at)
				assert.closeTo(now.x, was.x, 0.01, said)
				assert.closeTo(now.y, was.y, 0.01, said)
			}
			const key = (pressed: string) => page.keydown(canvas, pressed, { meta: true })
			// moved away from the start, so going back there would show
			yield* page.mounted(Track, {
				_tag: "ScrolledWheel",
				x: 0,
				y: 0,
				dx: 300,
				dy: 200,
				zoom: false,
			})
			const middle = { x: 500, y: 400 }
			const was = under(middle)
			const start = camera()
			for (const pressed of ["=", "=", "=", "=", "=", "-", "-", "-", "-", "-"]) {
				yield* key(pressed)
				stays(was, middle, pressed)
			}
			assert.closeTo(camera().x, start.x, 0.01)
			assert.closeTo(camera().y, start.y, 0.01)
			assert.strictEqual(camera().zoom, start.zoom)
			yield* key("=")
			yield* key("0")
			assert.strictEqual(camera().zoom, 1)
			stays(was, middle, "100%")
			yield* page.click(zoomLevel("100%"))
			yield* page.click(HtmlLocator.role("menuitem", { name: "200%" }))
			yield* page.expect(zoomLevel("200%")).toExist()
			assert.strictEqual(camera().zoom, 2)
			stays(was, middle, "200%")
			// a layer picked: its own middle stays
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 100, y: 60, width: 200, height: 40 },
				lie: { width: 200, height: 40, turn: 0 },
			})
			const picked = under({ x: 200, y: 80 })
			yield* key("-")
			stays(picked, { x: 200, y: 80 }, "picked")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("zooms about the picked layers' shared middle, and not one that is out of sight", () => {
		const view = { width: 1000, height: 800 }
		assert.deepStrictEqual(zoomPivot(view, []), { x: 500, y: 400 })
		assert.deepStrictEqual(zoomPivot(view, [boxAt(100, 60)]), { x: 150, y: 80 })
		assert.deepStrictEqual(zoomPivot(view, [boxAt(100, 60), boxAt(300, 260)]), { x: 250, y: 180 })
		assert.deepStrictEqual(zoomPivot(view, [boxAt(-900, 60)]), { x: 500, y: 400 })
		assert.deepStrictEqual(zoomPivot(null, [boxAt(100, 60)]), { x: 0, y: 0 })
	})

	it("outlines the layer pointed at on the canvas and its row, and a picked frame's texts", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			const line = () => String(page.root.get(drawnAs("title")).attrs?.["style"])
			assert.notInclude(line(), "outline")
			yield* page.mounted(Track, { _tag: "Hovered", layer: "title" })
			assert.match(line(), /outline:calc\(1px .*solid/u)
			yield* page.mounted(Track, { _tag: "Hovered", layer: null })
			assert.notInclude(line(), "outline")
			yield* page.click(layerRow("Card"))
			assert.match(line(), /outline:calc\(1px .*dotted/u)
			// the layer picked has its own outline, and no second one for being pointed at
			yield* page.click(layerRow("Hello there"))
			yield* page.mounted(Track, { _tag: "Hovered", layer: "title" })
			assert.notInclude(line(), "outline")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("plays the picked layer's frame in place, edits nothing by key meanwhile, and Escape goes back", async () => {
		const { board, layer } = seeded()
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		const playing = Locator.attr("title", "Playing Card")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.mounted(Track, { _tag: "PressedLayer", layer: "title", shift: false })
			yield* page.mounted(Track, { _tag: "PressedStageKey", ...ENTER, mod: true })
			yield* page.expect(playing).toHaveAttribute("sandbox", "allow-same-origin")
			yield* page.mounted(Track, {
				_tag: "PressedStageKey",
				...ENTER,
				key: "Backspace",
				code: "Backspace",
			})
			assert.isFalse(read(board).find((each) => each.id === "title")?.deleted ?? true)
			yield* page.mounted(Track, {
				_tag: "PressedStageKey",
				...ENTER,
				key: "Escape",
				code: "Escape",
			})
			yield* page.expect(playing).toBeAbsent()
			yield* page.expect(canvas).toHaveAttribute("data-selected", "title")
			// from its name tag, and ended by a press beside it
			yield* page.click(HtmlLocator.role("button", { name: "Play Card" }))
			yield* page.expect(playing).toExist()
			yield* page.mounted(Track, { _tag: "PressedOffPlay" })
			yield* page.expect(playing).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("goes back past a frame that was deleted, to the last one still there", () => {
		const layers = [
			plain("home", "frame", null, "i"),
			{ ...plain("gone", "frame", null, "j"), deleted: true },
			plain("text", "text", "home", "i"),
		]
		assert.deepStrictEqual(stillThere(layers, ["home", "gone"]), ["home"])
		assert.deepStrictEqual(stillThere(layers, ["gone", "home"]), ["gone", "home"])
		assert.deepStrictEqual(stillThere(layers, ["gone"]), [])
	})

	it("plays a frame in a tab of its own, and says so when the design has no such frame", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "PressedLayer", layer: "title", shift: false })
			yield* page.click(HtmlLocator.role("button", { name: "Play Card" }))
			yield* page
				.expect(HtmlLocator.role("link", { name: "Open in a new tab" }))
				.toHaveAttribute("href", /\/design\/[^/]+\/play\/card$/u)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const alone = (frame: string) => HtmlPlay.make(DesignPlayPage, { id: "f", frame })
		await Effect.gen(function* () {
			const there = yield* alone("card")
			yield* there
				.expect(Locator.attr("title", "Card"))
				.toHaveAttribute("sandbox", "allow-same-origin")
			const gone = yield* alone("nope")
			yield* gone.expect(Locator.text("There's no such design")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("lists every layer under the pointer, and picks the one chosen", async () => {
		const { layer } = seeded()
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.mounted(Track, { _tag: "Listed", layers: ["title", "card"] })
			yield* page.fire(canvas, "contextmenu", { clientX: 40, clientY: 40, button: 2 })
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Hello there" })).toExist()
			yield* page.click(HtmlLocator.role("menuitem", { name: "Card" }))
			yield* page.expect(canvas).toHaveAttribute("data-selected", "card")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("opens a menu on a right click: for the layer there, for a row's, and for the empty canvas", async () => {
		const { board, layer } = seeded()
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		const at = { clientX: 40, clientY: 40, button: 2 }
		const title = () => read(board).find((each) => each.id === "title")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.mounted(Track, { _tag: "AskedMenu", layer: "title" })
			yield* page.fire(canvas, "contextmenu", at)
			yield* page.expect(canvas).toHaveAttribute("data-selected", "title")
			// a text cannot be ungrouped, and nothing was copied to paste a look from
			yield* page.expect(item(/^Ungroup/u)).toHaveAttribute("aria-disabled", "true")
			yield* page.expect(item(/^Paste styles/u)).toHaveAttribute("aria-disabled", "true")
			yield* page.click(item(/^Hide/u))
			assert.isTrue(title()?.hidden)
			// its row in the list has the same menu, of that layer
			yield* page.click(layerRow("Card"))
			yield* page.fire(layerRow("Hello there"), "contextmenu", at)
			yield* page.expect(canvas).toHaveAttribute("data-selected", "title")
			yield* page.click(item(/^Delete/u))
			assert.isTrue(title() === undefined || title()?.deleted === true)
			// nothing there: what is done to the canvas
			yield* page.mounted(Track, { _tag: "AskedMenu", layer: null })
			yield* page.fire(canvas, "contextmenu", at)
			yield* page.expect(item(/^Delete/u)).toBeAbsent()
			yield* page.click(item(/^Select all/u))
			yield* page.expect(canvas).toHaveAttribute("data-selected", "card")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("unlocks every layer of the page by one key, and shows a hidden layer by the hide key", async () => {
		const { board, layer } = seeded()
		const key = { mod: true, shift: true, alt: false }
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Lock Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Lock Hello there" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Unlock Card" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Unlock Hello there" })).toExist()
			yield* page.mounted(Track, {
				_tag: "PressedStageKey",
				...key,
				key: "Ò",
				code: "KeyL",
				alt: true,
			})
			yield* page.expect(HtmlLocator.role("button", { name: "Lock Card" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Lock Hello there" })).toExist()
			// hidden, picked in the list, it is shown again by the same key that hid it
			yield* page.click(HtmlLocator.role("button", { name: "Hide Hello there" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Show Hello there" })).toExist()
			yield* page.mounted(Track, { _tag: "PressedLayer", layer: "title", shift: false })
			yield* page.mounted(Track, {
				_tag: "PressedStageKey",
				...key,
				key: "H",
				code: "KeyH",
			})
			yield* page.expect(HtmlLocator.role("button", { name: "Hide Hello there" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.isFalse(read(board).some((each) => each.locked))
	})

	it("folds a frame's layers away in the list, and opens it for a layer picked or named", async () => {
		const { layer } = seeded()
		const collapse = HtmlLocator.role("button", { name: "Collapse Card" })
		const expand = HtmlLocator.role("button", { name: "Expand Card" })
		const key = { mod: false, shift: false, alt: false }
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(layerRow("Hello there")).toExist()
			yield* page.click(collapse)
			yield* page.expect(layerRow("Hello there")).toBeAbsent()
			yield* page.expect(expand).toHaveAttribute("aria-expanded", "false")
			// picked on the canvas, its row is there to be seen
			yield* page.mounted(ShowPicked, "title")
			yield* page.expect(layerRow("Hello there")).toExist()
			yield* page.mounted(Track, {
				_tag: "PressedStageKey",
				...key,
				key: "¬",
				code: "KeyL",
				alt: true,
			})
			yield* page.expect(layerRow("Hello there")).toBeAbsent()
			yield* page.mounted(Track, { _tag: "PressedLayer", layer: "title", shift: false })
			yield* page.mounted(Track, {
				_tag: "PressedStageKey",
				...key,
				key: "r",
				code: "KeyR",
				mod: true,
			})
			yield* page.expect(HtmlLocator.label("Layer name")).toExist()
			yield* page.expect(collapse).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("copies, names, moves and deletes a page from its row in the list", async () => {
		const { board, layer } = seeded()
		const at = { clientX: 40, clientY: 40, button: 2 }
		const names = () =>
			board.designs
				.edit("f", 0, [], person(BEA, 9))
				.pages.toSorted((a, b) => (a.place < b.place ? -1 : 1))
				.map((each) => each.name)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(row("Page 1")).toHaveAttribute("aria-current", "page")
			yield* page.fire(row("Page 1"), "contextmenu", at)
			// the only page stays
			yield* page.expect(pageItem("Delete")).toHaveAttribute("aria-disabled", "true")
			yield* page.click(pageItem("Duplicate"))
			yield* page.expect(row("Page 1 copy")).toHaveAttribute("aria-current", "page")
			yield* page.expect(canvasText("Hello there")).toExist()
			yield* page.fire(row("Page 1 copy"), "dblclick")
			yield* page.change(HtmlLocator.label("Rename page"), "Drafts")
			yield* page.expect(row("Drafts")).toExist()
			const [first, second] = board.designs.edit("f", 0, [], person(BEA, 9)).pages
			const list = Locator.inside(
				HtmlLocator.role("region", { name: "Pages" }),
				HtmlLocator.role("list"),
			)
			yield* page.mounted(list, TreeDrag, {
				layer: second?.id ?? "",
				over: first?.id ?? "",
				where: "after",
			})
			yield* TestHost.settle
			assert.deepStrictEqual(names(), ["Drafts", "Page 1"])
			yield* page.fire(row("Drafts"), "contextmenu", at)
			yield* page.click(pageItem("Delete"))
			yield* page.expect(row("Page 1")).toHaveAttribute("aria-current", "page")
			yield* page.expect(row("Drafts")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("picks what a box was drawn around, adds to it with shift, and lets go for an empty one", async () => {
		const { layer } = seeded()
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.mounted(Track, { _tag: "Marqueed", layers: ["title"], adds: false })
			yield* page.expect(canvas).toHaveAttribute("data-selected", "title")
			yield* page.mounted(Track, { _tag: "Marqueed", layers: [], adds: true })
			yield* page.expect(canvas).toHaveAttribute("data-selected", "title")
			yield* page.mounted(Track, { _tag: "Marqueed", layers: [], adds: false })
			assert.isUndefined(page.root.get(canvas).attrs?.["data-selected"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("picks the deepest layer always, once the File menu's choice says so", async () => {
		const { layer } = seeded()
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(canvas).toHaveAttribute("data-deep", false)
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			yield* page.click(
				HtmlLocator.role("menuitemcheckbox", { name: "Click picks the deepest layer" }),
			)
			yield* page.expect(canvas).toHaveAttribute("data-deep", "")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it.each(["menu", "shortcut"])("fits every selected layer from the %s", async (how) => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "second",
					_tag: "AddLayer",
					layer: "far",
					kind: "frame",
					home: { page: FIRST_PAGE },
					place: "z",
					name: "Far",
					styles: {},
				},
			],
			person(BEA, 12),
		)
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		const box = { x: 50, y: 100, width: 100, height: 100 }
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.mounted(Track, {
				_tag: "Viewed",
				width: 1096,
				height: 896,
				all: { ...box, width: 980 },
			})
			yield* page.mounted(Track, { _tag: "Marqueed", layers: ["card", "far"], adds: false })
			yield* page.mounted(Track, { _tag: "Measured", box, lie: null })
			yield* page.mounted(Track, {
				_tag: "MeasuredAlso",
				boxes: [
					{ layer: "far", box: { ...box, x: 750 } },
					{ layer: "title", box: { ...box, x: 3000 } },
				],
			})
			if (how === "menu") {
				yield* page.click(zoomLevel("100%"))
				yield* page.click(HtmlLocator.role("menuitem", { name: "Zoom to selection" }))
			} else {
				yield* page.mounted(Track, {
					_tag: "PressedStageKey",
					key: "@",
					code: "Digit2",
					shift: true,
					mod: false,
					alt: false,
				})
			}
			// The selection spans 800px and 1000px fit between the margins.
			yield* page.expect(canvas).toHaveAttribute("data-zoom", "1.25")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// one zoom on every canvas: the kit's, whose level opens a menu; fitting is in it, not a button of its own
	it("fits from the zoom level's menu, with no Fit button beside it", async () => {
		const { layer } = seeded()
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		const zoom = HtmlLocator.role("group", { name: "Zoom" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page
				.expect(Locator.inside(zoom, HtmlLocator.role("button", { name: "Fit" })))
				.toBeAbsent()
			// the stage measured: everything on it fits at 100%
			yield* page.mounted(Track, {
				_tag: "Viewed",
				width: 1000,
				height: 800,
				all: { x: 100, y: 100, width: 400, height: 300 },
			})
			yield* page.keydown(canvas, "=", { meta: true })
			yield* page.click(zoomLevel("150%"))
			// the menu says the keys this canvas answers, as its keys sheet does: 100% is Mod+0 here
			yield* page
				.expect(HtmlLocator.role("menuitem", { name: "100%" }))
				.toHaveAttribute("aria-keyshortcuts", ariaShortcut("mod+0"))
			yield* page.click(HtmlLocator.role("menuitem", { name: "200%" }))
			yield* page.expect(zoomLevel("200%")).toExist()
			yield* page.click(zoomLevel("200%"))
			yield* page.click(HtmlLocator.role("menuitem", { name: "100%" }))
			yield* page.expect(zoomLevel("100%")).toExist()
			yield* page.keydown(canvas, "=", { meta: true })
			yield* page.click(zoomLevel("150%"))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Zoom to fit" }))
			yield* page.expect(zoomLevel("100%")).toExist()
			yield* page.expect(zoomLevel("150%")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("puts a page back where its person left it, in this browser, unless nothing of it is there", async () => {
		const place = { x: 40, y: 60, zoom: 2 }
		const camera = async (kept: Places, all: StageBox, level: string) => {
			const { layer } = seeded()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.expect(Locator.text("Hello there")).toExist()
				yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 800, all })
				// what this browser kept, as the page's reading of it answers
				yield* page.mounted(ReadPlaces, kept)
				yield* TestHost.settle
				yield* page.expect(zoomLevel(level)).toExist()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		}
		const frames = { x: 100, y: 100, width: 400, height: 300 }
		// SEEN by a newcomer: a reload went back to the start, whatever zoom and pan had been left
		await camera({ [FIRST_PAGE]: place }, frames, "200%")
		// nothing kept, or kept for another page: brought in as before
		await camera({}, frames, "100%")
		await camera({ elsewhere: place }, frames, "100%")
		// what was in view is gone from the page: the page is fitted, not opened on nothing
		await camera({ [FIRST_PAGE]: { x: 9000, y: 9000, zoom: 2 } }, frames, "100%")
	})

	it("keeps a page's place by itself, and takes it away where it is only where the page was put", () => {
		const fitted = { x: 0, y: 0, zoom: 1 }
		const moved = { x: 40, y: 60, zoom: 2 }
		assert.deepStrictEqual(withPlace({ other: fitted }, "p", moved, fitted), {
			other: fitted,
			p: moved,
		})
		// back where the page was brought in to: no place of its person's any more
		assert.deepStrictEqual(withPlace({ other: moved, p: moved }, "p", fitted, fitted), {
			other: moved,
		})
	})

	it("keeps where a person looked, and nothing else, as the view rests", () => {
		const first = { x: 0, y: 0, zoom: 1 }
		const moved = { x: 40, y: 60, zoom: 2 }
		assert.isTrue(
			stillOnPage(moved, { x: 50, y: 70, width: 100, height: 100 }, { width: 1000, height: 800 }),
		)
		assert.isFalse(
			stillOnPage(
				moved,
				{ x: 9000, y: 9000, width: 100, height: 100 },
				{ width: 1000, height: 800 },
			),
		)
		assert.isFalse(
			stillOnPage(
				{ ...moved, zoom: 0 },
				{ x: 0, y: 0, width: 10, height: 10 },
				{ width: 1000, height: 800 },
			),
		)
		// the stage's own pixels, as the page lies under the camera it was measured with
		assert.deepStrictEqual(
			boardBox({ x: 10, y: 20, zoom: 2 }, { x: 100, y: 100, width: 400, height: 300 }),
			{
				x: 60,
				y: 70,
				width: 200,
				height: 150,
			},
		)
		assert.deepStrictEqual(boardBox(first, { x: 5, y: 5, width: 5 }), {
			x: 5,
			y: 5,
			width: 5,
			height: 0,
		})
	})

	it("hides a layer from the canvas and locks it, from its row in the list", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Hide Card" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Show Card" })).toExist()
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("application", { name: "Canvas" }),
						Locator.text("Hello there"),
					),
				)
				.toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Show Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Lock Card" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Unlock Card" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const card = read(board).find((each) => each.id === "card")
		assert.deepStrictEqual([card?.hidden, card?.locked], [false, true])
	})

	it("renames a layer in its row", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.keydown(HtmlLocator.role("button", { name: "Card" }), "F2")
			yield* page.change(HtmlLocator.label("Layer name"), "Sign in card")
			yield* page.expect(HtmlLocator.role("button", { name: "Sign in card" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(read(board).find((each) => each.id === "card")?.name, "Sign in card")
	})

	// a browser says a field's change as the field leaves the page, so after Escape closed it
	it("keeps a layer's name when Escape gives up what was typed in its row", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.keydown(HtmlLocator.role("button", { name: "Card" }), "F2")
			// the field as it was, before Escape takes it off the page
			const field = page.root.get(HtmlLocator.label("Layer name"))
			assert(field._tag === "Element")
			const { handlers, dispatch } = field
			yield* page.keydown(HtmlLocator.label("Layer name"), "Escape")
			yield* page.expect(HtmlLocator.label("Layer name")).toBeAbsent()
			dispatch?.("change", handlers["change"], { value: "abc" })
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("button", { name: "Card" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(read(board).find((each) => each.id === "card")?.name, "Card")
	})

	it("shows the comments on its layers, and opens a comment's layer", async () => {
		const { board, layer } = seeded()
		board.messages.post(
			{
				id: "c1",
				homeType: "doc",
				home: "f",
				body: "Make the title bigger",
				spot: { quote: "Hello there", at: 1, item: "title" },
			},
			person(BEA, 9),
			"k9",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			// the layer's row counts its open comment
			yield* page.expect(HtmlLocator.label("1 open comment")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Comments 1" }))
			yield* page.expect(HtmlLocator.role("complementary", { name: "Comments" })).toExist()
			yield* page.expect(HtmlLocator.role("complementary", { name: "Inspector" })).toBeAbsent()
			yield* page.expect(Locator.text("Make the title bigger")).toExist()
			// its quoted layer, pressed, selects the layer
			yield* page.click(
				HtmlLocator.role("button", { name: "Hello there" }).pipe(
					Locator.inside(HtmlLocator.role("complementary", { name: "Comments" })),
				),
			)
			yield* page
				.expect(
					HtmlLocator.role("button", { name: /^Hello there/ }).pipe(
						Locator.inside(HtmlLocator.role("region", { name: "Layers" })),
					),
				)
				.toHaveAttribute("aria-pressed", "true")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps a comment's pin where it was put once its layer is deleted, and opens it from there", async () => {
		const { board, layer } = seeded()
		board.messages.post(
			{
				id: "c1",
				homeType: "doc",
				home: "f",
				body: "Make the title bigger",
				spot: {
					quote: "Hello there",
					at: 1,
					item: "title",
					place: { page: FIRST_PAGE, x: 40, y: 24 },
				},
			},
			person(BEA, 9),
			"k9",
		)
		board.designs.change(
			"f",
			[{ id: "o9", _tag: "SetLayer", layer: "title", slot: "deleted", value: "1" }],
			person(BEA, 10),
			"k10",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			// the layer is gone from the canvas, and its comment's pin is still on the page
			yield* page.expect(canvasText("Hello there")).toBeAbsent()
			const pin = HtmlLocator.role("button", {
				name: "Open comment on Hello there, a layer since deleted",
			})
			yield* page.expect(pin).toExist()
			// pressed, it opens what was said
			yield* page.click(pin)
			yield* page.expect(HtmlLocator.role("complementary", { name: "Comments" })).toExist()
			yield* page.expect(Locator.text("Make the title bigger")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("reveals a comment hidden by search or Resolved when its pin is pressed again", async () => {
		const { board, layer } = seeded()
		board.messages.post(
			{
				id: "c1",
				homeType: "doc",
				home: "f",
				body: "Make room for a footer",
				spot: { quote: "Page 1", at: 0, place: { page: FIRST_PAGE, x: 40, y: 24 } },
			},
			person(BEA, 9),
			"k9",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const pin = HtmlLocator.role("button", { name: /^Open comment at a point on/ })
			const message = Locator.text("Make room for a footer")
			const search = HtmlLocator.label("Search comments")
			const draft = HtmlLocator.role("combobox", { name: "Leave a comment" })
			yield* page.click(pin)
			yield* page.expect(message).toExist()
			yield* page.type(draft, "In progress")
			yield* page.type(search, "absent")
			yield* page.expect(message).toBeAbsent()
			yield* page.click(pin)
			yield* page.expect(message).toExist()
			yield* page.expect(search).toHaveValue("")
			yield* page.click(HtmlLocator.role("radio", { name: "Resolved" }))
			yield* page.expect(message).toBeAbsent()
			yield* page.click(pin)
			yield* page.expect(message).toExist()
			yield* page.expect(draft).toHaveValue("In progress")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("pins a comment to the layer clicked with the comment tool, or to a point of the page", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const tool = toolInBar("Comment")
			const box = HtmlLocator.role("group", { name: "New comment" })
			const field = HtmlLocator.role("combobox", { name: "Write a comment" })
			const send = HtmlLocator.role("button", { name: "Send" }).pipe(Locator.inside(box))
			yield* page.click(tool)
			yield* page.expect(tool).toHaveAttribute("aria-pressed", "true")
			// what was said already shows beside the canvas
			yield* page.expect(HtmlLocator.role("complementary", { name: "Comments" })).toExist()
			yield* page.expect(box).toBeAbsent()
			yield* page.mounted(Track, { _tag: "CommentedAt", x: 30, y: 20, layer: "title" })
			yield* page.expect(box).toExist()
			yield* page.type(field, "Make it bigger")
			yield* page.click(send)
			// the tool stays in hand for the next: on no layer, it is about the point
			yield* page.expect(box).toBeAbsent()
			yield* page.expect(tool).toHaveAttribute("aria-pressed", "true")
			yield* page.mounted(Track, { _tag: "CommentedAt", x: 400, y: 300, layer: null })
			yield* page.type(field, "Room for a footer here")
			yield* page.click(send)
			const pin = HtmlLocator.role("button", { name: /^Open comment at a point on/ })
			yield* page.expect(pin).toExist()
			// Escape lets the tool go, and shift+C the pins
			const press = { mod: false, alt: false }
			yield* page.mounted(Track, {
				_tag: "PressedStageKey",
				key: "Escape",
				code: "Escape",
				shift: false,
				...press,
			})
			yield* page.expect(tool).toHaveAttribute("aria-pressed", "false")
			yield* page.mounted(Track, {
				_tag: "PressedStageKey",
				key: "C",
				code: "KeyC",
				shift: true,
				...press,
			})
			yield* page.expect(pin).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const [first, second] = board.messages.thread("doc", "f").map((each) => each.spot)
		assert.strictEqual(first?.item, "title")
		assert.isDefined(first?.place)
		assert.isUndefined(second?.item)
		assert.strictEqual(second?.place?.page, FIRST_PAGE)
	})

	it("brings a pin that is out of sight to the middle of the stage, and leaves one in sight alone", () => {
		const camera = { x: 0, y: 0, zoom: 2 }
		const view = { width: 800, height: 600 }
		// at zoom 2 the stage shows 400 by 300 of the page: 500, 100 is off to the right
		assert.deepStrictEqual(centredOn(camera, view, { x: 500, y: 100 }), { x: 300, y: -50, zoom: 2 })
		assert.deepStrictEqual(centredOn(camera, view, { x: 100, y: 100 }), camera)
		// before the stage has said its size, the view stays
		assert.deepStrictEqual(centredOn(camera, null, { x: 5000, y: 5000 }), camera)
	})

	it("brings a design wider than a phone's page in to its width, its top where it starts", () => {
		const first = { x: -64, y: -56, zoom: 1 }
		// a 390 frame drawn at 64, 56 on a 390 page: in to 358 wide, centred, 16 from the top
		const fitted = widthFitted(first, { x: 64, y: 56, width: 390 }, 390)
		assert.closeTo(fitted.zoom, 358 / 390, 1e-9)
		assert.closeTo((0 - fitted.x) * fitted.zoom, 16, 1e-9)
		assert.closeTo((0 - fitted.y) * fitted.zoom, 56, 1e-9)
		// a 320 frame at 64 on a 390 page ends 6 from the edge: it comes in, centred, at its own size
		const phone = widthFitted(first, { x: 64, y: 56, width: 320 }, 390)
		assert.strictEqual(phone.zoom, 1)
		assert.closeTo((0 - phone.x) * phone.zoom, 35, 1e-9)
		// what fits already keeps the view: 100%, never zoomed up to fill the page
		assert.deepStrictEqual(widthFitted(first, { x: 64, y: 56, width: 300 }, 1280), first)
		assert.isAtMost(widthFitted(first, { x: -20, y: 56, width: 100 }, 1280).zoom, 1)
	})

	it("opens on all of a design, or on a phone on its first frame", () => {
		const [all, first] = ["all", "first"]
		assert.strictEqual(openedOn({ width: 1280, all, first }), "all")
		assert.strictEqual(openedOn({ width: 390, all, first }), "first")
		// the same measure tells a phone, which shows no handles on a layer: it changes nothing there
		assert.isTrue(onAPhone({ width: 390 }))
		assert.isFalse(onAPhone({ width: 1280 }))
		assert.isFalse(onAPhone(null))
		assert.strictEqual(openedOn({ width: 390, all }), "all")
	})

	it("frames a design once, when first measured, and never a view the person moved", () => {
		const first = { x: -64, y: -56, zoom: 1 }
		const wide = { x: 64, y: 56, width: 1440 }
		// first measured: brought in to the page
		const opened = framedOnView(first, "waiting", wide, { width: 1280, height: 800 }, first)
		assert.strictEqual(opened.framing, "done")
		assert.isBelow(opened.camera.zoom, 1)
		// measured again after the person zoomed or panned: theirs
		const theirs = { x: 10, y: 20, zoom: 1.5 }
		assert.deepStrictEqual(
			framedOnView(theirs, "done", wide, { width: 1280, height: 800 }, first),
			{
				camera: theirs,
				framing: "done",
			},
		)
		// zoomed before the first measure came: theirs too
		assert.deepStrictEqual(
			framedOnView(theirs, "waiting", wide, { width: 1280, height: 800 }, first),
			{
				camera: theirs,
				framing: "done",
			},
		)
		// the first thing drawn on an empty page, measured: the camera stays where it was drawn
		assert.deepStrictEqual(
			framedOnView(first, "waiting", wide, { width: 1280, height: 800 }, first, true),
			{ camera: first, framing: "done" },
		)
		// a screen size just picked for a frame: brought in though the view was theirs
		const asked = framedOnView(theirs, "asked", wide, { width: 1280, height: 800 }, first)
		assert.strictEqual(asked.framing, "done")
		assert.closeTo(asked.camera.zoom, (1280 - 32) / (1440 / 1.5), 1e-9)
		// asked before anything is measured: still asked
		assert.strictEqual(
			framedOnView(theirs, "asked", null, { width: 1280, height: 800 }, first).framing,
			"asked",
		)
		// nothing measured yet: wait
		assert.deepStrictEqual(
			framedOnView(first, "waiting", null, { width: 1280, height: 800 }, first),
			{
				camera: first,
				framing: "waiting",
			},
		)
	})

	it("brings a frame taller than the page in whole, and a long page only to its width", () => {
		const first = { x: -64, y: -56, zoom: 1 }
		// a phone's frame, 390 by 844, on a stage 900 by 700: its foot would be under the tools
		const phone = widthFitted(first, { x: 64, y: 56, width: 390, height: 844 }, 900, 700)
		assert.closeTo(phone.zoom, (700 - FIT_HEAD - FIT_FOOT) / 844, 1e-9)
		// whole, centred side to side, under its name
		assert.closeTo((0 - phone.y) * phone.zoom, FIT_HEAD, 1e-9)
		assert.closeTo((0 - phone.x) * phone.zoom, (900 - 390 * phone.zoom) / 2, 1e-9)
		// a long page, more than twice the stage: to its width alone, its top where it starts
		const long = widthFitted(first, { x: 64, y: 56, width: 390, height: 4000 }, 900, 700)
		assert.deepStrictEqual(long, first)
		// a frame that fits whole keeps the view
		assert.deepStrictEqual(
			widthFitted(first, { x: 64, y: 56, width: 390, height: 400 }, 900, 700),
			first,
		)
	})

	it("names in its header what the file is in: its project, then what it sits under, then the file", () => {
		const flows = { title: "Flows", prefix: "KIR" }
		assert.deepStrictEqual(
			labels(
				designTrail({
					...flows,
					project: { id: "p1", title: "Billing v2" },
					under: { type: "doc", id: "d1", title: "Spec" },
				}),
			),
			["Billing v2", "Spec", "Flows"],
		)
		const onIssue = designTrail({
			...flows,
			project: undefined,
			under: { type: "issue", number: 12, title: "Checkout" },
		})
		assert.deepStrictEqual(labels(onIssue), ["KIR-12 Checkout", "Flows"])
		assert.include(onIssue[0]?.href ?? "", "KIR-12")
		// in neither, it is one of the designs; the file itself is never a link
		const alone = designTrail({ ...flows, project: undefined, under: null })
		assert.deepStrictEqual(labels(alone), ["Designs", "Flows"])
		assert.isUndefined(alone[1]?.href)
	})

	// SEEN at 390 wide: "Designs ›" and the name beside Share, File, Present and Comments ran 17px past the
	// edge, so Comments was cut. The way back is the drawer's: the header has room for the name alone
	it("is the file's name alone on a phone", () => {
		const trail = designTrail({
			title: "Flows",
			prefix: "KIR",
			project: { id: "p1", title: "Billing v2" },
			under: { type: "doc", id: "d1", title: "Spec" },
			phone: true,
		})
		assert.deepStrictEqual(labels(trail), ["Flows"])
	})

	it("widens a selection with shift: adds, takes away, and hands the inspector on", () => {
		assert.deepStrictEqual(widened(null, [], "a"), { selected: "a", also: [] })
		assert.deepStrictEqual(widened("a", [], "b"), { selected: "a", also: ["b"] })
		assert.deepStrictEqual(widened("a", ["b"], "c"), { selected: "a", also: ["b", "c"] })
		assert.deepStrictEqual(widened("a", ["b", "c"], "b"), { selected: "a", also: ["c"] })
		assert.deepStrictEqual(widened("a", ["b", "c"], "a"), { selected: "b", also: ["c"] })
		assert.deepStrictEqual(widened("a", [], "a"), { selected: null, also: [] })
	})

	it("selects every layer a click could pick beside the selected one with mod+A, or every frame", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "a1",
					_tag: "AddLayer",
					layer: "side",
					kind: "frame",
					home: { page: FIRST_PAGE },
					place: "j",
					name: "Side",
				},
				{
					id: "a2",
					_tag: "AddLayer",
					layer: "sub",
					kind: "text",
					home: { parent: "card" },
					place: "j",
					content: "Under it",
				},
				{
					id: "a3",
					_tag: "AddLayer",
					layer: "fixed",
					kind: "text",
					home: { parent: "card" },
					place: "k",
					content: "Kept still",
				},
				{ id: "a4", _tag: "SetLayer", layer: "fixed", slot: "locked", value: "1" },
			],
			person(BEA, 30),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			yield* page.expect(Locator.text("Hello there")).toExist()
			// nothing selected: every frame on the page
			yield* page.keydown(canvas, "a", { meta: true, code: "KeyA" })
			yield* page.expect(canvas).toHaveAttribute("data-selected", "card")
			yield* page.expect(canvas).toHaveAttribute("data-also", "side")
			// a layer selected: every layer beside it in its frame, but not a locked one
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.keydown(canvas, "a", { meta: true, code: "KeyA" })
			yield* page.expect(canvas).toHaveAttribute("data-selected", "title")
			yield* page.expect(canvas).toHaveAttribute("data-also", "sub")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("names one layer in the panel, and says how many when several are picked", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "a1",
					_tag: "AddLayer",
					layer: "sub",
					kind: "text",
					home: { parent: "card" },
					place: "j",
					content: "Under it",
				},
			],
			person(BEA, 30),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			const name = HtmlLocator.role("textbox", { name: "Name" })
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			// it has no name of its own: its words stand in for one
			yield* page.expect(name).toHaveAttribute("placeholder", "Hello there")
			// two layers picked: no one name to show or to type over both
			yield* page.keydown(canvas, "a", { meta: true, code: "KeyA" })
			yield* page.expect(canvas).toHaveAttribute("data-also", "sub")
			yield* page.expect(name).toHaveValue("")
			yield* page.expect(name).toHaveAttribute("placeholder", "2 layers")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("offers Tidy up beside the Align buttons once two layers are picked, and not for one", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "a1",
					_tag: "AddLayer",
					layer: "sub",
					kind: "text",
					home: { parent: "card" },
					place: "j",
					content: "Under it",
				},
			],
			person(BEA, 30),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			const tidy = HtmlLocator.role("button", { name: "Tidy up" })
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.expect(tidy).toBeAbsent()
			yield* page.keydown(canvas, "a", { meta: true, code: "KeyA" })
			yield* page.expect(canvas).toHaveAttribute("data-also", "sub")
			yield* page.expect(tidy).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says Mixed for what the layers picked do not share, and a value typed goes on all of them", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "a1",
					_tag: "AddLayer",
					layer: "sub",
					kind: "text",
					home: { parent: "card" },
					place: "j",
					content: "Under it",
					styles: { color: "red", width: "50px" },
				},
			],
			person(BEA, 30),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			const size = HtmlLocator.label("Font size")
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.expect(size).toHaveValue("20")
			yield* page.keydown(canvas, "a", { meta: true, code: "KeyA" })
			yield* page.expect(canvas).toHaveAttribute("data-also", "sub")
			// one holds a size and the other does not; both are red
			yield* page.expect(size).toHaveValue("")
			yield* page.expect(size).toHaveAttribute("placeholder", "Mixed")
			yield* page.expect(HtmlLocator.label("Color")).toHaveValue("red")
			// a size one holds and the other does not says so too, as the field for it
			yield* page
				.expect(HtmlLocator.role("textbox", { name: "Width" }))
				.toHaveAttribute("placeholder", "Mixed")
			yield* page.change(size, "32px")
			yield* page.expect(size).toHaveValue("32")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("finds a layer by its name from the top of the layers, and picks it from there", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "a1",
					_tag: "AddLayer",
					layer: "sub",
					kind: "text",
					home: { parent: "card" },
					place: "j",
					content: "Under it",
				},
			],
			person(BEA, 30),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			const find = HtmlLocator.role("searchbox", { name: "Find a layer" })
			const row = (name: string) =>
				Locator.inside(
					HtmlLocator.role("region", { name: "Layers" }),
					HtmlLocator.role("button", { name }),
				)
			yield* page.expect(row("Hello there")).toExist()
			yield* page.expect(row("Under it")).toExist()
			yield* page.type(find, "under")
			yield* page.expect(row("Under it")).toExist()
			yield* page.expect(row("Hello there")).toBeAbsent()
			yield* page.click(row("Under it"))
			yield* page.expect(canvas).toHaveAttribute("data-selected", "sub")
			yield* page.type(find, "zebra")
			yield* page.expect(Locator.text("No layer has that in its name or its words.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("copies and cuts every layer picked, in their order, and a paste brings them all back", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "a1",
					_tag: "AddLayer",
					layer: "sub",
					kind: "text",
					home: { parent: "card" },
					place: "j",
					content: "Under it",
				},
			],
			person(BEA, 30),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			// the lower one selected first: the copy still has them as they stand in the frame
			yield* page.click(HtmlLocator.role("button", { name: "Under it" }))
			yield* page.keydown(canvas, "a", { meta: true, code: "KeyA" })
			yield* page.expect(canvas).toHaveAttribute("data-also", "title")
			// what a copy or a cut puts on the clipboard
			const stage = page.root.get(canvas)
			assert(stage._tag === "Element")
			const html = stage.attrs["data-html"] ?? ""
			assert.match(html, /Hello there[\s\S]*Under it/u)
			yield* page.mounted(Track, { _tag: "CutLayer" })
			yield* page.expect(HtmlLocator.role("button", { name: "Hello there" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Under it" })).toBeAbsent()
			yield* page.mounted(Track, { _tag: "Pasted", html, near: null })
			yield* page.expect(HtmlLocator.role("button", { name: "Hello there" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Under it" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(
			read(board)
				.filter((each) => !each.deleted && each.parent === "card")
				.toSorted((one, other) => (one.place < other.place ? -1 : 1))
				.map((each) => each.content),
			["Hello there", "Under it"],
		)
	})

	// What a press on a layer carries: the frame the page made of its own about it, for as long
	// as that holds just the one layer; else the layer itself.
	it("carries the frame made about a layer from a press on its only child, and the layer itself otherwise", () => {
		const around = { id: "around-1", parent: null, around: true, deleted: false }
		const box = { id: "around-1-box", parent: "around-1", around: false, deleted: false }
		assert.strictEqual(carriedOf([around, box], box.id), around.id)
		// another layer in the frame: the child is carried alone
		const note = { id: "around-1-note", parent: "around-1", around: false, deleted: false }
		assert.strictEqual(carriedOf([around, box, note], box.id), box.id)
		// a layer gone from the frame does not count as held
		assert.strictEqual(carriedOf([around, box, { ...note, deleted: true }], box.id), around.id)
		// a frame made before the around column says so by its name alone: the child is carried alone
		const card = { id: "card", parent: null, around: false, deleted: false }
		const title = { id: "title", parent: "card", around: false, deleted: false }
		assert.strictEqual(carriedOf([card, title], title.id), title.id)
	})

	it("carries a shape drawn on empty canvas with the frame made of its own", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 800, all: null })
			yield* page.click(HtmlLocator.role("button", { name: "Add rectangle" }))
			yield* page.mounted(Track, {
				_tag: "Drew",
				box: { x: 500, y: 300, width: 200, height: 150 },
				over: null,
			})
			yield* TestHost.settle
			const made = () => read(board).filter((each) => !each.deleted)
			const shape = made().find((each) => each.name === "Rectangle" && each.parent !== null)
			const frame = made().find((each) => each.id === shape?.parent)
			assert.strictEqual(frame?.around, true)
			const at = [frame?.styles["left"], frame?.styles["top"]]
			// pressed on the shape: the page picks the frame made about it, so that is what is
			// carried, and the shape rides in it
			yield* page.mounted(Track, {
				_tag: "PressedLayer",
				layer: shape?.id ?? "",
				shift: false,
			})
			yield* page.expect(canvas).toHaveAttribute("data-selected", frame?.id ?? "")
			for (const phase of ["start", "move", "end"] as const) {
				yield* page.mounted(Track, {
					_tag: "MovedLayer",
					layer: frame?.id ?? "",
					phase,
					dx: 40,
					dy: 20,
					from: {
						x: Number.parseInt(frame?.styles["left"] ?? "0", 10),
						y: Number.parseInt(frame?.styles["top"] ?? "0", 10),
					},
				})
			}
			yield* TestHost.settle
			const moved = made().find((each) => each.id === frame?.id)?.styles
			assert.strictEqual(moved?.["left"], `${Number.parseInt(at[0] ?? "0", 10) + 40}px`)
			assert.strictEqual(moved?.["top"], `${Number.parseInt(at[1] ?? "0", 10) + 20}px`)
			// nothing is written on the shape: it sits where it was drawn, in the frame's flow
			const ridden = made().find((each) => each.id === shape?.id)?.styles
			assert.isUndefined(ridden?.["left"])
			assert.isUndefined(ridden?.["top"])
			assert.isUndefined(ridden?.["position"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("gives a thin side's resize bands away, and keeps the corners", async () => {
		const { layer } = seeded()
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		const handle = (edge: string) => Locator.inside(canvas, Locator.attr("data-handle", edge))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Card"))
			// a divider: two pixels across on screen
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 100, y: 100, width: 2, height: 200 },
				lie: { width: 2, height: 200, turn: 0 },
			})
			yield* page.expect(handle("left")).toBeAbsent()
			yield* page.expect(handle("right")).toBeAbsent()
			yield* page.expect(handle("top")).toExist()
			yield* page.expect(handle("bottom")).toExist()
			yield* page.expect(handle("top-left")).toExist()
			yield* page.expect(handle("bottom-right")).toExist()
			// a rule: two pixels tall on screen
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 100, y: 100, width: 200, height: 2 },
				lie: { width: 200, height: 2, turn: 0 },
			})
			yield* page.expect(handle("top")).toBeAbsent()
			yield* page.expect(handle("bottom")).toBeAbsent()
			yield* page.expect(handle("left")).toExist()
			yield* page.expect(handle("right")).toExist()
			// wide and tall enough, every side offers its band again
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 100, y: 100, width: 200, height: 100 },
				lie: { width: 200, height: 100, turn: 0 },
			})
			for (const edge of ["left", "right", "top", "bottom", "top-left", "bottom-right"]) {
				yield* page.expect(handle(edge)).toExist()
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says marquee over the empty part of a frame that is not picked", async () => {
		const { layer } = seeded()
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			// over the card's words: a press picks them, not a box
			yield* page.mounted(Track, { _tag: "Hovered", layer: "title" })
			yield* page.expect(canvas).toHaveAttribute("data-sweep", false)
			// over the card's empty part, the card unpicked: a drag there sweeps a box in it
			yield* page.mounted(Track, { _tag: "Hovered", layer: "card" })
			yield* page.expect(canvas).toHaveAttribute("data-sweep", "")
			// the card picked, a drag of it carries it: the pointer says that instead
			yield* page.mounted(Track, { _tag: "PressedLayer", layer: "card", shift: false })
			yield* page.mounted(Track, { _tag: "Hovered", layer: "card" })
			yield* page.expect(canvas).toHaveAttribute("data-sweep", false)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("draws a layer in a frame's flow following the pointer while it is carried", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const drawn = drawnAs("title")
			const style = () => String(page.root.get(drawn).attrs?.["style"] ?? "")
			// carried: it is drawn where the pointer took it, and the others are told the same
			yield* page.mounted(Track, {
				_tag: "MovedLayer",
				layer: "title",
				phase: "start",
				dx: 0,
				dy: 0,
			})
			yield* page.mounted(Track, {
				_tag: "MovedLayer",
				layer: "title",
				phase: "move",
				dx: 16,
				dy: 8,
			})
			assert.include(style(), "translate(16px, 8px)")
			// let go in place: it comes back where it was, and nothing of the following is kept
			yield* page.mounted(Track, {
				_tag: "MovedLayer",
				layer: "title",
				phase: "end",
				dx: 16,
				dy: 8,
			})
			assert.notInclude(style(), "translate(16px")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
