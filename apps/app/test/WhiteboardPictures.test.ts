import { person } from "@kira/board/Values"
import { Deferred, Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, describe, it, vi } from "vitest"
import { fileSrc } from "../src/doc/Pictures.ts"
import { AttachFiles } from "../src/Kira.ts"
import { NowProvider } from "../src/Now.ts"
import { Track } from "../src/ui/uicontext/components/canvas/Viewport.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { BoardMessage } from "../src/whiteboard/BoardMessages.ts"
import { PHONE_PICTURE_HINT, PICTURE_HINT, Welcome } from "../src/whiteboard/Welcome.ts"
import { WhiteboardSaver } from "../src/whiteboard/Saver.ts"
import { WhiteboardPage } from "../src/whiteboard/WhiteboardPage.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Pictures on a whiteboard, on its page over a real board: one pasted from the clipboard lands in
// the middle of the view, one dropped lands where it was dropped, each at most a third of the view
// and its own shape, kept with the whiteboard and drawn from where it is kept. It is a shape like
// any other: picked, sized by its corner (keeping its shape), undone and done again, and read
// back by a second window.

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
								WhiteboardSaver(h, {
									key: "saver",
									open: "w",
									children: WhiteboardPage(h, { key: "page", props: { id: "w" } }),
								}),
							],
						}),
				}),
		}),
})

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
					],
				},
			],
			person(BEA, 3),
			"k2",
		)
	})

/** The file each picture is kept as: the browser's copy goes up and comes back as this. */
const KEPT = "file_0123456789abcdef0123456789abcdef"

/** Keeping a file with the whiteboard answers where it is kept, as the server does. */
const keeps = AttachFiles.toLayer(
	Effect.succeed(({ files }) =>
		Effect.succeed(files.map((file) => ({ id: KEPT, name: file.name, type: file.type }))),
	),
)

/** The view the canvas measures: 1200 by 900 at zoom 1, the board's origin at its corner. */
const VIEW = { w: 1200, h: 900 }

/** A picture 2400 by 1200 from the clipboard (`at` false) or dropped at a point of the view. */
const picture = (at: { readonly x: number; readonly y: number } | null) => ({
	_tag: "DroppedImage" as const,
	name: "photo.png",
	src: "blob:photo",
	w: 2400,
	h: 1200,
	x: at?.x ?? 0,
	y: at?.y ?? 0,
	at: at !== null,
	index: 0,
	preview: { size: 2048, type: "image/png" },
})

/** The pictures the board holds. */
/** A kept number, or NaN when what is kept is not one. */
const numberOf = (value: unknown) => (typeof value === "number" ? value : Number.NaN)

const picturesOn = (board: ReturnType<typeof seeded>["board"]) =>
	board.whiteboards
		.read("w")
		.shapes.filter((shape) => shape.kind === "image")
		.map((shape) => ({
			id: String(shape.id),
			x: numberOf(shape.x),
			y: numberOf(shape.y),
			w: numberOf(shape.w),
			h: numberOf(shape.h),
			src: "src" in shape && typeof shape["src"] === "string" ? shape["src"] : undefined,
		}))

