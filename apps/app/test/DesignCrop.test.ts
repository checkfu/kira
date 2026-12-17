import { FIRST_PAGE } from "@kira/board/Designs"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { covering, cropOf, recropped, scaledWith } from "../src/design/Crop.ts"
import { DesignPage } from "../src/design/DesignPage.ts"
import { resized } from "../src/design/Resize.ts"
import type { Began } from "../src/design/Resize.ts"
import { Track } from "../src/design/StageTrack.ts"
import type { Layer } from "../src/design/StageTypes.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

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
						Toaster(h, { children: [DesignPage(h, { key: "page", props: { id: "f" } })] }),
				}),
		}),
})

/** A card with a picture in its flow, as wide as the card and rounded. */
const seeded = () =>
	world((board) => {
		board.docs.create({ id: "f", kind: "design", title: "Home screen" }, person(BEA, 2), "k1")
		board.files.begin(
			{ id: "pic", name: "pic.png", kind: "image/png", size: 100, digest: "a".repeat(64) },
			"blob-pic",
			person(BEA, 3),
		)
		board.files.attach("pic", "doc", "f", person(BEA, 4), "a1")
		board.designs.edit(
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
					styles: { display: "flex" },
				},
				{
					id: "o2",
					_tag: "AddLayer",
					layer: "photo",
					kind: "image",
					home: { parent: "card" },
					place: "p",
					name: "Photo",
					content: "/api/files/pic",
					styles: { "max-width": "100%", "border-top-left-radius": "8px" },
				},
			],
			person(BEA, 5),
		)
	})

type Board = ReturnType<typeof world>["board"]
const read = (board: Board) =>
	board.designs.edit("f", 0, [], person(BEA, 9)).layers.filter((each) => !each.deleted)
const named = (board: Board, id: string) => read(board).find((each) => each.id === id)

const measured = (width: number, height: number) =>
	({
		_tag: "Measured",
		box: { x: 10, y: 10, width, height },
		lie: { width, height, turn: 0 },
	}) as const

describe("a picture pulled by a handle with the command key", () => {
	it("is cut, in a frame made where it was, and one undo takes it back", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Photo" }))
			yield* page.mounted(Track, measured(200, 100))
			for (const phase of ["start", "move", "end"] as const) {
				yield* page.mounted(Track, {
					_tag: "DraggedHandle",
					edge: "left",
					phase,
					dx: 60,
					dy: 0,
					crop: true,
				})
			}
			yield* TestHost.settle
			const photo = named(board, "photo")
			const crop = named(board, photo?.parent ?? "")
			assert.strictEqual(crop?.parent, "card")
			assert.strictEqual(crop?.name, "Photo")
			assert.deepStrictEqual(
				[crop?.styles["width"], crop?.styles["height"], crop?.styles["overflow-x"]],
				["140px", "100px", "hidden"],
			)
			// its corners are the crop's now, and it keeps its size under the cut
			assert.strictEqual(crop?.styles["border-top-left-radius"], "8px")
			assert.deepStrictEqual(photo?.styles, {
				position: "absolute",
				left: "-60px",
				top: "0px",
				width: "200px",
				height: "100px",
			})
			yield* page
				.expect(HtmlLocator.role("application", { name: "Canvas" }))
				.toHaveAttribute("data-selected", crop?.id ?? "")
			yield* page.press("z", { code: "KeyZ", meta: true })
			assert.strictEqual(named(board, "photo")?.parent, "card")
			assert.strictEqual(named(board, "photo")?.styles["max-width"], "100%")
			assert.lengthOf(read(board), 2)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is sized as ever without it", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Photo" }))
			yield* page.mounted(Track, measured(200, 100))
			for (const phase of ["start", "end"] as const) {
				yield* page.mounted(Track, { _tag: "DraggedHandle", edge: "right", phase, dx: 60, dy: 0 })
			}
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(named(board, "photo")?.parent, "card")
		assert.strictEqual(named(board, "photo")?.styles["width"], "260px")
	})
})

