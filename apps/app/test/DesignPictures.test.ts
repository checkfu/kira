import { fromHtml } from "@kira/board/CanvasHtml"
import { FIRST_PAGE } from "@kira/board/Designs"
import { person } from "@kira/board/Values"
import { Deferred, Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import type { Play } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { actionOf, DESIGN_PARTS } from "../src/design/Keys.ts"
import { DesignPage } from "../src/design/DesignPage.ts"
import { PageRead, ImportWebPage } from "../src/design/StyledPage.ts"
import {
	heldPictures,
	leftBehind,
	missedWords,
	nameElsewhere,
	pastesPictures,
	pictureLayers,
	picturesElsewhere,
	PictureSpot,
	withKept,
} from "../src/design/Pictures.ts"
import { Track } from "../src/design/StageTrack.ts"
import { BringPictures, Brought } from "../src/kira/DesignPictures.ts"
import { AttachFiles } from "../src/kira/Messages.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Pictures put on a design by a paste, a drop or the picture tool, and those a pasted page shows
// from other sites: kept with the design, then drawn as its layers.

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

/** A design of one frame, with files already kept with it: `pic-0` to `pic-5`. */
const seeded = () =>
	world((board) => {
		board.docs.create({ id: "f", kind: "design", title: "Home screen" }, person(BEA, 2), "k1")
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
				},
			],
			person(BEA, 4),
		)
		for (const nth of [0, 1, 2, 3, 4, 5]) {
			const id = `pic-${nth}`
			board.files.begin(
				{ id, name: `${id}.png`, kind: "image/png", size: 10, digest: "a".repeat(64) },
				`blob-${nth}`,
				person(BEA, 5),
			)
			board.files.attach(id, "doc", "f", person(BEA, 6), `a${nth}`)
		}
	})

/** A picked picture that the browser no longer has. */
const LOST = new globalThis.File(["x"], "lost.png", { type: "image/png" })

/** Keeps each picture as the server would, the nth as `pic-n`; an address with "gone", and `LOST`, are missed. */
const keeps = (wait: Effect.Effect<void>) =>
	BringPictures.toLayer(
		Effect.succeed(({ pictures }) =>
			Effect.succeed(
				pictures.map((picture, nth) => {
					const { name } = picture
					const uri = "uri" in picture ? picture.uri : ""
					return uri.includes("gone") || name === LOST.name
						? Brought.Missed({ uri, reason: `${name} couldn't be read.` })
						: Brought.Stored({ uri, name, file: `pic-${nth}`, size: { width: 400, height: 200 } })
				}),
			).pipe(Effect.tap(() => wait)),
		),
	)

/** Keeps a picture picked as a fill, the same way. */
const attaches = AttachFiles.toLayer(
	Effect.succeed(({ files }) =>
		Effect.succeed(files.map(({ name, type }, nth) => ({ id: `pic-${nth}`, name, type }))),
	),
)

/** Reads a page of the web as this computer would, or says what the server said of it. */
const reads = ImportWebPage.toLayer(
	Effect.succeed(({ url, width }) =>
		url === "https://shop.example/spring"
			? Effect.succeed(
					PageRead.Resolved({
						html: `<div data-name="shop.example" style="width:${width}px"><img src="https://shop.example/hero.png"></div>`,
						left: ["a video"],
						whole: true,
					}),
				)
			: Effect.fail("That page couldn't be read: the site answered 404."),
	),
)

const held = (count: number) =>
	Array.from(
		{ length: count },
		(_, nth) => new globalThis.File(["x"], `shot-${nth}.png`, { type: "image/png" }),
	)

type Seeded = ReturnType<typeof seeded>
const layersOf = (board: Seeded["board"]) =>
	board.designs.edit("f", 0, [], person(BEA, 9)).layers.filter((each) => !each.deleted)
const picturesOf = (board: Seeded["board"]) =>
	layersOf(board).filter((each) => each.kind === "image")
const lines = (board: Seeded["board"]) =>
	board.history("doc", "f").filter((each) => each.field === "canvas").length