/** Where a picture's middle is on the board. */
const middleOf = (
	one:
		| { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
		| undefined,
): readonly [number, number] | null =>
	one === undefined ? null : [one.x + one.w / 2, one.y + one.h / 2]

const undo = HtmlLocator.role("button", { name: "Undo" })
const redo = HtmlLocator.role("button", { name: "Redo" })

const opened = Effect.gen(function* () {
	const page = yield* HtmlPlay.make(File, {})
	yield* page.expect(Locator.text("Ship it")).toExist()
	yield* page.mounted(Track, { _tag: "MeasuredViewport", ...VIEW })
	return page
})

describe("a picture on a whiteboard", () => {
	it("come with a whiteboard opened from a file, kept with this one, and one Undo takes all off", async () => {
		const { layer, board } = seeded()
		const size = { width: 100, height: 80, groupIds: [] }
		const file = new Blob([
			JSON.stringify({
				type: "elsewhere",
				version: 2,
				elements: [
					{ ...size, id: "p", type: "image", x: 5000, y: 5000, fileId: "f" },
					{ ...size, id: "r", type: "rectangle", x: 5200, y: 5000, link: "https://example.com" },
				],
				files: { f: { id: "f", mimeType: "image/png", dataURL: "data:image/png;base64,aGk=" } },
			}),
		])
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.fire(HtmlLocator.label("Open a whiteboard"), "change", { files: [file] })
			yield* page
				.expect(
					Locator.text(
						"Opened. 1 item was left out or changed, as a board here has no place for it",
					),
				)
				.toExist()
			const [kept] = picturesOn(board)
			assert.strictEqual(kept?.src, fileSrc(KEPT))
			const left = 40 + 120 + 32 // Leave a gap after the existing text.
			assert.deepStrictEqual(middleOf(kept), [left + size.width / 2, 50])
			const rectangle = board.whiteboards
				.read("w")
				.shapes.find((shape) => shape.id !== "n1" && shape.id !== kept?.id)
			assert.deepStrictEqual([rectangle?.x, rectangle?.y], [left + 200, 10])
			yield* page.click(undo)
			assert.deepStrictEqual(picturesOn(board), [])
			assert.strictEqual(board.whiteboards.read("w").shapes.length, 1)
			const not = new Blob(["hello"])
			yield* page.fire(HtmlLocator.label("Open a whiteboard"), "change", { files: [not] })
			yield* page.expect(Locator.text("That file isn't a whiteboard")).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, keeps)), Effect.runPromise)
	})

	it("pasted, is one picture in the middle of the view, a third of it at most, kept and drawn from where it is kept", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.mounted(Track, picture(null))
			const held = picturesOn(board)
			// 2400 by 1200 brought down to a third of 1200 wide: 400 by 200, its shape kept
			assert.strictEqual(held.length, 1)
			const [one] = held
			assert.deepStrictEqual([one?.w, one?.h], [400, 200])
			assert.isAtMost(one?.h ?? Infinity, VIEW.h / 3)
			// what is kept is where the whiteboard keeps it, not the browser's own copy
			assert.strictEqual(one?.src, fileSrc(KEPT))
			// its middle is the view's middle: where one dropped there lands
			yield* page.mounted(Track, picture({ x: VIEW.w / 2, y: VIEW.h / 2 }))
			const [, dropped] = picturesOn(board)
			assert.deepStrictEqual(middleOf(one), middleOf(dropped))
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, keeps)), Effect.runPromise)
	})

	it("dropped, is one picture whose middle is where it was dropped", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.mounted(Track, picture({ x: VIEW.w / 2, y: VIEW.h / 2 }))
			assert.strictEqual(picturesOn(board).length, 1)
			// dropped 300 left of the view's middle and 200 above it, at zoom 1: it lands that far
			// from the one dropped in the middle
			yield* page.mounted(Track, picture({ x: VIEW.w / 2 - 300, y: VIEW.h / 2 - 200 }))
			const held = picturesOn(board)
			assert.strictEqual(held.length, 2)
			const [mx, my] = middleOf(held[0]) ?? [0, 0]
			assert.deepStrictEqual(middleOf(held[1]), [mx - 300, my - 200])
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, keeps)), Effect.runPromise)
	})

	it("keeps its shape when sized by a corner, and is drawn as it was once undone", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.mounted(Track, picture({ x: 300, y: 250 }))
			yield* TestHost.settle
			// keep the camera at the view's middle, zoom 1: the corner is then where the handle is
			yield* page.mounted(Track, { _tag: "ChangedFollow", x: VIEW.w / 2, y: VIEW.h / 2 })
			const [one] = picturesOn(board)
			// the view is the board as it is, so a press at a point lands on what is there
			yield* page.mounted(Track, { _tag: "ChangedFollow", x: VIEW.w / 2, y: VIEW.h / 2, ...VIEW })
			// it is picked as it lands: its bottom right corner is pulled right, a little down
			const corner = { x: (one?.x ?? 0) + (one?.w ?? 0), y: (one?.y ?? 0) + (one?.h ?? 0) }
			const keys = { shift: false, alt: false, mod: false }
			yield* page.mounted(Track, {
				_tag: "PressedPointer",
				by: "mouse",
				...corner,
				button: 0,
				clicks: 1,
				...keys,
			})
			yield* page.mounted(Track, {
				_tag: "MovedPointer",
				by: "mouse",
				x: corner.x + 200,
				y: corner.y + 20,
				...keys,
			})
			yield* page.mounted(Track, {
				_tag: "ReleasedPointer",
				x: corner.x + 200,
				y: corner.y + 20,
				...keys,
			})
			yield* TestHost.settle
			const [sized] = picturesOn(board)
			assert.isAbove(sized?.w ?? 0, one?.w ?? 0)
			assert.strictEqual((sized?.w ?? 0) / (sized?.h ?? 1), 2)
			// undone at once, the page draws it as it was, as the board has it
			const drawn = page.expect(Locator.attr("data-shape", one?.id ?? ""))
			yield* drawn.toHaveAttribute("style", new RegExp(`width: ?${sized?.w}px`, "u"))
			yield* page.click(undo)
			assert.strictEqual(picturesOn(board)[0]?.w, one?.w)
			yield* drawn.toHaveAttribute("style", new RegExp(`width: ?${one?.w}px`, "u"))
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, keeps)), Effect.runPromise)
	})

	it("goes with Undo and comes back with Redo, and a second window draws it", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.mounted(Track, picture(null))
			assert.strictEqual(picturesOn(board).length, 1)
			yield* page.click(undo)
			assert.strictEqual(picturesOn(board).length, 0)
			yield* page.click(redo)
			assert.strictEqual(picturesOn(board).length, 1)
			// another window, or this one reloaded, reads it from the board and draws it
			const second = yield* HtmlPlay.make(File, {})
			yield* second.expect(Locator.text("Ship it")).toExist()
			const [kept] = picturesOn(board)
			yield* second.expect(Locator.attr("data-shape", kept?.id ?? "")).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, keeps)), Effect.runPromise)
	})

	// a kind this page does not know (a newer page's) is kept by the board and drawn as nothing:
	// the rest of the board is drawn, and the board reads it back whole
	it("of a kind this page does not know, is kept by the board and drawn as nothing", async () => {
		const { board, layer } = seeded()
		board.whiteboards.change(
			"w",
			[
				{
					_tag: "Create",
					shapes: [{ id: "n9", kind: "hologram", name: "?", x: 0, y: 0, w: 10, h: 10 }],
				},
			],
			person(BEA, 4),
			"k9",
		)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.expect(Locator.attr("data-shape", "n1")).toExist()
			yield* page.expect(Locator.attr("data-shape", "n9")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, keeps)), Effect.runPromise)
		assert.deepStrictEqual(
			board.whiteboards.read("w").shapes.map((shape) => shape.kind),
			["text", "hologram"],
		)
	})

	it("is offered on an empty board: it says a picture pastes, drops, or comes from Image", async () => {
		const { board, layer } = seeded()
		board.whiteboards.change("w", [{ _tag: "Remove", ids: ["n1"] }], person(BEA, 4), "k3")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Nothing on this board yet")).toExist()
			yield* page.expect(Locator.text(PICTURE_HINT)).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, keeps)), Effect.runPromise)
	})

	it("says on a phone only how a phone adds a picture: nothing is dropped there", async () => {
		const Said = (phone: boolean) =>
			Html.component({
				name: phone ? "WelcomePhone" : "WelcomeWide",
				model: Schema.Struct({}),
				message: BoardMessage,
			}).make({
				init: () => ({}),
				update: ($) => $.model,
				view: (h) => h.div.children(Welcome(h, { phone })),
			})
		for (const [phone, said, notSaid] of [
			[true, PHONE_PICTURE_HINT, PICTURE_HINT],
			[false, PICTURE_HINT, PHONE_PICTURE_HINT],
		] as const) {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Said(phone), {})
				yield* page.expect(Locator.text(said)).toExist()
				yield* page.expect(Locator.text(notSaid)).toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise)
		}
	})
})

