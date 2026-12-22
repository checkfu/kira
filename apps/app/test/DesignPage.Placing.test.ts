import { FIRST_PAGE } from "@kira/board/Designs"
import { person } from "@kira/board/Values"
import { Deferred, Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { holderFor, frameName, wrapperName } from "../src/design/DesignPageRead.ts"
import { SPACING_PULLS } from "../src/design/SpacingHandles.ts"
import { PenTrack } from "../src/design/Pen.ts"
import { Track } from "../src/design/StageTrack.ts"
import { TypeWords } from "../src/design/TypeWords.ts"
import { BEA, world } from "./world.ts"
import {
	File,
	seeded,
	read,
	emptyDesign,
	framesHolding,
	holding,
	others,
	held,
	toolInBar,
	zoomLevel,
	layerRow,
	cameraOf,
	px,
	carried,
} from "./designFile.ts"

// A design file's page on a real board, in parts of its own so the parts run side by side
// (designFile.ts has what they share).
describe("a design file's page", () => {
	it("keeps drawing unavailable while opening and accepts a text once the canvas loads", async () => {
		const { state, wait, letGo } = holding()
		const { board, layer } = seeded(wait)
		state.on = true
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const drew = {
				_tag: "Drew",
				box: { x: 40, y: 40, width: 0, height: 0 },
				over: null,
			} as const
			yield* page.expect(Locator.text("Loading design…")).toExist()
			yield* page.expect(toolInBar("Add text")).toBeAbsent()
			yield* page.press("t")
			yield* page.expect(HtmlLocator.role("application", { name: "Canvas" })).toBeAbsent()
			assert.deepStrictEqual(others(board), [])
			yield* letGo
			yield* TestHost.settle
			yield* page.expect(toolInBar("Add text")).toHaveAttribute("aria-pressed", "true")
			yield* page.mounted(Track, drew)
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.label("Words")).toHaveValue("Text")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.include(
			others(board).map((each) => each.kind),
			"text",
		)
	})

	for (const [left, last] of [
		["left", []],
		["ended by Escape, then left,", ["Escape"]],
	] as const) {
		it(`keeps the words typed for a text ${left} for another before it was open`, async () => {
			const { state, wait, letGo } = holding()
			const { board, layer } = seeded(wait)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
				state.on = true
				yield* page.press("t")
				yield* page.press("t")
				for (const key of ["f", "i", "r", "s", "t", ...last]) {
					yield* page.mounted(Track, { _tag: "HeldKey", key })
				}
				yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
				yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: "title", content: "second" })
				yield* letGo
				yield* TestHost.settle
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			assert.deepStrictEqual(
				others(board).map((each) => each.content),
				["first"],
			)
			assert.strictEqual(read(board).find((each) => each.id === "title")?.content, "second")
		})
	}

	// SEEN in a browser: the words went in a second request while the one that makes the text was on
	// its way. The board took the second first, and refused it: there was no such text yet
	it("keeps the words of a text whose add reaches the board after them", async () => {
		const first = Deferred.makeUnsafe<void>()
		let held: "no" | "next" | "done" = "no"
		const { board, layer } = seeded(
			Effect.suspend(() => {
				if (held !== "next") {
					return Effect.void
				}
				held = "done"
				return Deferred.await(first)
			}),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			held = "next"
			yield* page.press("t")
			yield* page.press("t")
			yield* TestHost.settle
			const open = page.root.query(Locator.attr("contenteditable"))
			const fresh = open?._tag === "Element" ? (open.attrs["data-layer"] ?? "") : ""
			yield* page.mounted(TypeWords, { _tag: "TypedText", layer: fresh, content: "early" })
			yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: fresh, content: "early" })
			yield* TestHost.settle
			yield* Deferred.succeed(first, undefined)
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(
			others(board).map((each) => [each.kind, each.content]),
			[["text", "early"]],
		)
	})

	// SEEN building a page: with the text tool in hand a click near the edge of the card picked went to
	// the edge's handle. No text was added, and the words typed next were taken for tools' letters
	it("has no handles on the layer picked while a tool is in hand, and has them back after", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 0, y: 0, width: 320, height: 200 },
				lie: { width: 320, height: 200, turn: 0 },
			})
			const edge = Locator.attr("data-handle", "bottom")
			yield* page.expect(edge).toExist()
			for (const letter of ["t", "f", "r", "o", "p", "h", "c"]) {
				yield* page.press(letter)
				yield* page.expect(edge).toBeAbsent()
				yield* page.press("v")
				yield* page.expect(edge).toExist()
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("goes on saying what went wrong when an earlier change's answer comes after it", async () => {
		const { state, wait, letGo } = holding()
		const { board, layer } = seeded(wait)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
			state.on = true
			yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: "title", content: "Goodbye" })
			yield* page.mounted(Track, { _tag: "PastedPictures", pictures: [] })
			yield* page.expect(HtmlLocator.role("alert")).toExist()
			yield* letGo
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("alert")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(read(board).find((each) => each.id === "title")?.content, "Goodbye")
	})

	// SEEN in a browser: on a new design, Add frame and then at once Add text or Add rectangle,
	// before the board's answer to the frame was read, made three frames all named "Frame 1"
	describe("an add pressed while the board's answer to a frame just added is held back", () => {
		for (const [label, kind] of [
			["Add text", "text"],
			["Add rectangle", "frame"],
		] as const) {
			it(`puts what ${label} makes in the frame on its way, as it does once the frame is read`, async () => {
				const { state, wait, letGo } = holding()
				const { board, layer } = emptyDesign(wait)
				await Effect.gen(function* () {
					const page = yield* HtmlPlay.make(File, {})
					yield* page.expect(HtmlLocator.role("button", { name: "Page 1" })).toExist()
					state.on = true
					yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
					yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
					yield* page.click(HtmlLocator.role("button", { name: label }))
					// a tool is taken in hand, then pressed again to add it at once
					yield* page.click(HtmlLocator.role("button", { name: label }))
					assert.deepStrictEqual(read(board), [])
					// SEEN: nothing showed until the board answered. It is drawn at once
					yield* page.expect(HtmlLocator.role("button", { name: "Frame 1" })).toExist()
					yield* letGo
					yield* TestHost.settle
					yield* page.expect(HtmlLocator.role("button", { name: "Frame 1" })).toExist()
				}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
				assert.deepStrictEqual(framesHolding(board), [["Frame 1", [kind]]])
			})
		}

		it("counts a frame on its way: the next frame on the page is Frame 2", async () => {
			const { state, wait, letGo } = holding()
			const { board, layer } = emptyDesign(wait)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.expect(HtmlLocator.role("button", { name: "Page 1" })).toExist()
				state.on = true
				yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
				yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
				// nothing picked: the next frame is one more on the page
				yield* page.keydown(HtmlLocator.role("application", { name: "Canvas" }), "Escape", {
					code: "Escape",
				})
				yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
				yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
				yield* letGo
				yield* TestHost.settle
				yield* page.expect(HtmlLocator.role("button", { name: "Frame 2" })).toExist()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			assert.deepStrictEqual(framesHolding(board), [
				["Frame 1", []],
				["Frame 2", []],
			])
		})

		// a frame added with a frame picked goes in it, as it does once the first is read
		it("puts a second frame pressed at once in the first, as it does once the first is read", async () => {
			const { state, wait, letGo } = holding()
			const { board, layer } = emptyDesign(wait)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.expect(HtmlLocator.role("button", { name: "Page 1" })).toExist()
				state.on = true
				yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
				yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
				yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
				yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
				yield* letGo
				yield* TestHost.settle
				yield* page.expect(HtmlLocator.role("button", { name: "Frame 1" })).toExist()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			assert.deepStrictEqual(framesHolding(board), [["Frame 1", ["frame"]]])
		})

		// two people on one design add at the same point of it: each page names its frame anew,
		// so the board takes both and refuses neither as already there
		it("makes both frames when two pages add one at the same point of the design", async () => {
			const { state, wait, letGo } = holding()
			const { board, layer } = emptyDesign(wait)
			await Effect.gen(function* () {
				const one = yield* HtmlPlay.make(File, {})
				const two = yield* HtmlPlay.make(File, {})
				yield* one.expect(HtmlLocator.role("button", { name: "Page 1" })).toExist()
				yield* two.expect(HtmlLocator.role("button", { name: "Page 1" })).toExist()
				state.on = true
				yield* one.click(HtmlLocator.role("button", { name: "Add frame" }))
				yield* one.click(HtmlLocator.role("button", { name: "Add frame" }))
				yield* two.click(HtmlLocator.role("button", { name: "Add frame" }))
				yield* two.click(HtmlLocator.role("button", { name: "Add frame" }))
				yield* letGo
				yield* TestHost.settle
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			const frames = read(board).filter((each) => !each.deleted && each.parent === null)
			assert.deepStrictEqual(
				frames.map((each) => each.kind),
				["frame", "frame"],
			)
			assert.notStrictEqual(frames[0]?.id, frames[1]?.id)
		})

		it("names a new frame by a number no frame on the page has", () => {
			assert.strictEqual(frameName([]), "Frame 1")
			assert.strictEqual(frameName([{ name: "Card" }]), "Frame 2")
			// Frame 1 was taken away: the one left keeps its number, and the next does not repeat it
			assert.strictEqual(frameName([{ name: "Frame 2" }]), "Frame 3")
			assert.strictEqual(frameName([{ name: "Frame 3" }, { name: "Frame 2" }]), "Frame 4")
		})

		it("names the frame made around a shape Frame, then Frame 2 and on, the first free", () => {
			assert.strictEqual(wrapperName([]), "Frame")
			assert.strictEqual(wrapperName([{ name: "Rectangle" }]), "Frame")
			assert.strictEqual(wrapperName([{ name: "Frame" }]), "Frame 2")
			assert.strictEqual(wrapperName([{ name: "Frame" }, { name: "Frame 2" }]), "Frame 3")
			// Frame was taken away: it is the one free again
			assert.strictEqual(wrapperName([{ name: "Frame 2" }]), "Frame")
		})
	})

	it("makes a text, a rectangle or an ellipse on empty canvas in a frame of its own, and shows their tools with nothing picked", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			for (const label of ["Add text", "Add rectangle", "Add ellipse"]) {
				yield* page.expect(HtmlLocator.role("button", { name: label })).toExist()
			}
			// the text tool is taken in hand, then pressed again to add it at once
			yield* page.press("t")
			yield* page.press("t")
			yield* page.expect(HtmlLocator.label("Words")).toHaveValue("Text")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const live = read(board).filter((each) => !each.deleted)
		const made = live.find((each) => each.kind === "text" && each.content === "Text")
		const around = live.find((each) => each.id === made?.parent)
		assert.strictEqual(around?.parent, null)
		assert.strictEqual(around?.kind, "frame")
		assert.strictEqual(around?.styles["width"], "fit-content")
		// SEEN: a rectangle drawn on empty canvas made a frame and a rectangle both named Rectangle
		assert.strictEqual(around?.name, "Frame")
		assert.notStrictEqual(made?.name, around?.name)
	})

	it("says which frame a new layer goes in", () => {
		const screen = held("screen", "frame", null)
		const stack = held("stack", "frame", "screen", { display: "flex" })
		const shape = held("shape", "frame", "screen", { width: "120px" })
		const group = held("group", "frame", "screen")
		const inGroup = held("in", "text", "group")
		const words = held("words", "text", "screen")
		const all = [screen, stack, shape, group, inGroup, words]
		assert.strictEqual(holderFor(all, undefined), undefined)
		// a frame on the page, one that lays out, one with something in it: inside it
		assert.strictEqual(holderFor(all, screen), "screen")
		assert.strictEqual(holderFor(all, stack), "stack")
		assert.strictEqual(holderFor(all, group), "group")
		// a bare shape, a text: beside it
		assert.strictEqual(holderFor(all, shape), "screen")
		assert.strictEqual(holderFor(all, words), "screen")
	})

	it("shows what someone else added when the workspace nudges it, before any pulse", async () => {
		const { board, layer, nudge } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Card" })).toExist()
			board.designs.edit(
				"f",
				0,
				[
					{
						id: "o9",
						_tag: "AddLayer",
						layer: "badge",
						kind: "frame",
						home: { parent: "card" },
						place: "p",
						name: "Badge by Cy",
					},
				],
				person("cy@example.com", 60_000),
			)
			// a nudge for another design reads nothing here
			yield* nudge("other")
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("button", { name: "Badge by Cy" })).toBeAbsent()
			// no pulse and no time passing: the nudge alone brings it
			yield* nudge("f")
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("button", { name: "Badge by Cy" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("looks further with the arrows while nothing is picked, and zooms where it is clicked with Z", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const arrow = { key: "ArrowRight", code: "ArrowRight", mod: false, alt: false }
			const looks = () =>
				cameraOf(String(page.root.get(Locator.attr("data-plane", "")).attrs?.["style"]))
			const was = looks()
			yield* page.mounted(Track, { _tag: "PressedStageKey", ...arrow, shift: false })
			const moved = looks()
			yield* page.mounted(Track, { _tag: "PressedStageKey", ...arrow, shift: true })
			const further = looks()
			assert.isAbove(moved.x - was.x, 0)
			assert.isAbove(further.x - moved.x, moved.x - was.x)
			yield* page.mounted(Track, { _tag: "ZoomedAt", x: 100, y: 50, out: false })
			const zoomed = looks()
			assert.isAbove(zoomed.zoom, further.zoom)
			// the point clicked stays under the pointer
			assert.closeTo(100 / zoomed.zoom + zoomed.x, 100 / further.zoom + further.x, 1e-6)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps the hand until another tool is picked or Escape puts it down", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			const hand = toolInBar("Pan")
			yield* page.click(hand)
			yield* page.expect(hand).toHaveAttribute("aria-pressed", "true")
			yield* page.expect(canvas).toHaveAttribute("data-panning", "")
			yield* page.click(toolInBar("Add frame"))
			yield* page.expect(hand).toHaveAttribute("aria-pressed", "false")
			yield* page.click(hand)
			yield* page.mounted(Track, {
				_tag: "PressedStageKey",
				key: "Escape",
				code: "Escape",
				mod: false,
				shift: false,
				alt: false,
			})
			yield* page.expect(hand).toHaveAttribute("aria-pressed", "false")
			yield* page.expect(toolInBar("Move")).toHaveAttribute("aria-pressed", "true")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: the bar and the header drew some of their buttons only with a layer picked, so the
	// rest slid sideways under the pointer and a click meant for one tool landed on another
	it("keeps every tool and header action in its place, off while it does not apply", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const copy = HtmlLocator.role("button", { name: "Copy HTML" })
			// nothing picked: there, and off
			yield* page.expect(copy).toBeDisabled()
			// a picture goes on empty canvas in a frame of its own, as a shape does
			yield* page.expect(HtmlLocator.label("Add a picture")).toBeDisabled(false)
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			// picked: it answers
			yield* page.expect(copy).toBeDisabled(false)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN by a new person: a frame on the canvas was picked by a drag and did not move, and what
	// was added on empty canvas appeared at the far top left
	it("carries a frame on the canvas to where it is let go, and says nothing of stacking", async () => {
		const { board, layer } = seeded()
		const card = () => read(board).find((each) => each.id === "card")?.styles
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			for (const phase of ["start", "move", "end"] as const) {
				yield* page.mounted(Track, {
					_tag: "MovedLayer",
					layer: "card",
					phase,
					dx: 80,
					dy: 60,
					from: { x: 0, y: 0 },
				})
			}
			yield* TestHost.settle
			assert.deepStrictEqual([card()?.["left"], card()?.["top"]], ["80px", "60px"])
			yield* page.expect(Locator.text("This frame stacks its layers")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("carries a copy with alt: the frame stays, with one undo for the copy and what is in it", async () => {
		const { board, layer } = seeded()
		const frames = () => read(board).filter((each) => each.name === "Card")
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		const before = read(board).length
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const drawn = Locator.inside(canvas, Locator.text("Hello there"))
			yield* page.mounted(Track, carried("start", true))
			// drawn as it is carried, beside the one that stays
			yield* page.expect(drawn).toHaveCount(2)
			// alt let go on the way: the frame itself is carried again
			yield* page.mounted(Track, carried("move", false))
			yield* page.expect(drawn).toHaveCount(1)
			yield* page.mounted(Track, carried("end", true))
			assert.deepStrictEqual(
				frames().map((each) => [each.styles["left"], each.styles["top"]]),
				[
					[undefined, undefined],
					["80px", "60px"],
				],
			)
			const copy = frames().find((each) => each.id !== "card")
			yield* page.expect(canvas).toHaveAttribute("data-selected", copy?.id ?? "")
			assert.strictEqual(
				read(board).find((each) => each.parent === copy?.id && each.kind === "text")?.content,
				"Hello there",
			)
			yield* page.press("z", { code: "KeyZ", meta: true })
			assert.strictEqual(read(board).filter((each) => !each.deleted).length, before)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("puts a copy where a layer laid out by its frame is let go with alt, and keeps it where it is", async () => {
		const { board, layer } = seeded()
		const texts = () => read(board).filter((each) => each.content === "Hello there")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, {
				_tag: "DroppedLayer",
				layer: "title",
				over: "title",
				where: "before",
				copy: true,
			})
			yield* TestHost.settle
			assert.deepStrictEqual(
				texts().map((each) => each.parent),
				["card", "card"],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN by a new person: the rectangle tool made a rectangle at once, not where or as large as
	// they dragged
	it("draws a shape where and as large as it is dragged, and adds it at a click", async () => {
		const { board, layer } = seeded()
		// the frame made around each is named after it, and stands on the page
		const shapes = () =>
			read(board).filter((each) => each.name === "Rectangle" && each.parent !== null)
		const holder = (shape: { parent: string | null } | undefined) =>
			read(board).find((each) => each.id === shape?.parent)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 800, all: null })
			const hint = Locator.text("Drag on the canvas to draw it")
			// the tool is taken in hand: nothing is made yet
			yield* page.click(HtmlLocator.role("button", { name: "Add rectangle" }))
			yield* page.expect(hint).toExist()
			assert.lengthOf(shapes(), 0)
			// dragged from 500,300 to 700,450 on empty canvas
			const box = { x: 500, y: 300, width: 200, height: 150 }
			yield* page.mounted(Track, { _tag: "Marquee", box })
			yield* page.mounted(Track, { _tag: "Marquee", box: null })
			yield* page.mounted(Track, { _tag: "Drew", box, over: null })
			const [first] = shapes()
			assert.deepStrictEqual([first?.styles["width"], first?.styles["height"]], ["200px", "150px"])
			// and the tool is put down
			yield* page.expect(hint).toBeAbsent()
			// a click 300 to the right: its starting size, around the click
			yield* page.click(HtmlLocator.role("button", { name: "Add rectangle" }))
			yield* page.mounted(Track, {
				_tag: "Drew",
				box: { x: 800, y: 300, width: 0, height: 0 },
				over: null,
			})
			yield* TestHost.settle
			const second = shapes().find((each) => each.id !== first?.id)
			assert.deepStrictEqual(
				[second?.styles["width"], second?.styles["height"]],
				["120px", "120px"],
			)
			// each where it was put: the first's corner at the press, the second's middle at the click
			const one = holder(first)?.styles
			const two = holder(second)?.styles
			assert.strictEqual(px(two?.["left"]) + 60 - px(one?.["left"]), 300)
			assert.strictEqual(px(two?.["top"]) + 60 - px(one?.["top"]), 0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN (KIR-831) with a scripted pointer: a rectangle drawn the instant after a frame, while the
	// frame was still being kept, was taken for one drawn on empty canvas and got a stacking frame of
	// its own, which replaced the frame. Drawn inside a frame that is on its way, it goes in it
	it("draws a rectangle into a frame whose making is still on its way", async () => {
		const { state, wait, letGo } = holding()
		const { board, layer } = seeded(wait)
		const made = () =>
			read(board).filter((each) => !each.deleted && each.id !== "card" && each.id !== "title")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 800, all: null })
			// from here on the board keeps nothing until it is let go
			state.on = true
			yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
			yield* page.mounted(Track, {
				_tag: "Drew",
				box: { x: 500, y: 300, width: 300, height: 200 },
				over: null,
			})
			// the pointer finds nothing under it: the frame is not drawn yet
			yield* page.click(HtmlLocator.role("button", { name: "Add rectangle" }))
			yield* page.mounted(Track, {
				_tag: "Drew",
				box: { x: 540, y: 340, width: 100, height: 80 },
				over: null,
			})
			yield* letGo
			yield* TestHost.settle
			const frames = made().filter((each) => each.kind === "frame" && each.name !== "Rectangle")
			const [rectangle] = made().filter((each) => each.name === "Rectangle")
			// one frame holds the rectangle, and it is the one that was dragged out, not a wrapper
			assert.lengthOf(frames, 1)
			assert.strictEqual(rectangle?.parent, frames[0]?.id)
			assert.strictEqual(frames[0]?.styles["width"], "300px")
			assert.notStrictEqual(frames[0]?.styles["display"], "flex")
			// where it was drawn in the frame: 40 from its corner each way, placed by its offsets
			assert.deepStrictEqual(
				[rectangle?.styles["position"], rectangle?.styles["left"], rectangle?.styles["top"]],
				["absolute", "40px", "40px"],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN by a new person: the text tool made its text at once, elsewhere; their click to put it
	// where they wanted took its caret, and the words they typed then worked the tools' keys
	it("puts a text where it is clicked, open to be written in, and as wide as it is dragged", async () => {
		const { board, layer } = seeded()
		const texts = () =>
			read(board).filter((each) => each.kind === "text" && each.id !== "title" && !each.deleted)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 800, all: null })
			const before = texts().length
			// the tool is taken in hand: nothing is made yet, and it says how to put it down
			yield* page.click(HtmlLocator.role("button", { name: "Add text" }))
			yield* page.expect(Locator.text("Click where the text goes", { exact: false })).toExist()
			assert.lengthOf(texts(), before)
			// a click: the text is made there, and is the one being typed in
			yield* page.mounted(Track, {
				_tag: "Drew",
				box: { x: 500, y: 300, width: 0, height: 0 },
				over: null,
			})
			yield* TestHost.settle
			const made = texts().find((each) => each.content === "Text")
			assert.isDefined(made)
			yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: made?.id ?? "", content: "Text" })
			// dragged 240 wide: as wide as that, its height its words'
			yield* page.click(HtmlLocator.role("button", { name: "Add text" }))
			yield* page.mounted(Track, {
				_tag: "Drew",
				box: { x: 500, y: 500, width: 240, height: 40 },
				over: null,
			})
			yield* TestHost.settle
			const wide = texts().find((each) => each.styles["width"] === "240px")
			assert.isDefined(wide)
			assert.isUndefined(wide?.styles["height"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN (KIR-637): a text made with a click was a box 48 px wide, and "Check words here" wrapped
	// to three lines. A click, even one that wandered a few pixels, is a box that grows with its
	// words on one line; a box dragged out keeps its width and wraps
	it("makes a text clicked as wide as its words, and a text dragged as wide as it was dragged", async () => {
		const { board, layer } = seeded()
		const texts = () =>
			read(board).filter((each) => each.kind === "text" && each.id !== "title" && !each.deleted)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 800, all: null })
			const before = texts().length
			// a plain click, and one that wandered a few pixels: both grow with their words
			for (const [y, wobble] of [
				[300, 0],
				[360, 9],
			] as const) {
				yield* page.click(HtmlLocator.role("button", { name: "Add text" }))
				yield* page.mounted(Track, {
					_tag: "Drew",
					box: { x: 500, y, width: wobble, height: wobble },
					over: null,
				})
				yield* TestHost.settle
			}
			const clicked = texts().slice(before)
			assert.lengthOf(clicked, 2)
			for (const text of clicked) {
				assert.strictEqual(text.styles["width"], "max-content")
			}
			// dragged out 240 wide: that width, which wraps its words
			yield* page.click(HtmlLocator.role("button", { name: "Add text" }))
			yield* page.mounted(Track, {
				_tag: "Drew",
				box: { x: 500, y: 500, width: 240, height: 30 },
				over: null,
			})
			yield* TestHost.settle
			const dragged = texts().find((each) => each.styles["width"] === "240px")
			assert.isDefined(dragged)
			assert.notStrictEqual(dragged?.styles["white-space"], "nowrap")
			// a drag as wide as a word is still a box of its own: its height is its words'
			yield* page.click(HtmlLocator.role("button", { name: "Add text" }))
			yield* page.mounted(Track, {
				_tag: "Drew",
				box: { x: 500, y: 560, width: 60, height: 0 },
				over: null,
			})
			yield* TestHost.settle
			assert.isDefined(texts().find((each) => each.styles["width"] === "60px"))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN by a new person: a shape dragged out over a frame joined the end of its stack
	it("places a shape drawn over a frame where it was dragged, inside that frame", async () => {
		const { board, layer } = seeded()
		const find = (id: string) => read(board).find((each) => each.id === id)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Add rectangle" }))
			// the card starts at 100,100 on the stage; dragged from 140,160, 80 wide and 50 high
			yield* page.mounted(Track, {
				_tag: "Drew",
				box: { x: 140, y: 160, width: 80, height: 50 },
				over: "card",
				homes: [{ layer: "card", x: 100, y: 100 }],
			})
			yield* TestHost.settle
			const made = read(board).find((each) => each.name === "Rectangle")
			assert.strictEqual(made?.parent, "card")
			assert.deepStrictEqual(
				[
					made?.styles["position"],
					made?.styles["left"],
					made?.styles["top"],
					made?.styles["width"],
					made?.styles["height"],
				],
				["absolute", "40px", "60px", "80px", "50px"],
			)
			// the frame is the origin of those offsets, and nothing is said of stacking
			assert.strictEqual(find("card")?.styles["position"], "relative")
			yield* page.expect(Locator.text("This frame stacks its layers")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("puts a shape drawn over a frame that lays its layers out into its flow, where it was drawn", async () => {
		const { board, layer } = seeded()
		const made = () => read(board).find((each) => each.name === "Rectangle")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Add rectangle" }))
			yield* page.mounted(Track, {
				_tag: "Drew",
				box: { x: 140, y: 100, width: 80, height: 50 },
				over: "card",
				homes: [{ layer: "card", x: 100, y: 100, slot: { beside: "title", where: "before" } }],
			})
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const styles = made()?.styles ?? {}
		assert.strictEqual(made()?.parent, "card")
		assert.deepStrictEqual([styles["width"], styles["height"]], ["80px", "50px"])
		assert.deepStrictEqual([styles["position"], styles["left"]], [undefined, undefined])
		const title = read(board).find((each) => each.id === "title")
		assert.isTrue((made()?.place ?? "") < (title?.place ?? ""))
	})

	it("puts a layer carried into another frame in it: at a place of its own, or in its flow", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o-other",
					_tag: "AddLayer",
					layer: "other",
					kind: "frame",
					home: { page: FIRST_PAGE },
					place: "z",
					name: "Other",
					styles: { display: "flex" },
				},
			],
			person(BEA, 9),
		)
		const find = (id: string) => read(board).find((each) => each.id === id)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Hello there"))
			const spot = { layer: "title", left: 12, top: 8, width: 90, height: 20 }
			yield* page.mounted(Track, {
				_tag: "Freed",
				frame: "other",
				spot: { ...spot, wide: false, tall: false, slot: null },
			})
			yield* TestHost.settle
			assert.strictEqual(find("title")?.parent, "other")
			assert.deepInclude(find("title")?.styles, { position: "absolute", left: "12px", top: "8px" })
			assert.strictEqual(find("other")?.styles["position"], "relative")
			yield* page.mounted(Track, {
				_tag: "MovedLayer",
				layer: "title",
				phase: "end",
				dx: -200,
				dy: 0,
				from: { x: 12, y: 8 },
				into: { frame: "card", dx: 300, dy: 0, slot: { beside: null, where: "after" } },
			})
			yield* TestHost.settle
			assert.strictEqual(find("title")?.parent, "card")
			assert.isUndefined(find("title")?.styles["position"])
			assert.isUndefined(find("title")?.styles["left"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("combines two shapes into one drawing with shift alt U, and one undo brings them back", async () => {
		const { board, layer } = seeded()
		const box = (id: string, place: string, left: number) => ({
			id: `o-${id}`,
			_tag: "AddLayer" as const,
			layer: id,
			kind: "frame",
			home: { parent: "card" },
			place,
			name: id,
			styles: {
				position: "absolute",
				left: `${left}px`,
				top: "0px",
				width: "40px",
				height: "40px",
				"background-color": "#ff0000",
			},
		})
		board.designs.edit("f", 0, [box("one", "x", 0), box("two", "y", 20)], person(BEA, 9))
		const live = () => read(board).filter((each) => !each.deleted)
		const spot = (id: string, left: number) => ({
			layer: id,
			left,
			top: 0,
			width: 40,
			height: 40,
			wide: false,
			tall: false,
			slot: null,
		})
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "PressedLayer", layer: "one", shift: false })
			yield* page.mounted(Track, { _tag: "PressedLayer", layer: "two", shift: true })
			yield* page.mounted(Track, {
				_tag: "MeasuredSpots",
				spots: [spot("one", 0), spot("two", 20)],
			})
			yield* page.keydown(canvas, "Û", { code: "KeyU", shift: true, alt: true })
			yield* TestHost.settle
			const union = live().find((each) => each.name === "Union")
			assert.strictEqual(union?.kind, "vector")
			assert.strictEqual(union?.parent, "card")
			assert.deepInclude(union?.styles, { left: "0px", top: "0px", width: "60px", height: "40px" })
			assert.isUndefined(live().find((each) => each.id === "one" || each.id === "two"))
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* TestHost.settle
			assert.isUndefined(live().find((each) => each.name === "Union"))
			assert.deepStrictEqual(
				live()
					.filter((each) => each.id === "one" || each.id === "two")
					.map((each) => each.id)
					.toSorted(),
				["one", "two"],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("moves a layer in its frame's flow a place earlier with an arrow", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o-second",
					_tag: "AddLayer",
					layer: "second",
					kind: "text",
					home: { parent: "card" },
					place: "z",
					content: "Second",
				},
			],
			person(BEA, 9),
		)
		const place = (id: string) => read(board).find((each) => each.id === id)?.place ?? ""
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Second"))
			assert.isTrue(place("second") > place("title"))
			yield* page.keydown(HtmlLocator.role("application", { name: "Canvas" }), "ArrowUp", {
				code: "ArrowUp",
			})
			yield* TestHost.settle
			assert.isTrue(place("second") < place("title"))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("takes a layer out of its frame's flow where it is with alt and P, and puts it back", async () => {
		const { board, layer } = seeded()
		const title = () => read(board).find((each) => each.id === "title")
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		const was = title()
		const spot = { layer: "title", left: 16, top: 24, width: 358, height: 22, tall: false }
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Hello there"))
			yield* page
				.expect(HtmlLocator.label("Absolute position"))
				.toHaveAttribute("aria-checked", "false")
			yield* page.mounted(Track, {
				_tag: "MeasuredSpots",
				spots: [{ ...spot, wide: true, slot: { beside: null, where: "after" } }],
			})
			yield* page.keydown(canvas, "π", { code: "KeyP", alt: true })
			// its frame gave it its width, so it keeps that as its own
			assert.deepInclude(title()?.styles, {
				position: "absolute",
				left: "16px",
				top: "24px",
				width: "358px",
			})
			assert.isUndefined(title()?.styles["height"])
			assert.strictEqual(
				read(board).find((each) => each.id === "card")?.styles["position"],
				"relative",
			)
			// its row says so
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("region", { name: "Layers" }),
						HtmlLocator.role("img", { name: "Absolute position" }),
					),
				)
				.toExist()
			yield* page.keydown(canvas, "π", { code: "KeyP", alt: true })
			assert.isUndefined(title()?.styles["position"])
			assert.isUndefined(title()?.styles["left"])
			assert.strictEqual(title()?.parent, was?.parent)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: the text tool pressed twice made two texts
	it("makes one text when the text tool is pressed twice", async () => {
		const { board, layer } = seeded()
		const texts = () => read(board).filter((each) => each.kind === "text").length
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const before = texts()
			yield* page.click(HtmlLocator.role("button", { name: "Add text" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add text" }))
			assert.strictEqual(texts(), before + 1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("adds nothing when a shape being dragged out is given up, and Escape puts the tool down", async () => {
		const { board, layer } = seeded()
		const count = () => read(board).length
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const hint = Locator.text("Drag on the canvas to draw it")
			const before = count()
			yield* page.click(HtmlLocator.role("button", { name: "Add ellipse" }))
			yield* page.mounted(Track, {
				_tag: "Marquee",
				box: { x: 500, y: 300, width: 200, height: 150 },
			})
			// Escape while dragging: the stage gives the box up and says nothing was drawn
			yield* page.mounted(Track, { _tag: "Marquee", box: null })
			assert.strictEqual(count(), before)
			// the tool is still in hand; Escape again puts it down
			yield* page.expect(hint).toExist()
			yield* page.mounted(Track, {
				_tag: "PressedStageKey",
				key: "Escape",
				code: "Escape",
				mod: false,
				shift: false,
				alt: false,
			})
			yield* page.expect(hint).toBeAbsent()
			assert.strictEqual(count(), before)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("puts what is added on empty canvas in the middle of what the stage shows", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 800, all: null })
			yield* page.click(HtmlLocator.role("button", { name: "Add rectangle" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add rectangle" }))
			const around = read(board).find((each) => each.kind === "frame" && each.id !== "card")
			assert.isDefined(around)
			assert.match(around?.styles["left"] ?? "", /^-?\d+px$/)
			assert.match(around?.styles["top"] ?? "", /^-?\d+px$/)
			// the rectangle is in it
			assert.isDefined(read(board).find((each) => each.parent === around?.id))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN, KIR-248: a new frame is a phone's size, 844 tall: on a stage that shows less, its foot
	// ran under the toolbar. It is brought in whole; one that fits keeps the view at 100%
	it("brings a new frame taller than the stage into view, and leaves one that fits", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 800, all: null })
			yield* page.expect(zoomLevel("100%")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
			yield* page.expect(zoomLevel("100%")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 1400, all: null })
			yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
			yield* page.expect(zoomLevel("100%")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: a layer added to a frame went to the end of its stack, and nothing said why
	it("says how a layer is placed freely when one is added to a frame", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const hint = Locator.text("This frame stacks its layers")
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.expect(hint).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Add rectangle" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add rectangle" }))
			yield* page.expect(hint).toExist()
			// said once a visit: the next press puts it away, and the next add does not say it again
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.expect(hint).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Add ellipse" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add ellipse" }))
			yield* page.expect(hint).toBeAbsent()
			// a carry that goes nowhere still says why, every time
			yield* page.mounted(Track, { _tag: "LetGo", layer: "title", over: null, where: "inside" })
			yield* page.expect(hint).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// What a stranger cannot guess: said on the screen where it happens.
	it("says how a layer is placed freely when one carried in a stacking frame goes nowhere", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const hint = Locator.text("This frame stacks its layers")
			// let go over another layer: it moves, and nothing is said
			yield* page.mounted(Track, { _tag: "LetGo", layer: "title", over: "card", where: "before" })
			yield* page.expect(hint).toBeAbsent()
			// let go over nothing: it stays, and the page says why
			yield* page.mounted(Track, { _tag: "LetGo", layer: "title", over: null, where: "inside" })
			yield* page.expect(hint).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says what the pen's keys do while the pen is up", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const start = Locator.text("Click to start a path", { exact: false })
			yield* page.expect(start).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Pen" }))
			yield* page.expect(start).toExist()
			const frame = { id: "card", left: 0, top: 0, borderLeft: 0, borderTop: 0 }
			yield* page.mounted(PenTrack, { _tag: "PenPressed", x: 10, y: 10, frame })
			yield* page.expect(Locator.text("Enter keeps the path")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Pen" }))
			yield* page.expect(Locator.text("Enter keeps the path")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows a text's words in its field, and what a nameless layer goes by", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.expect(HtmlLocator.label("Words")).toHaveValue("Hello there")
			yield* page.expect(HtmlLocator.label("Name")).toHaveAttribute("placeholder", "Hello there")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// Escape, or a touch the browser took for a scroll: nothing of the carry is kept.
	it("pins a badge to its frame's right and bottom where it is, and moves it by those", async () => {
		const { layer, board } = world((made) => {
			made.docs.create({ id: "f", kind: "design", title: "Home screen" }, person(BEA, 2), "k1")
			made.designs.edit(
				"f",
				0,
				[
					{
						id: "o1",
						_tag: "AddLayer",
						layer: "card",
						kind: "frame",
						home: { page: FIRST_PAGE },
						place: "i",
						name: "Card",
						styles: { position: "relative", width: "200px", height: "100px" },
					},
					{
						id: "o2",
						_tag: "AddLayer",
						layer: "badge",
						kind: "frame",
						home: { parent: "card" },
						place: "i",
						name: "Badge",
						styles: { position: "absolute", left: "150px", top: "10px", width: "40px" },
					},
				],
				person(BEA, 4),
			)
		})
		const badge = () => read(board).find((each) => each.id === "badge")?.styles ?? {}
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		const spot = { layer: "badge", width: 40, height: 20, wide: false, tall: false, slot: null }
		const room = { width: 200, height: 100 }
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Badge"))
			yield* page.mounted(Track, {
				_tag: "MeasuredSpots",
				spots: [{ ...spot, left: 150, top: 10, room }],
			})
			yield* page.change(HtmlLocator.label("Horizontal constraint"), "end")
			assert.deepInclude(badge(), { right: "10px", width: "40px", top: "10px" })
			assert.isUndefined(badge()["left"])
			yield* page.expect(HtmlLocator.label("Right", { exact: true })).toHaveValue("10")
			// the arrows and a carry move it by the edge it keeps to
			yield* page.keydown(canvas, "ArrowLeft", { code: "ArrowLeft" })
			assert.strictEqual(badge()["right"], "11px")
			const carried = { _tag: "MovedLayer", layer: "badge", dy: 5 } as const
			const from = { x: 149, y: 10 }
			yield* page.mounted(Track, { ...carried, phase: "start", dx: 0, from })
			yield* page.mounted(Track, { ...carried, phase: "end", dx: -20, from })
			assert.deepInclude(badge(), { right: "31px", top: "15px" })
			assert.isUndefined(badge()["left"])
			// and in the middle, down
			yield* page.mounted(Track, {
				_tag: "MeasuredSpots",
				spots: [{ ...spot, left: 129, top: 15, room }],
			})
			yield* page.change(HtmlLocator.label("Vertical constraint"), "center")
			assert.deepInclude(badge(), { top: "calc(50% - 25px)", translate: "0 -50%" })
			yield* page.change(HtmlLocator.label("Down from the center"), "4")
			assert.strictEqual(badge()["top"], "calc(50% + 4px)")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("drags a flex frame's padding on the canvas, shown to the others as it goes and undone at once", async () => {
		const { layer, board, sent } = world((made) => {
			made.docs.create({ id: "f", kind: "design", title: "Home screen" }, person(BEA, 2), "k1")
			made.designs.edit(
				"f",
				0,
				[
					{
						id: "o1",
						_tag: "AddLayer",
						layer: "card",
						kind: "frame",
						home: { page: FIRST_PAGE },
						place: "i",
						name: "Card",
						styles: { display: "flex", width: "200px", height: "100px" },
					},
				],
				person(BEA, 4),
			)
		})
		const card = () => read(board).find((each) => each.id === "card")?.styles ?? {}
		const gesture = () => JSON.stringify(sent.at(-1)?.at)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Card"))
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 0, y: 0, width: 200, height: 100 },
				lie: { width: 200, height: 100, turn: 0 },
			})
			yield* page.mounted(Track, {
				_tag: "MeasuredSpots",
				spots: [],
				held: {
					frame: "card",
					width: 200,
					height: 100,
					inner: { width: 200, height: 100 },
					spots: [],
				},
			})
			const pulled = { _tag: "Pulled", spacing: "left", dy: 0, alt: true, shift: false } as const
			yield* page.mounted(SPACING_PULLS.left, { ...pulled, phase: "start", dx: 0 })
			yield* page.mounted(SPACING_PULLS.left, { ...pulled, phase: "move", dx: 24 })
			yield* page.expect(Locator.text("Left padding 24")).toExist()
			assert.include(gesture(), "24px")
			// nothing is kept until it is let go
			assert.isUndefined(card()["padding-left"])
			yield* page.mounted(SPACING_PULLS.left, { ...pulled, phase: "end", dx: 32 })
			assert.deepInclude(card(), { "padding-left": "32px", "padding-right": "32px" })
			yield* page.expect(Locator.text("Left padding 32")).toBeAbsent()
			yield* page.press("z", { code: "KeyZ", meta: true })
			assert.isUndefined(card()["padding-left"])
			assert.isUndefined(card()["padding-right"])
			// one given up keeps nothing
			yield* page.mounted(SPACING_PULLS.left, { ...pulled, phase: "start", dx: 0 })
			yield* page.mounted(SPACING_PULLS.left, { ...pulled, phase: "move", dx: 24 })
			yield* page.mounted(SPACING_PULLS.left, { _tag: "GaveUp" })
			assert.isUndefined(card()["padding-left"])
			assert.notInclude(gesture(), "24px")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps nothing of a carry or a resize that was given up, and tells the others so", async () => {
		const { layer, board, sent } = world((made) => {
			made.docs.create({ id: "f", kind: "design", title: "Home screen" }, person(BEA, 2), "k1")
			made.designs.edit(
				"f",
				0,
				[
					{
						id: "o1",
						_tag: "AddLayer",
						layer: "card",
						kind: "frame",
						home: { page: FIRST_PAGE },
						place: "i",
						name: "Card",
					},
					{
						id: "o2",
						_tag: "AddLayer",
						layer: "badge",
						kind: "frame",
						home: { parent: "card" },
						place: "i",
						name: "Badge",
						styles: { position: "absolute", left: "10px", top: "10px", width: "40px" },
					},
				],
				person(BEA, 4),
			)
		})
		const badge = () => read(board).find((each) => each.id === "badge")?.styles
		const gesture = () => JSON.stringify(sent.at(-1)?.at)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Badge" }))
			const from = { x: 10, y: 10 }
			for (const phase of ["start", "move"] as const) {
				yield* page.mounted(Track, {
					_tag: "MovedLayer",
					layer: "badge",
					phase,
					dx: 80,
					dy: 60,
					from,
				})
			}
			// the others are shown it where it is carried
			assert.include(gesture(), "90px")
			yield* page.mounted(Track, { _tag: "GaveUp" })
			// and then that it is not carried at all; the board holds what it held
			assert.notInclude(gesture(), "90px")
			assert.deepStrictEqual(badge(), {
				position: "absolute",
				left: "10px",
				top: "10px",
				width: "40px",
			})
			// a side pulled and given up: this page too draws it as the board has it
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 10, y: 10, width: 40, height: 20 },
				lie: { width: 40, height: 20, turn: 0 },
			})
			for (const phase of ["start", "move"] as const) {
				yield* page.mounted(Track, { _tag: "DraggedHandle", edge: "right", phase, dx: 60, dy: 0 })
			}
			assert.include(gesture(), "100px")
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("region", { name: "Layout" }),
						HtmlLocator.label("Width"),
					),
				)
				.toHaveValue("100")
			yield* page.mounted(Track, { _tag: "GaveUp" })
			assert.notInclude(gesture(), "100px")
			assert.strictEqual(badge()?.["width"], "40px")
			// let go after that, the handle says nothing more: there is no resize left to end
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("region", { name: "Layout" }),
						HtmlLocator.label("Width"),
					),
				)
				.toHaveValue("40")
			// turned by its handle and given up: the same
			for (const phase of ["start", "move"] as const) {
				yield* page.mounted(Track, { _tag: "Turned", phase, dx: 40, dy: 40, shift: false })
			}
			assert.include(gesture(), "rotate")
			yield* page.mounted(Track, { _tag: "GaveUp" })
			assert.notInclude(gesture(), "rotate")
			assert.isUndefined(badge()?.["rotate"])
			// the same carry let go is kept: the giving up, not the carry, is what kept nothing
			for (const phase of ["start", "move", "end"] as const) {
				yield* page.mounted(Track, {
					_tag: "MovedLayer",
					layer: "badge",
					phase,
					dx: 80,
					dy: 60,
					from,
				})
			}
			yield* TestHost.settle
			assert.strictEqual(badge()?.["left"], "90px")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

it("waits for the populated canvas before showing layer and component instructions", async () => {
	const ready = Deferred.makeUnsafe<void>()
	const { layer } = seeded(Deferred.await(ready))
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(File, {})
		yield* page.expect(Locator.text("Loading design…")).toExist()
		yield* page.expect(Locator.text("No layers on this page.")).toBeAbsent()
		yield* page
			.expect(Locator.text("No components yet. Make one from a frame (⌥⌘K), or ask your agent."))
			.toBeAbsent()
		yield* Deferred.succeed(ready, undefined)
		yield* page.expect(HtmlLocator.role("button", { name: "Hello there" })).toExist()
		yield* page.expect(Locator.text("Loading design…")).toBeAbsent()
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
})