const onPage = (
	{ layer }: Seeded,
	work: (
		page: Effect.Success<ReturnType<typeof start>>,
	) => Effect.Effect<void, Play.StepError, TestHost.TestHost>,
	wait: Effect.Effect<void> = Effect.void,
) =>
	Effect.gen(function* () {
		const page = yield* start()
		yield* page.expect(HtmlLocator.role("button", { name: "Card" })).toExist()
		yield* work(page)
		yield* TestHost.settle
	}).pipe(Effect.scoped, Effect.provide([layer, keeps(wait), attaches, reads]), Effect.runPromise)
const start = () => HtmlPlay.make(File, {})

describe("pictures put on a design", () => {
	it.each(["picture", "HTML"])(
		"stops pasting %s content if the frame is locked during upload",
		async (kind) => {
			const seed = seeded()
			const upload = Deferred.makeUnsafe<void>()
			await onPage(
				seed,
				(page) =>
					Effect.gen(function* () {
						yield* page.click(HtmlLocator.role("button", { name: "Card" }))
						yield* page.mounted(
							Track,
							kind === "picture"
								? { _tag: "PastedPictures", pictures: held(1) }
								: {
										_tag: "Pasted",
										near: null,
										html: '<div><img src="https://a.test/one.png"></div>',
									},
						)
						yield* page.click(HtmlLocator.role("button", { name: "Lock Card" }))
						yield* page.expect(HtmlLocator.role("button", { name: "Unlock Card" })).toExist()
						yield* Deferred.succeed(upload, undefined)
						yield* TestHost.settle
						assert.lengthOf(layersOf(seed.board), 1)
						yield* page
							.expect(Locator.text("The frame is locked. Unlock it and try again."))
							.toExist()
					}),
				Deferred.await(upload),
			)
		},
	)

	it("puts five dropped on a frame in it, about the point, as one step for undo", async () => {
		const seed = seeded()
		const before = lines(seed.board)
		await onPage(seed, (page) =>
			Effect.gen(function* () {
				yield* page.mounted(Track, {
					_tag: "DroppedPictures",
					pictures: held(5),
					x: 400,
					y: 300,
					frame: { id: "card", x: 100, y: 100, width: 200 },
				})
				yield* TestHost.settle
				assert.strictEqual(lines(seed.board), before + 1)
				const put = picturesOf(seed.board)
				assert.deepStrictEqual(
					put.map((each) => each.parent),
					["card", "card", "card", "card", "card"],
				)
				// no wider than the frame, its shape kept, its middle where it was let go
				assert.deepStrictEqual(put[0]?.styles, {
					position: "absolute",
					left: "200px",
					top: "150px",
					width: "200px",
				})
				assert.strictEqual(put[1]?.styles["left"], "224px")
				assert.strictEqual(
					layersOf(seed.board).find((each) => each.id === "card")?.styles["position"],
					"relative",
				)
				yield* page.press("z", { code: "KeyZ", meta: true })
				assert.strictEqual(picturesOf(seed.board).length, 0)
			}),
		)
	})

	it("puts one pasted with nothing picked in a frame of its own, and in the frame picked", async () => {
		const seed = seeded()
		await onPage(seed, (page) =>
			Effect.gen(function* () {
				yield* page.mounted(Track, { _tag: "PastedPictures", pictures: held(1) })
				const [alone] = picturesOf(seed.board)
				const around = layersOf(seed.board).find((each) => each.id === alone?.parent)
				assert.strictEqual(around?.parent, null)
				assert.notStrictEqual(around?.id, "card")
				assert.strictEqual(alone?.styles["width"], "400px")
				yield* page.click(HtmlLocator.role("button", { name: "Card" }))
				yield* page.mounted(Track, { _tag: "PastedPictures", pictures: held(1) })
				assert.strictEqual(
					picturesOf(seed.board).filter((each) => each.parent === "card").length,
					1,
				)
			}),
		)
	})

	it("keeps the rest when one can't be, and says so; what is no picture is turned away", async () => {
		const seed = seeded()
		await onPage(seed, (page) =>
			Effect.gen(function* () {
				yield* page.mounted(Track, {
					_tag: "PastedPictures",
					pictures: [...held(1), LOST],
				})
				yield* page.expect(Locator.text("lost.png couldn't be read.")).toExist()
				assert.strictEqual(picturesOf(seed.board).length, 1)
				yield* page.mounted(Track, {
					_tag: "DroppedPictures",
					pictures: [],
					x: 10,
					y: 10,
					frame: null,
				})
				yield* page.expect(Locator.text("Only a picture can be put on a canvas.")).toExist()
			}),
		)
	})

	it("keeps a pasted page's pictures with the design, and says how many stayed behind", async () => {
		const seed = seeded()
		const before = lines(seed.board)
		await onPage(seed, (page) =>
			Effect.gen(function* () {
				yield* page.mounted(Track, {
					_tag: "Pasted",
					near: null,
					html:
						`<div style="background-image: url('https://a.test/back.png'); width: 300px">` +
						`<img src="https://a.test/one.png?w=2&amp;h=3" alt="One">` +
						`<img src="https://a.test/gone.png" alt="Two"></div>`,
				})
				yield* page
					.expect(
						Locator.text("1 picture couldn't be copied from where it is, so its place is empty."),
					)
					.toExist()
				assert.deepStrictEqual(
					picturesOf(seed.board).map((each) => [each.name, each.content]),
					[
						["One", "/api/files/pic-1"],
						["Two", ""],
					],
				)
				assert.isTrue(
					layersOf(seed.board).some(
						(each) => each.styles["background-image"] === 'url("/api/files/pic-0")',
					),
				)
				assert.strictEqual(lines(seed.board), before + 1)
			}),
		)
	})

	it("brings in a page by its address, as wide as asked, and says why one couldn't be", async () => {
		const seed = seeded()
		await onPage(seed, (page) =>
			Effect.gen(function* () {
				yield* page.click(HtmlLocator.role("button", { name: "File" }))
				yield* page.click(HtmlLocator.role("menuitem", { name: "Import from the web" }))
				const address = HtmlLocator.label("Address")
				yield* page.type(address, "shop.example/gone")
				yield* page.submit(address)
				yield* page
					.expect(Locator.text("That page couldn't be read: the site answered 404."))
					.toExist()
				yield* page.type(address, "shop.example/spring")
				yield* page.click(HtmlLocator.role("radio", { name: "Phone 390" }))
				yield* page.submit(address)
				yield* page.expect(address).toBeAbsent()
				const [picture] = picturesOf(seed.board)
				const frame = layersOf(seed.board).find((each) => each.id === picture?.parent)
				assert.strictEqual(frame?.name, "shop.example")
				assert.strictEqual(frame?.parent, null)
				assert.strictEqual(frame?.styles["width"], "390px")
			}),
		)
	})

	it("fills a layer with a picture, over what it has", async () => {
		const seed = seeded()
		seed.board.designs.edit(
			"f",
			1,
			[
				{
					id: "o-fill",
					_tag: "SetStyle",
					layer: "card",
					prop: "background-image",
					value: "linear-gradient(90deg, #ff0000 0%, #0000ff 100%)",
				},
			],
			person(BEA, 5),
		)
		await onPage(seed, (page) =>
			Effect.gen(function* () {
				yield* page.click(HtmlLocator.role("button", { name: "Card" }))
				yield* page.change(HtmlLocator.label("Add image fill"), {
					files: [new globalThis.File(["png"], "sky.png", { type: "image/png" })],
				})
				yield* TestHost.settle
				const card = layersOf(seed.board).find((each) => each.id === "card")
				const image = card?.styles["background-image"] ?? ""
				// the first of a layer's images is drawn on top, and the gradient is still under it
				assert.isTrue(image.startsWith('url("/api/files/pic-0")'), image)
				assert.include(image, "linear-gradient")
			}),
		)
	})

	it("puts a file in an empty picture, and offers another once it has one", async () => {
		const seed = seeded()
		seed.board.designs.edit(
			"f",
			1,
			[
				{
					id: "o-empty",
					_tag: "AddLayer",
					layer: "photo",
					kind: "image",
					home: { parent: "card" },
					place: "i",
					name: "Photo",
				},
			],
			person(BEA, 5),
		)
		const content = () => layersOf(seed.board).find((each) => each.id === "photo")?.content
		await onPage(seed, (page) =>
			Effect.gen(function* () {
				yield* page.mounted(Track, { _tag: "PressedLayer", layer: "photo", shift: false })
				yield* page.change(HtmlLocator.label("Choose picture"), {
					files: [new globalThis.File(["png"], "sky.png", { type: "image/png" })],
				})
				yield* TestHost.settle
				assert.strictEqual(content(), "/api/files/pic-0")
				yield* page.expect(HtmlLocator.label("Replace picture")).toExist()
			}),
		)
	})

	it("takes several from the picture tool", async () => {
		const seed = seeded()
		await onPage(seed, (page) =>
			Effect.gen(function* () {
				yield* page.change(HtmlLocator.label("Add a picture"), {
					files: ["one.png", "two.png"].map(
						(name) => new globalThis.File(["png"], name, { type: "image/png" }),
					),
				})
				yield* TestHost.settle
				assert.deepStrictEqual(
					picturesOf(seed.board).map((each) => each.name),
					["one.png", "two.png"],
				)
			}),
		)
	})
})

