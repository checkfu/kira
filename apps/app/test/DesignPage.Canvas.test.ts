import { drawingSrc } from "@kira/board/CanvasHtml"
import { actorOf } from "@kira/board/Bots"
import { FIRST_PAGE } from "@kira/board/Designs"
import { person } from "@kira/board/Values"
import { Clock, Effect, Layer } from "effect"
import { TestClock } from "effect/testing"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it, vi } from "vitest"
import { ShowPicked } from "../src/design/Folds.ts"
import { Drag as TreeDrag } from "../src/design/LayerTree.ts"
import { centredOn, designTrail } from "../src/design/DesignPage.ts"
import { familyOf } from "../src/design/Fonts.ts"
import type { Places } from "../src/design/ViewKept.ts"
import type { Box as StageBox } from "../src/design/StageTypes.ts"
import { boardBox, ReadPlaces, stillOnPage, withPlace } from "../src/design/ViewKept.ts"
import { dropped, droppedTogether, widened } from "../src/design/Layers.ts"
import {
	earlierShown,
	framedOnView,
	onAPhone,
	openedOn,
	widthFitted,
	zoomPivot,
	FIT_FOOT,
	FIT_HEAD,
	EMPTY_PASTE,
} from "../src/design/DesignPageRead.ts"
import { PointTrack } from "../src/design/PathEdit.ts"
import { PenTrack } from "../src/design/Pen.ts"
import { Track } from "../src/design/StageTrack.ts"
import { TypeWords } from "../src/design/TypeWords.ts"
import { FocusRow } from "../src/design/SidePanel.ts"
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
	region,
	fieldsIn,
	item,
	row,
	pageItem,
} from "./designFile.ts"