describe("a picked picture", () => {
	afterEach(() => {
		vi.restoreAllMocks()
		vi.unstubAllGlobals()
	})
	for (const until of [
		"measuring",
		"setup error",
		"decode error",
		"uploading",
		"stored",
	] as const) {
		it(`releases one preview on exit while ${until}`, async () => {
			const { layer } = seeded()
			const held = Deferred.makeUnsafe<void>()
			const sent = vi.fn(() =>
				Effect.as(Deferred.await(held), [{ id: KEPT, name: "a.png", type: "image/png" }]),
			)
			const delayed = AttachFiles.toLayer(Effect.succeed(sent))
			const release = vi.spyOn(URL, "revokeObjectURL")
			vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:chosen")
			const image = new EventTarget()
			const added = vi.spyOn(image, "addEventListener")
			const removed = vi.spyOn(image, "removeEventListener")
			let source = ""
			vi.stubGlobal(
				"Image",
				class {
					addEventListener = image.addEventListener.bind(image)
					removeEventListener = image.removeEventListener.bind(image)
					set src(value: string) {
						source = value
						if (until === "setup error") {
							throw new Error("cannot set src")
						}
					}
				},
			)
			await Effect.gen(function* () {
				const page = yield* opened
				yield* page.change(HtmlLocator.label("Add a picture"), {
					files: [new globalThis.File(["test"], "a.png", { type: "image/png" })],
				})
				assert.strictEqual(source, "blob:chosen")
				if (until === "measuring" || until === "setup error") {
					return
				}
				image.dispatchEvent(new Event(until === "decode error" ? "error" : "load"))
				yield* TestHost.settle
				if (until === "decode error") {
					return
				}
				assert.strictEqual(sent.mock.calls.length, 1)
				assert.strictEqual(release.mock.calls.length, 0)
				if (until === "stored") {
					yield* Deferred.succeed(held, undefined)
					yield* TestHost.settle
					assert.strictEqual(release.mock.calls.length, 1)
				}
			}).pipe(Effect.scoped, Effect.provide([layer, delayed]), Effect.runPromise)
			assert.strictEqual(added.mock.calls.length, 2)
			assert.strictEqual(removed.mock.calls.length, 2)
			image.dispatchEvent(new Event("load"))
			image.dispatchEvent(new Event("error"))
			await Effect.runPromise(Deferred.succeed(held, undefined))
			assert.deepStrictEqual(release.mock.calls, [["blob:chosen"]])
			assert.strictEqual(
				sent.mock.calls.length,
				until === "stored" || until === "uploading" ? 1 : 0,
			)
		})
	}
})