const file = (name: string, type: string) => new globalThis.File(["x"], name, { type })

describe("which pictures a design takes", () => {
	it("takes every kind it can show, and drawings", () => {
		const kinds = ["png", "jpeg", "webp", "avif", "gif", "svg+xml"]
		assert.strictEqual(
			heldPictures([
				...kinds.map((kind) => file(kind, `image/${kind}`)),
				file("notes.txt", "text/plain"),
				file("photo.tiff", "image/tiff"),
			]).length,
			kinds.length,
		)
	})

	it("pastes the pictures only when the clipboard holds no words that go with HTML", () => {
		// copied from a page; a file copied, with its name; a table, with a picture of itself
		assert.isTrue(pastesPictures({ plain: "", rich: '<img src="https://a.test/a.png">' }))
		assert.isTrue(pastesPictures({ plain: "photo.png", rich: "" }))
		assert.isFalse(pastesPictures({ plain: "1\t2", rich: "<table></table>" }))
	})

	it("says its key with the tools, and leaves the canvas out of it", () => {
		const add = DESIGN_PARTS.find((part) => part.heading === "Add")
		assert.isTrue(add?.entries.some((each) => each.keys.includes("mod+shift+k")))
		assert.isUndefined(actionOf({ key: "K", code: "KeyK", mod: true, shift: true, alt: false }))
	})
})