// A design file's page on a real board, in parts of its own so the parts run side by side
// (designFile.ts has what they share).
describe("a design file's page", () => {
	it("adds a text into the selected frame, selects it, and deletes it with the key", async () => {
		const { board, layer } = seeded()
		const inCard = () =>
			read(board)
				.filter((each) => each.parent === "card")
				.map((each) => each.content)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add text" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add text" }))
			// the new text is selected: the inspector shows its words
			yield* page.expect(HtmlLocator.label("Words")).toHaveValue("Text")
			assert.deepStrictEqual(inCard(), ["Hello there", "Text"])
			// the new text opens to be written in; left as it is, as Escape leaves it
			const fresh =
				read(board).find((each) => each.kind === "text" && each.id !== "title")?.id ?? ""
			yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: fresh, content: "Text" })
			yield* page.keydown(HtmlLocator.role("application", { name: "Canvas" }), "Backspace")
			yield* page.expect(Locator.text("Select a layer to see and change its styles.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(inCard(), ["Hello there"])
	})

	it("goes along the layers list with up and down, picking each row and focusing it", async () => {
		const { layer } = seeded()
		const row = layerRow
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(row("Card"))
			// down: the row under it, the text inside the card, is picked and takes the focus
			yield* page.keydown(row("Card"), "ArrowDown")
			yield* page.expect(row("Hello there")).toHaveAttribute("aria-pressed", "true")
			yield* page.expect(row("Card")).toHaveAttribute("aria-pressed", "false")
			yield* page.expectMount(row("Hello there"), FocusRow({ want: true }))
			// the last row: down goes nowhere, and the key is not the canvas's
			yield* page.keydown(row("Hello there"), "ArrowDown")
			yield* page.expect(row("Hello there")).toHaveAttribute("aria-pressed", "true")
			yield* page.keydown(row("Hello there"), "ArrowUp")
			yield* page.expect(row("Card")).toHaveAttribute("aria-pressed", "true")
			yield* page.expectMount(row("Card"), FocusRow({ want: true }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("answers the canvas's keys on a layer picked in the layers list", async () => {
		const { board, layer } = seeded()
		const live = () => read(board).filter((each) => !each.deleted)
		const row = layerRow
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(row("Hello there"))
			// the row keeps the focus, and the key is the canvas's: the layer goes
			yield* page.keydown(row("Hello there"), "Backspace")
			yield* page.expect(row("Hello there")).toBeAbsent()
			yield* page.click(row("Card"))
			// ⌘D copies it
			yield* page.keydown(row("Card"), "d", { code: "KeyD", meta: true })
			// a key the canvas has no use for is the row's own, as Tab moving on
			yield* page.keydown(
				row("Card").pipe(Locator.and(Locator.attr("aria-pressed", "true"))),
				"Tab",
				{
					code: "Tab",
				},
			)
			yield* page.expectIgnored()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.notInclude(
			live().map((each) => each.content),
			"Hello there",
		)
		assert.strictEqual(live().filter((each) => each.parent === null).length, 2)
	})

	it("sets the picked layer's opacity by a digit, 0 for all of it", async () => {
		const { board, layer } = seeded()
		const opacity = () => read(board).find((each) => each.id === "title")?.styles["opacity"]
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		const seen: Array<string | undefined> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.keydown(canvas, "5", { code: "Digit5" })
			seen.push(opacity())
			yield* page.keydown(canvas, "0", { code: "Digit0" })
			seen.push(opacity())
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(seen, ["0.5", undefined])
	})

	it("makes the picked text italic, underlined, centred and bigger by its keys, and italic again undoes", async () => {
		const { board, layer } = seeded()
		const styles = () => read(board).find((each) => each.id === "title")?.styles ?? {}
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		const seen: Array<Record<string, string>> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.mounted(Track, {
				_tag: "Computed",
				values: { "font-size": "20px", "font-style": "normal" },
			})
			yield* page.keydown(canvas, "i", { code: "KeyI", meta: true })
			yield* page.keydown(canvas, "u", { code: "KeyU", meta: true })
			yield* page.keydown(canvas, "†", { code: "KeyT", meta: true, alt: true })
			yield* page.keydown(canvas, ">", { code: "Period", meta: true, shift: true })
			seen.push({ ...styles() })
			yield* page.keydown(canvas, "i", { code: "KeyI", meta: true })
			seen.push({ ...styles() })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(seen[0]?.["font-style"], "italic")
		assert.strictEqual(seen[0]?.["text-decoration-line"], "underline")
		assert.strictEqual(seen[0]?.["text-align"], "center")
		assert.strictEqual(seen[0]?.["font-size"], "21px")
		assert.isUndefined(seen[1]?.["font-style"])
	})

	it("adds a frame, a text, a rectangle and an ellipse by their letters, with focus anywhere but a field", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.press("f")
			yield* page.press("f")
			yield* page.expect(HtmlLocator.role("button", { name: "Frame 2" })).toExist()
			// the text tool is taken in hand, then pressed again to add it at once
			yield* page.press("t")
			yield* page.press("t")
			yield* page.expect(HtmlLocator.label("Words")).toHaveValue("Text")
			// the new text opens to be written in; left as it is, as Escape leaves it
			const fresh =
				read(board).find((each) => each.kind === "text" && each.id !== "title")?.id ?? ""
			yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: fresh, content: "Text" })
			yield* page.press("r")
			yield* page.press("r")
			yield* page.press("o")
			yield* page.press("o")
			yield* page.expect(HtmlLocator.role("button", { name: "Ellipse" })).toExist()
			// with ⌘ the letter is the browser's
			yield* page.press("f", { meta: true })
			yield* page.expectIgnored()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const live = read(board).filter((each) => !each.deleted)
		assert.strictEqual(live.filter((each) => each.parent === null).length, 2)
		assert.strictEqual(
			live.filter((each) => each.kind === "text" && each.content === "Text").length,
			1,
		)
		assert.strictEqual(live.filter((each) => each.name === "Rectangle").length, 1)
		const ellipse = live.find((each) => each.name === "Ellipse")
		assert.strictEqual(ellipse?.styles["border-top-left-radius"], "50%")
	})

	it("moves the selected layer back among the layers beside it, and adds a page", async () => {
		const { board, layer } = seeded()
		const inCard = () =>
			read(board)
				.filter((each) => each.parent === "card" && !each.deleted)
				.toSorted((one, other) => (one.place < other.place ? -1 : 1))
				.map((each) => each.content)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add text" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add text" }))
			yield* page.expect(HtmlLocator.label("Words")).toHaveValue("Text")
			assert.deepStrictEqual(inCard(), ["Hello there", "Text"])
			// its words are closed: the canvas's keys are its own again
			const fresh = read(board).find((each) => each.content === "Text")?.id ?? ""
			yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: fresh, content: "Text" })
			yield* page.mounted(Track, {
				_tag: "PressedStageKey",
				key: "[",
				code: "BracketLeft",
				mod: false,
				shift: false,
				alt: false,
			})
			yield* page.click(HtmlLocator.role("button", { name: "Add a page" }))
			// the new page is shown, and it is empty
			yield* page.expect(HtmlLocator.role("button", { name: "Page 2" })).toExist()
			yield* page.expect(Locator.text("Nothing on this page yet.")).toExist()
			// a wider screen adds a frame from here; a phone, which only looks, says where to add
			yield* page.expect(HtmlLocator.role("button", { name: "Add a frame" })).toExist()
			yield* page.expect(Locator.text("Add to it on a wider screen.")).toExist()
			// SEEN at 390: an empty design gave a phone nothing to do. The one thing it can: take the
			// link to where it can be drawn on
			const links: Array<string> = []
			vi.stubGlobal("location", new URL("https://kira.test/"))
			vi.stubGlobal("navigator", {
				clipboard: { writeText: (text: string) => Promise.resolve(void links.push(text)) },
			})
			yield* page.click(HtmlLocator.role("button", { name: "Copy link to open it on a computer" }))
			yield* page.expect(Locator.text("Copied the link to this design")).toExist()
			vi.unstubAllGlobals()
			assert.deepStrictEqual(links, ["https://kira.test/design/f"])
			// SEEN as a newcomer: it said only "Add a frame". The keys that draw, and that a picture
			// pastes or drops, are said as the whiteboard's empty page says them
			for (const key of ["F", "R", "O", "T"]) {
				yield* page.expect(Locator.and(Locator.tag("kbd"), Locator.text(key))).toExist()
			}
			yield* page.expect(Locator.text(EMPTY_PASTE)).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(inCard(), ["Text", "Hello there"])
	})

	it("picks a color from the picker: a typed hex is kept on the board", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Pick background" }))
			yield* page.type(HtmlLocator.label("Hex"), "ff8800")
			yield* page.keydown(HtmlLocator.label("Hex"), "Enter")
			yield* page.expect(HtmlLocator.label("Background")).toHaveValue("#ff8800")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(
			read(board).find((each) => each.id === "card")?.styles["background-color"],
			"#ff8800",
		)
	})

	// the sections a frame with nothing added to it shows: those it has, then a heading for each it
	// could have, with no field until "+" is pressed
	it("shows a layer's sections in order, and one it has nothing of as its heading alone", async () => {
		const { board, layer } = seeded()
		const bare = ["Outline", "Border", "Shadow", "Inner shadow", "Filters"]
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			for (const name of ["Layer", "Layout", "Radius", "Blending", "Fill", ...bare]) {
				yield* page.expect(region(name)).toExist()
			}
			for (const name of bare) {
				yield* page.expect(fieldsIn(name)).toHaveCount(0)
			}
			yield* page.expect(region("Text")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Add outline" }))
			yield* page.expect(HtmlLocator.label("Outline width")).toHaveValue("1")
			yield* page.click(HtmlLocator.role("button", { name: "Add inner shadow" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add shadow" }))
			yield* page.change(HtmlLocator.label("Inner shadow 1 blur"), "3")
			yield* page.expect(HtmlLocator.label("Shadow 1 blur", { exact: true })).toHaveValue("12")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const card = () => read(board).find((each) => each.id === "card")?.styles ?? {}
		assert.strictEqual(card()["box-shadow"], "inset 0 4px 3px 0 #00000026, 0 4px 12px 0 #00000026")
		assert.deepInclude(card(), { "outline-width": "1px", "outline-style": "solid" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Remove outline" }))
			yield* page.expect(fieldsIn("Outline")).toHaveCount(0)
			yield* page.click(HtmlLocator.role("button", { name: "Flip left to right" }))
			yield* page.click(HtmlLocator.role("button", { name: "Rotate 90°" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.notProperty(card(), "outline-width")
		assert.deepInclude(card(), { scale: "-1 1", rotate: "90deg" })
	})

	it("gives a frame a border on every side and a shadow", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add shadow" }))
			yield* page.change(HtmlLocator.label("Shadow 1 y"), "8")
			yield* page.change(HtmlLocator.label("Shadow 1 blur"), "24")
			yield* page.change(HtmlLocator.label("Shadow 1 color"), "rgba(0, 0, 0, 0.2)")
			yield* page.expect(HtmlLocator.label("Shadow 1 color")).toHaveValue("rgba(0, 0, 0, 0.2)")
			yield* page.click(HtmlLocator.role("button", { name: "Add border" }))
			yield* page.change(
				Locator.inside(
					HtmlLocator.role("region", { name: "Border" }),
					HtmlLocator.label("Border width"),
				),
				"2px",
			)
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("region", { name: "Border" }),
						HtmlLocator.label("Border width"),
					),
				)
				.toHaveValue("2")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const card = read(board).find((each) => each.id === "card")?.styles ?? {}
		assert.strictEqual(card["box-shadow"], "0 8px 24px 0 rgba(0, 0, 0, 0.2)")
		assert.deepStrictEqual(
			["top", "right", "bottom", "left"].map((side) => card[`border-${side}-width`]),
			["2px", "2px", "2px", "2px"],
		)
	})

	// SEEN in the bug bash: with nothing picked the picture tool was off, while every other tool
	// works on empty canvas. It takes a picture with nothing picked; stored, it is put in view in a
	// frame of its own (a stored file needs the server, so that part is seen on a stage)
	it("takes a picture with nothing picked", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(HtmlLocator.label("Add a picture")).toBeDisabled(false)
			yield* page.change(HtmlLocator.label("Add a picture"), {
				files: [new globalThis.File(["png"], "team.png", { type: "image/png" })],
			})
			yield* TestHost.settle
			// it went to be stored: not turned away for want of a frame
			yield* page.expect(Locator.text("Select a frame to put the picture in.")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("draws an image layer from the design's own file, and offers to add a picture", async () => {
		const { board, layer } = seeded()
		board.files.begin(
			{ id: "pic", name: "pic.png", kind: "image/png", size: 100, digest: "a".repeat(64) },
			"blob-pic",
			person(BEA, 10),
		)
		board.files.attach("pic", "doc", "f", person(BEA, 11), "a1")
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o9",
					_tag: "AddLayer",
					layer: "photo",
					kind: "image",
					home: { parent: "card" },
					place: "p",
					name: "Team photo",
					content: "/api/files/pic",
				},
			],
			person(BEA, 12),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page
				.expect(HtmlLocator.role("img", { name: "Team photo" }))
				.toHaveAttribute("src", "/api/files/pic")
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.expect(HtmlLocator.label("Add a picture")).toExist()
			// a picture fits its box as asked
			yield* page.click(HtmlLocator.role("button", { name: "Team photo" }))
			yield* page.expect(HtmlLocator.label("Name")).toHaveValue("Team photo")
			yield* page.change(HtmlLocator.label("Fit"), "contain")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(
			read(board).find((each) => each.id === "photo")?.styles["object-fit"],
			"contain",
		)
	})

	it("lists the canvas's versions and brings an earlier one back", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[{ id: "o5", _tag: "SetLayer", layer: "title", slot: "content", value: "Second words" }],
			person(BEA, 6),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Second words")).toExist()
			// out of the layers' way: behind a button that counts them
			const versions = HtmlLocator.role("dialog", { name: "Versions" })
			yield* page.expect(versions).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Versions 2" }))
			yield* page.expect(Locator.inside(versions, Locator.text("Shown"))).toExist()
			yield* page.click(
				Locator.inside(
					versions,
					HtmlLocator.role("button", { name: /^Bring back the version of / }),
				),
			)
			yield* page.expect(Locator.text("Hello there")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(read(board).find((each) => each.id === "title")?.content, "Hello there")
	})

	it("lists every version kept, down to the first", async () => {
		const { board, layer } = seeded()
		for (let n = 1; n <= 30; n++) {
			board.designs.edit(
				"f",
				0,
				[{ id: `v${n}`, _tag: "SetLayer", layer: "title", slot: "content", value: `Words ${n}` }],
				person(BEA, 6 + n),
			)
		}
		const kept = board.designs.history("f").length
		assert.isAbove(kept, 30)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const earlier = HtmlLocator.role("button", { name: /^Bring back the version of / })
			yield* page.click(HtmlLocator.role("button", { name: `Versions ${kept}` }))
			yield* page.expect(earlier).toHaveCount(kept - 1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// what was made after the version brought back leaves the canvas: the page says so
	it("says an earlier version is shown, to the one who did not bring it back too", async () => {
		const { board, layer, nudge } = seeded()
		board.designs.edit(
			"f",
			0,
			[{ id: "o5", _tag: "SetLayer", layer: "title", slot: "content", value: "Second words" }],
			person(BEA, 6),
		)
		const said = Locator.text("An earlier version is shown", { exact: false })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Second words")).toExist()
			yield* page.expect(said).toBeAbsent()
			// someone else brings the first version back; the workspace nudges this page
			const first = board.designs.history("f").at(-1)?.mark ?? -1
			board.designs.restore("f", first, person(BEA, 7), "k-restore")
			yield* nudge("f")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.expect(said).toExist()
			// the next change is the newest version, and shown: nothing more to say
			board.designs.edit(
				"f",
				0,
				[{ id: "o6", _tag: "SetLayer", layer: "title", slot: "content", value: "Third words" }],
				person(BEA, 8),
			)
			yield* nudge("f")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Third words")).toExist()
			yield* page.expect(said).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// an Undo puts the canvas back a step: it says nothing, as Redo is the way back
	it("says nothing of an earlier version when an Undo put it back", async () => {
		const { board, layer, nudge } = seeded()
		board.designs.edit(
			"f",
			0,
			[{ id: "o5", _tag: "SetLayer", layer: "title", slot: "content", value: "Second words" }],
			person(BEA, 6),
		)
		const said = Locator.text("An earlier version is shown", { exact: false })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Second words")).toExist()
			const line = board.history("doc", "f").findLast((each) => each.field === "canvas")
			board.undo(line?.seq ?? 0, person(BEA, 7), "k-undo")
			yield* nudge("f")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.expect(said).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// ⌘Z takes back the person's own change, ⌘⇧Z puts it back, and ⌘Z takes the redo back again
	// the canvas shows a step that put back all it took: no toast says it again
	it("undoes and redoes the page's own changes by its keys, quietly", async () => {
		const { board, layer } = seeded()
		const shown = () =>
			read(board)
				.filter((each) => !each.deleted)
				.map((each) => each.content)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Hello there"))
			yield* page.keydown(layerRow("Hello there"), "Backspace")
			yield* page.expect(layerRow("Hello there")).toBeAbsent()
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* page.expect(layerRow("Hello there")).toExist()
			// no toast: a screen reader hears it from the page's status instead
			const status = HtmlLocator.role("status")
			yield* page.expect(Locator.inside(status, Locator.text("Undone"))).toExist()
			yield* page.expect(Locator.text("Undone")).toHaveCount(1)
			assert.include(shown(), "Hello there")
			yield* page.press("z", { code: "KeyZ", meta: true, shift: true })
			yield* page.expect(layerRow("Hello there")).toBeAbsent()
			yield* page.expect(Locator.inside(status, Locator.text("Redone"))).toExist()
			yield* page.expect(Locator.text("Redone")).toHaveCount(1)
			assert.notInclude(shown(), "Hello there")
			// the redo is taken back by its line, not walked past
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* page.expect(layerRow("Hello there")).toExist()
			assert.include(shown(), "Hello there")
			// a change of the page's own leaves nothing to redo
			yield* page.click(layerRow("Card"))
			yield* page.keydown(layerRow("Card"), "d", { code: "KeyD", meta: true })
			yield* page.press("z", { code: "KeyZ", meta: true, shift: true })
			yield* page.expect(Locator.text("Nothing to redo")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// one rule for both keys: in a field they are the field's own, anywhere else the page's
	it("answers ⌘Z and ⌘⇧Z outside a field only", async () => {
		const { board, layer } = seeded()
		const words = () => read(board).find((each) => each.id === "title")?.content
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Hello there"))
			yield* page.change(HtmlLocator.label("Words"), "Goodbye")
			for (const shift of [false, true]) {
				yield* page.focus(HtmlLocator.label("Words"))
				yield* page.press("z", { code: "KeyZ", meta: true, shift })
				yield* page.expectIgnored()
				assert.strictEqual(words(), "Goodbye", `shift: ${shift}`)
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: with a design open, ⌘Z tried to take back an automation turned on in another tab, while
	// nothing on the canvas moved
	it("undoes the design's own change, not a later one made elsewhere", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Hello there"))
			yield* page.keydown(layerRow("Hello there"), "Backspace")
			yield* page.expect(layerRow("Hello there")).toBeAbsent()
			// on another page, after it
			const now = yield* Clock.currentTimeMillis
			board.docs.edit("d", "title", "Launch plan", "Launch notes", person(BEA, now), "k-title")
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* page.expect(layerRow("Hello there")).toExist()
			// nothing of theirs is left here: it says so, and the other change stays
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* page.expect(Locator.text("Nothing of yours to undo here.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.docs.get("d")?.title, "Launch notes")
	})

	// someone else changed the same layer since: the redo says what it could not put back
	it("says so when a redo cannot be done, as someone changed the same since", async () => {
		const { board, layer, nudge } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Hello there"))
			yield* page.keydown(layerRow("Hello there"), "Backspace")
			yield* page.expect(layerRow("Hello there")).toBeAbsent()
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* page.expect(layerRow("Hello there")).toExist()
			board.designs.edit(
				"f",
				0,
				[{ id: "o9", _tag: "SetLayer", layer: "title", slot: "content", value: "Bea's words" }],
				person("ann@example.com", 50),
			)
			yield* nudge("f")
			yield* TestHost.settle
			yield* page.press("z", { code: "KeyZ", meta: true, shift: true })
			yield* page.expect(Locator.text("Couldn't redo")).toExist()
			// the layer stands with the other's words
			yield* page.expect(layerRow("Bea's words")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// a redo that would change only what someone has taken away since changes nothing seen:
	// it is refused, never said to be done
	it("refuses a redo whose layer someone took away since", async () => {
		const { board, layer, nudge } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Hello there"))
			yield* page.change(HtmlLocator.label("Words"), "Goodbye")
			yield* page.click(layerRow("Card"))
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* page.expect(layerRow("Hello there")).toExist()
			board.designs.edit(
				"f",
				0,
				[{ id: "o9", _tag: "SetLayer", layer: "title", slot: "deleted", value: "1" }],
				person("ann@example.com", 50),
			)
			yield* nudge("f")
			yield* TestHost.settle
			yield* page.press("z", { code: "KeyZ", meta: true, shift: true })
			yield* page.expect(Locator.text("Couldn't redo")).toExist()
			yield* page.expect(Locator.text("Redone")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("knows an earlier version from the newest", () => {
		assert.strictEqual(earlierShown([]), false)
		assert.strictEqual(
			earlierShown([
				{ mark: 3, shown: true },
				{ mark: 1, shown: false },
			]),
			false,
		)
		assert.strictEqual(
			earlierShown([
				{ mark: 3, shown: false },
				{ mark: 1, shown: true },
			]),
			true,
		)
		assert.strictEqual(
			earlierShown([
				{ mark: 3, shown: false },
				{ mark: 1, shown: true, undid: true },
			]),
			false,
		)
	})

	it("lists what a bot changed, in words, undoes it, and clears the list once marked seen", async () => {
		const { board, layer } = seeded()
		const bot = `agent_${"c".repeat(32)}`
		board.bots.connect(bot, "Claude", person(BEA, 5))
		board.designs.change(
			"f",
			[{ id: "o5", _tag: "SetLayer", layer: "title", slot: "content", value: "Bot words" }],
			actorOf(BEA, bot, "mcp", 6),
			"k-bot",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const edits = HtmlLocator.role("region", { name: "Changed by bots" })
			yield* page.expect(Locator.inside(edits, Locator.text("A text reworded"))).toExist()
			yield* page
				.expect(Locator.inside(edits, Locator.text("Claude for Bea", { exact: false })))
				.toExist()
			yield* page.click(
				Locator.inside(edits, HtmlLocator.role("button", { name: /^Undo A text reworded, / })),
			)
			yield* page.expect(Locator.inside(edits, Locator.text("Undone"))).toExist()
			// Versions names the bot by its app, not its id
			const versions = HtmlLocator.role("dialog", { name: "Versions" })
			yield* page.click(HtmlLocator.role("button", { name: /^Versions \d+$/ }))
			yield* page.expect(Locator.inside(versions, Locator.text("Claude"))).toExist()
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.click(Locator.inside(edits, HtmlLocator.role("button", { name: "Mark seen" })))
			yield* page.expect(edits).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(read(board).find((each) => each.id === "title")?.content, "Hello there")
	})

	it("draws a drawing as a picture of its markup, never as markup in the page", async () => {
		const { board, layer } = seeded()
		const markup = '<svg viewBox="0 0 10 10"><script>alert(1)</script><circle r="4"/></svg>'
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o8",
					_tag: "AddLayer",
					layer: "mark",
					kind: "vector",
					home: { parent: "card" },
					place: "p",
					name: "Logo",
					content: markup,
				},
			],
			person(BEA, 12),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page
				.expect(HtmlLocator.role("img", { name: "Logo" }))
				.toHaveAttribute("src", drawingSrc(markup))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.match(drawingSrc(markup), /^data:image\/svg\+xml;charset=utf-8,%3Csvg%20xmlns%3D/u)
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
		const beside = HtmlLocator.role("img", { name: "Claude, working" })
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
			yield* page.click(HtmlLocator.role("button", { name: "Stop carrying Brand" }))
			yield* page.expect(Locator.inside(fonts, Locator.text("Brand"))).toBeAbsent()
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
			yield* page.expect(Locator.text("No layer has that in its name.")).toExist()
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
})