const layerOf = (more: Partial<Layer>): Layer => ({
	id: "crop",
	kind: "frame",
	page: null,
	parent: "card",
	place: "i",
	name: "",
	content: "",
	deleted: false,
	hidden: false,
	locked: false,
	component: false,
	opening: false,
	master: null,
	around: false,
	textStyle: null,
	link: null,
	styles: {},
	...more,
})

// a 200 by 100 picture, 60 of its left and 40 of its right past the crop's sides
const frame = layerOf({
	styles: {
		position: "absolute",
		left: "20px",
		top: "10px",
		width: "100px",
		height: "100px",
		"overflow-x": "hidden",
		"overflow-y": "hidden",
	},
})
const picture = layerOf({
	id: "photo",
	kind: "image",
	parent: "crop",
	styles: { position: "absolute", left: "-60px", top: "0px", width: "200px", height: "100px" },
})
const began: Began = {
	layer: "crop",
	width: 100,
	height: 100,
	turn: 0,
	lies: 0,
	place: { x: 20, y: 10 },
	middle: { x: 70, y: 60 },
}
const pull = { dx: 0, dy: 0, centre: false }

/** The crop these two are; the tests below are of nothing without it. */
const cropped = () => {
	const crop = cropOf([frame, picture], frame)
	if (crop === undefined) {
		throw new Error("these two are not a crop")
	}
	return crop
}

describe("a cropped picture", () => {
	it("is a clipping frame inside another, with one picture placed in it and nothing else", () => {
		assert.isDefined(cropOf([frame, picture], frame))
		assert.isUndefined(cropOf([frame, picture, layerOf({ id: "x", parent: "crop" })], frame))
		// one on the page is a screen, and one that shows what is past its edges crops nothing
		const screen = { ...frame, parent: null }
		assert.isUndefined(cropOf([screen, picture], screen))
		const open = { ...frame, styles: { width: "100px" } }
		assert.isUndefined(cropOf([open, picture], open))
	})

	it("is pulled out as far as there is picture, which stays where it is on the canvas", () => {
		const crop = cropped()
		const styles = (more: Partial<typeof pull> & { edge: "left" | "right" }) =>
			recropped(crop, began, { ...pull, ...more }).map((each) => each.styles)
		// 30 out to the left: the frame goes there, and the picture as far the other way in it
		assert.deepStrictEqual(styles({ edge: "left", dx: -30 }), [
			{ width: "130px", left: "-10px" },
			{ left: "-30px", top: "0px" },
		])
		assert.strictEqual(styles({ edge: "left", dx: -500 })[0]?.["width"], "160px")
		assert.deepStrictEqual(styles({ edge: "right", dx: 500 }), [
			{ width: "140px" },
			{ left: "-60px", top: "0px" },
		])
		// from the middle, both sides stop where the nearer one does
		assert.deepStrictEqual(styles({ edge: "right", dx: 500, centre: true }), [
			{ width: "180px", left: "-20px" },
			{ left: "-20px", top: "0px" },
		])
	})

	it("is pulled out along its own sides when it is turned", () => {
		const turned = { ...began, turn: 90, lies: 90 }
		// its right side faces down: 500 down the stage is 40 of it
		const [own] = recropped(cropped(), turned, { ...pull, edge: "right", dy: 500 })
		assert.strictEqual(own?.styles["width"], "140px")
	})

	it("is sized with its picture when it is not cut", () => {
		const sized = resized([frame, picture], [began], {
			...pull,
			edge: "right",
			dx: 100,
			keep: true,
		})
		assert.deepStrictEqual(scaledWith(cropped(), began, sized)[1]?.styles, {
			left: "-120px",
			top: "0px",
			width: "400px",
			height: "200px",
		})
	})

	it("is covered by its picture wherever that is carried in it", () => {
		const crop = cropped()
		assert.deepStrictEqual(covering(crop, { left: 30, top: 20 }), { left: 0, top: 0 })
		assert.deepStrictEqual(covering(crop, { left: -500, top: -5 }), { left: -100, top: 0 })
		assert.deepStrictEqual(covering(crop, { left: -70, top: 0 }), { left: -70, top: 0 })
	})
})