const stored = (width: number, height: number) =>
	Brought.Stored({ uri: "u", name: "a.png", file: "x", size: { width, height } })

describe("the layers pictures become", () => {
	const on = { page: "p", minted: "m", last: "", around: { display: "flex" }, room: 16 }
	it("stands several on the page side by side, each about its middle and no wider than it starts", () => {
		const { changes, picked } = pictureLayers(
			[stored(1600, 800), stored(100, 100)],
			PictureSpot.Free({ at: { x: 1000, y: 500 } }),
			on,
		)
		assert.strictEqual(picked.length, 2)
		const frames = changes.flatMap((each) =>
			each._tag === "AddLayer" && each.kind === "frame" ? [each] : [],
		)
		// each frame of its own is the automatic one: it is carried with its picture
		assert.deepStrictEqual(
			frames.map((each) => [each.styles?.["left"], each.styles?.["top"], each.around]),
			[
				// 800 by 400 about 1000, 500, with 16 around
				["584px", "284px", true],
				["1806px", "434px", true],
			],
		)
	})

	it("makes a drawing's file a drawing, as wide as it says, without what is around the svg", () => {
		const svg = `<?xml version="1.0"?>\n<svg viewBox="0 0 24 24"><path d="M0 0h24"/></svg>`
		const { changes } = pictureLayers(
			[Brought.Drawing({ uri: "u", name: "icon.svg", svg })],
			PictureSpot.Into({ frame: "card" }),
			on,
		)
		const [drawing] = changes
		assert.isTrue(drawing?._tag === "AddLayer" && drawing.kind === "vector")
		if (drawing?._tag === "AddLayer") {
			assert.isTrue(drawing.content?.startsWith("<svg"))
			assert.strictEqual(drawing.styles?.["width"], "24px")
		}
	})

	it("counts what was missed", () => {
		const missed = Brought.Missed({ uri: "u", reason: "a.png couldn't be read." })
		assert.isUndefined(missedWords([stored(1, 1)]))
		assert.strictEqual(missedWords([missed]), "a.png couldn't be read.")
		assert.strictEqual(
			missedWords([missed, missed]),
			"2 pictures couldn't be added. a.png couldn't be read.",
		)
		assert.isUndefined(leftBehind("", [stored(1, 1)]))
	})
})

describe("the pictures of a pasted page", () => {
	const html =
		`<img alt="a > b" src='https://a.test/a.png'>` +
		`<p data-src="https://a.test/no.png">src="https://a.test/words.png"</p>` +
		`<div style="background-image: url(&quot;https://a.test/b.png&quot;)"></div>` +
		`<img src="/api/files/mine"><img src=data:image/png;base64,AA==>` +
		`<img src="https://a.test/a.png">`

	it("finds each once, in its tags and not in its words, and leaves the design's own", () => {
		assert.deepStrictEqual(picturesElsewhere(html), [
			"https://a.test/a.png",
			"https://a.test/b.png",
			"data:image/png;base64,AA==",
		])
	})

	it("is gone through once, however much of it is left open", () => {
		const many = 100_000
		const before = performance.now()
		for (const open of [
			"<a".repeat(many),
			`<a ${'"'}`.repeat(many),
			"<a '\"".repeat(many),
			...["url(", "url(&quot;", "url(&#39;", "url('", `url(${" ".repeat(many)}x x`].map(
				(said) => `<p style="${said.startsWith("url( ") ? said : said.repeat(many)}">`,
			),
		]) {
			assert.deepStrictEqual(picturesElsewhere(open), [])
		}
		// read again from each mark, one of these alone is minutes
		assert.isBelow(performance.now() - before, 20_000)
	})

	it("changes only those kept", () => {
		const kept = withKept(html, [
			Brought.Stored({ uri: "https://a.test/a.png", name: "a", file: "one", size: null }),
			Brought.Missed({ uri: "https://a.test/b.png", reason: "no" }),
		])
		assert.strictEqual(kept.split(`src="/api/files/one"`).length, 3)
		assert.include(kept, "https://a.test/b.png")
		assert.include(kept, `alt="a > b"`)
		assert.include(kept, `>src="https://a.test/words.png"<`)
	})

	it("holds a drawing in the page itself, where the picture stood, and says which is not shown", () => {
		const uri = "https://a.test/mark.svg"
		const drawing = Brought.Drawing({
			uri,
			name: "mark.svg",
			svg: '<?xml version="1.0"?><svg viewBox="0 0 8 8"><path d="M0 0h8v8z"/></svg>',
		})
		const shown = withKept(
			`<img data-kind="image" src="${uri}" data-name="Mark" style="width: 40px">`,
			[drawing],
		)
		const read = fromHtml(shown)
		const [layer] = typeof read === "string" ? [] : read.layers
		assert.strictEqual(layer?.kind, "vector")
		assert.strictEqual(layer?.name, "Mark")
		assert.strictEqual(layer?.styles.get("width"), "40px")
		assert.include(layer?.content, "M0 0h8v8z")
		assert.isUndefined(leftBehind(shown, [drawing]))
		const behind = `<div style="background-image: url(${uri})"></div>`
		assert.include(leftBehind(withKept(behind, [drawing]), [drawing]), "1 picture")
	})

	it("names one by the end of its address", () => {
		assert.strictEqual(nameElsewhere("https://a.test/x/photo.png?w=2"), "photo.png")
		assert.strictEqual(nameElsewhere("data:image/png;base64,AA/b"), "picture")
		assert.strictEqual(nameElsewhere("https://a.test/"), "picture")
	})
})
