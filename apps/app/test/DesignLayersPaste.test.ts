import { fromHtml } from "@kira/board/CanvasHtml"
import type { Drawn } from "@kira/board/CanvasHtml"
import { FIRST_PAGE } from "@kira/board/Designs"
import { drawnOf } from "@kira/board/Instances"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { deflateSync } from "fflate"
import { assert, describe, it } from "vitest"
import { DesignPage } from "../src/design/DesignPage.ts"
import { copiedLayers } from "../src/design/LayersPaste.ts"
import type { CopySpot } from "../src/design/LayersPaste.ts"
import { mayHoldLayers, tooMany, whatCame } from "../src/design/ReadLayers.ts"
import { pastesPictures } from "../src/design/Pictures.ts"
import { Track } from "../src/design/StageTrack.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"
import { designArchive } from "../src/ui/uicontext/components/canvas/Clipboard.ts"
import { writeMessage, writeSchema } from "../src/ui/uicontext/components/canvas/Kiwi.ts"
import type { Definition, Value } from "../src/ui/uicontext/components/canvas/Kiwi.ts"

// Layers copied in another design app, pasted as a design's own. The archive is made here, in the
// format the reader reads, with the fields it is known to carry: it is not one captured from an app.

const message = (
	name: string,
	...fields: ReadonlyArray<readonly [string, string]>
): Definition => ({
	name,
	kind: "message",
	fields: fields.map(([field, type], at) => ({
		name: field,
		type: type.replace("[]", ""),
		array: type.endsWith("[]"),
		value: at + 1,
	})),
})

const SCHEMA = [
	message("Guid", ["sessionID", "uint"], ["localID", "uint"]),
	message("Parent", ["guid", "Guid"], ["position", "string"]),
	message("Vector", ["x", "float"], ["y", "float"]),
	message("Color", ["r", "float"], ["g", "float"], ["b", "float"], ["a", "float"]),
	message(
		"Matrix",
		["m00", "float"],
		["m01", "float"],
		["m02", "float"],
		["m10", "float"],
		["m11", "float"],
		["m12", "float"],
	),
	message("Alias", ["guid", "Guid"]),
	message(
		"Held",
		["alias", "Alias"],
		["colorValue", "Color"],
		["floatValue", "float"],
		["textValue", "string"],
	),
	message("Data", ["value", "Held"]),
	message("Entry", ["modeID", "Guid"], ["variableData", "Data"]),
	message("Values", ["entries", "Entry[]"]),
	message("Tie", ["variableField", "string"], ["variableData", "Data"]),
	message("Ties", ["entries", "Tie[]"]),
	message("SetMode", ["id", "Guid"], ["name", "string"], ["sortPosition", "string"]),
	message("SetId", ["guid", "Guid"]),
	message("InMode", ["variableSetID", "SetId"], ["variableModeID", "Guid"]),
	message("InModes", ["entries", "InMode[]"]),
	message("Stop", ["color", "Color"], ["position", "float"]),
	message(
		"Paint",
		["type", "string"],
		["color", "Color"],
		["opacity", "float"],
		["visible", "bool"],
		["stops", "Stop[]"],
		["colorVar", "Data"],
		["transform", "Matrix"],
	),
	message(
		"Effect",
		["type", "string"],
		["color", "Color"],
		["offset", "Vector"],
		["radius", "float"],
		["spread", "float"],
	),
	message("Font", ["family", "string"], ["style", "string"]),
	message("Amount", ["value", "float"], ["units", "string"]),
	message("Words", ["characters", "string"]),
	message("Path", ["commandsBlob", "uint"], ["windingRule", "string"]),
	message("Way", ["guids", "Guid[]"]),
	message(
		"Override",
		["guidPath", "Way"],
		["textData", "Words"],
		["visible", "bool"],
		["fillPaints", "Paint[]"],
		["overriddenSymbolID", "Guid"],
	),
	message("Symbol", ["symbolID", "Guid"], ["symbolOverrides", "Override[]"]),
	message(
		"Node",
		["guid", "Guid"],
		["parentIndex", "Parent"],
		["type", "string"],
		["name", "string"],
		["visible", "bool"],
		["mask", "bool"],
		["opacity", "float"],
		["size", "Vector"],
		["transform", "Matrix"],
		["cornerRadius", "float"],
		["fillPaints", "Paint[]"],
		["strokePaints", "Paint[]"],
		["strokeWeight", "float"],
		["strokeAlign", "string"],
		["effects", "Effect[]"],
		["stackMode", "string"],
		["stackSpacing", "float"],
		["stackHorizontalPadding", "float"],
		["stackVerticalPadding", "float"],
		["stackPrimaryAlignItems", "string"],
		["stackCounterAlignItems", "string"],
		["stackPrimarySizing", "string"],
		["stackCounterSizing", "string"],
		["stackChildPrimaryGrow", "float"],
		["stackChildAlignSelf", "string"],
		["stackPositioning", "string"],
		["fontName", "Font"],
		["fontSize", "float"],
		["lineHeight", "Amount"],
		["letterSpacing", "Amount"],
		["textAutoResize", "string"],
		["textData", "Words"],
		["fillGeometry", "Path[]"],
		["strokeGeometry", "Path[]"],
		["symbolData", "Symbol"],
		["internalOnly", "bool"],
		["overriddenSymbolID", "Guid"],
		["variableSetID", "SetId"],
		["variableDataValues", "Values"],
		["variableSetModes", "SetMode[]"],
		["variableConsumptionMap", "Ties"],
		["variableModeBySetMap", "InModes"],
	),
	message("Blob", ["bytes", "byte[]"]),
	message("Message", ["nodeChanges", "Node[]"], ["blobs", "Blob[]"]),
]

interface Fields {
	readonly [key: string]: Value
}

const id = (n: number) => ({ sessionID: 1, localID: n })
const color = (r: number, g: number, b: number, a = 1) => ({ r, g, b, a })
const painted = (r: number, g: number, b: number) => [{ type: "SOLID", color: color(r, g, b) }]
const at = (x: number, y: number) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y })
const node = (n: number, parent: number, type: string, fields: Fields) =>
	({
		guid: id(n),
		parentIndex: { guid: id(parent), position: String.fromCharCode(32 + n) },
		type,
		...fields,
	}) satisfies Fields
const PAGE = node(1, 0, "CANVAS", { name: "Page" })

/** An outline: each step its letter's number, then its points. */
const outline = (...steps: ReadonlyArray<ReadonlyArray<number>>) => {
	const bytes = steps.flatMap(([step = 0, ...points]) => {
		const view = new DataView(new ArrayBuffer(points.length * 4))
		points.forEach((point, nth) => view.setFloat32(nth * 4, point, true))
		return [step, ...new Uint8Array(view.buffer)]
	})
	return new Uint8Array(bytes)
}
const SQUARE = outline([1, 0, 0], [2, 20, 0], [2, 20, 20], [2, 0, 20], [0])

const archive = (nodes: ReadonlyArray<Fields>, blobs: ReadonlyArray<Uint8Array> = []) => {
	const parts = [
		deflateSync(writeSchema(SCHEMA)),
		deflateSync(
			writeMessage(SCHEMA, "Message", {
				nodeChanges: [PAGE, ...nodes],
				blobs: blobs.map((bytes) => ({ bytes })),
			}),
		),
	]
	const size = 12 + parts.reduce((sum, part) => sum + 4 + part.length, 0)
	const all = new Uint8Array(size)
	const view = new DataView(all.buffer)
	all.set(new TextEncoder().encode("abc-defg"))
	let from = 12
	for (const part of parts) {
		view.setUint32(from, part.length, true)
		all.set(part, from + 4)
		from += 4 + part.length
	}
	return all
}

const read = (
	nodes: ReadonlyArray<Fields>,
	blobs: ReadonlyArray<Uint8Array> = [],
	spot: CopySpot = { _tag: "Into" },
) => {
	const copied = copiedLayers(archive(nodes, blobs), spot)
	const drawn = fromHtml(copied.html)
	assert.isNotString(drawn)
	if (typeof drawn === "string") {
		throw new Error(drawn)
	}
	// every style written is one a canvas keeps
	assert.deepStrictEqual(drawn.left, [])
	return { ...copied, layers: drawn.layers }
}
const stylesOf = (layer: Drawn | undefined) => Object.fromEntries(layer?.styles ?? [])

/** A card: an icon, words that fill what is left, and a button that hugs its own. */
const CARD = [
	node(2, 1, "FRAME", {
		name: "Card",
		size: { x: 320, y: 64 },
		transform: at(900, 400),
		cornerRadius: 12,
		fillPaints: painted(1, 1, 1),
		strokePaints: painted(0, 0, 0),
		strokeWeight: 1,
		strokeAlign: "INSIDE",
		effects: [
			{
				type: "DROP_SHADOW",
				color: color(0, 0, 0, 0.2),
				offset: { x: 0, y: 2 },
				radius: 8,
				spread: 0,
			},
		],
		stackMode: "HORIZONTAL",
		stackSpacing: 12,
		stackHorizontalPadding: 16,
		stackVerticalPadding: 12,
		stackCounterAlignItems: "CENTER",
		stackCounterSizing: "RESIZE_TO_FIT_WITH_IMPLICIT_SIZE",
	}),
	node(3, 2, "VECTOR", {
		name: "Icon",
		size: { x: 20, y: 20 },
		fillPaints: painted(1, 0, 0),
		fillGeometry: [{ commandsBlob: 0, windingRule: "ODD" }],
	}),
	node(4, 2, "TEXT", {
		name: "Title",
		size: { x: 180, y: 24 },
		fillPaints: painted(0, 0, 0),
		fontName: { family: "Inter", style: "Semi Bold" },
		fontSize: 16,
		lineHeight: { value: 24, units: "PIXELS" },
		letterSpacing: { value: -2, units: "PERCENT" },
		textAutoResize: "HEIGHT",
		textData: { characters: "Invite <Bea>\n& friends" },
		stackChildPrimaryGrow: 1,
	}),
	node(5, 2, "FRAME", {
		name: "Button",
		size: { x: 70, y: 32 },
		cornerRadius: 6,
		fillPaints: painted(0, 0, 1),
		stackMode: "HORIZONTAL",
		stackHorizontalPadding: 12,
		stackVerticalPadding: 8,
		stackPrimarySizing: "RESIZE_TO_FIT_WITH_IMPLICIT_SIZE",
		stackCounterSizing: "RESIZE_TO_FIT_WITH_IMPLICIT_SIZE",
	}),
	node(6, 5, "TEXT", {
		name: "Send",
		size: { x: 46, y: 16 },
		fillPaints: painted(1, 1, 1),
		fontName: { family: "Inter", style: "Medium" },
		fontSize: 13,
		textAutoResize: "WIDTH_AND_HEIGHT",
		textData: { characters: "Send" },
	}),
]

/** The HTML another design app puts on the clipboard around its archive. */
const onClipboard = (bytes: Uint8Array) =>
	`<meta><span data-buffer="<!--(x)${btoa(String.fromCharCode(...bytes))}(/x)-->"></span>`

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
					layer: "here",
					kind: "frame",
					home: { page: FIRST_PAGE },
					place: "i",
					name: "Here",
				},
			],
			person(BEA, 4),
		)
	})

/** What pasting this leaves on the canvas, and that the page says `says`. */
const pastedOn = async (html: string, says: string) => {
	const { board, layer } = seeded()
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(File, {})
		yield* page.expect(HtmlLocator.role("button", { name: "Here" })).toExist()
		yield* page.mounted(Track, { _tag: "Pasted", html, near: "here" })
		yield* page.expect(Locator.text(says)).toExist()
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	return board.designs.edit("f", 0, [], person(BEA, 9)).layers.filter((each) => !each.deleted)
}

describe("the page, given layers from another design app", () => {
	it("puts them on the page as frames of their own, and says what stayed behind", async () => {
		const mask = node(9, 2, "RECTANGLE", { name: "Cut", size: { x: 4, y: 4 }, mask: true })
		const layers = await pastedOn(
			onClipboard(archive([...CARD, mask], [SQUARE])),
			"The mask Cut was left out.",
		)
		const card = layers.find((each) => each.name === "Card")
		assert.strictEqual(card?.page, FIRST_PAGE)
		assert.strictEqual(card?.styles["display"], "flex")
		assert.deepStrictEqual(
			layers.filter((each) => each.parent === card?.id).map((each) => each.kind),
			["vector", "text", "frame"],
		)
	})

	it("says so when they can't be read, and leaves the canvas as it was", async () => {
		const cut = archive(CARD, [SQUARE]).slice(0, 200)
		const layers = await pastedOn(onClipboard(cut), "That paste is cut short.")
		assert.deepStrictEqual(
			layers.map((each) => each.name),
			["Here"],
		)
	})

	it("takes HTML that only has a comment like theirs for the HTML it is", async () => {
		const layers = await pastedOn("<!--(note)--><p>Plain words</p>", "Plain words")
		assert.strictEqual(layers.find((each) => each.content === "Plain words")?.parent, "here")
	})
})

describe("layers pasted from another design app", () => {
	it("makes a laid out card a flex frame, with its words, its icon and its button", () => {
		const { layers, count, came } = read(CARD, [SQUARE])
		assert.strictEqual(count, 5)
		assert.isUndefined(whatCame(came))
		const [card] = layers
		assert.strictEqual(card?.name, "Card")
		const held = stylesOf(card)
		const said = {
			width: "320px",
			height: "fit-content",
			display: "flex",
			"flex-direction": "row",
			"column-gap": "12px",
			"align-items": "center",
			"justify-content": "flex-start",
			// its border takes a pixel of the room its padding had
			"padding-left": "15px",
			"padding-top": "11px",
			"border-top-width": "1px",
			"border-top-left-radius": "12px",
			"background-color": "#FFFFFF",
			"box-shadow": "0px 2px 8px 0px #00000033",
			"overflow-x": "hidden",
		}
		for (const [prop, value] of Object.entries(said)) {
			assert.strictEqual(held[prop], value, prop)
		}
		assert.deepStrictEqual(
			card?.inside.map((each) => [each.kind, each.name]),
			[
				["vector", "Icon"],
				["text", "Title"],
				["frame", "Button"],
			],
		)
		const [icon, title, button] = card?.inside ?? []
		assert.strictEqual(
			icon?.content,
			'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="#FF0000"><path d="M0 0L20 0L20 20L0 20Z" fill-rule="evenodd"/></svg>',
		)
		assert.strictEqual(stylesOf(icon)["width"], "20px")
		assert.strictEqual(title?.content, "Invite <Bea>\n& friends")
		const words = stylesOf(title)
		assert.strictEqual(words["flex-grow"], "1")
		assert.isUndefined(words["width"])
		assert.strictEqual(words["font-family"], '"Inter", system-ui, sans-serif')
		assert.strictEqual(words["font-weight"], "600")
		assert.strictEqual(words["line-height"], "24px")
		assert.strictEqual(words["letter-spacing"], "-0.02em")
		assert.strictEqual(words["color"], "#000000")
		assert.strictEqual(stylesOf(button)["width"], "fit-content")
		assert.strictEqual(button?.inside[0]?.content, "Send")
		assert.strictEqual(stylesOf(button?.inside[0])["white-space"], "pre")
	})

	it("puts what is on the page about the middle of what is shown, words in a frame of their own", () => {
		const { layers } = read(
			[
				node(2, 1, "FRAME", { size: { x: 100, y: 100 }, transform: at(5000, 5000) }),
				node(3, 1, "TEXT", {
					name: "Note",
					size: { x: 100, y: 20 },
					transform: at(5200, 5080),
					textData: { characters: "Beside it" },
				}),
			],
			[],
			{ _tag: "OnPage", middle: { x: 400, y: 300 } },
		)
		assert.deepStrictEqual(
			layers.map((each) => [each.kind, stylesOf(each)["left"], stylesOf(each)["top"]]),
			[
				["frame", "250px", "250px"],
				["frame", "450px", "330px"],
			],
		)
		assert.strictEqual(layers[1]?.inside[0]?.content, "Beside it")
	})

	it("keeps the layers of a frame that lays nothing out where they were, turned as they were", () => {
		const { layers } = read([
			node(2, 1, "FRAME", { size: { x: 200, y: 200 } }),
			node(3, 2, "RECTANGLE", { size: { x: 40, y: 20 }, transform: at(30, 50) }),
			// a quarter turn about its corner: its middle is at 50, 70
			node(4, 2, "RECTANGLE", {
				size: { x: 40, y: 20 },
				transform: { m00: 0, m01: -1, m02: 60, m10: 1, m11: 0, m12: 50 },
			}),
			node(5, 2, "ELLIPSE", { size: { x: 10, y: 10 }, transform: at(0, 0) }),
		])
		const [box, turned, round] = (layers[0]?.inside ?? []).map(stylesOf)
		assert.deepStrictEqual(
			[box?.["position"], box?.["left"], box?.["top"], box?.["width"]],
			["absolute", "30px", "50px", "40px"],
		)
		assert.deepStrictEqual(
			[turned?.["left"], turned?.["top"], turned?.["rotate"]],
			["30px", "60px", "90deg"],
		)
		assert.strictEqual(round?.["border-top-left-radius"], "50%")
	})

	it("leaves a picture's place for it, and says what did not come", () => {
		const { layers, came } = read([
			node(2, 1, "FRAME", { size: { x: 200, y: 200 }, fillPaints: [{ type: "IMAGE" }] }),
			node(3, 2, "RECTANGLE", {
				name: "Photo",
				size: { x: 40, y: 20 },
				fillPaints: [{ type: "IMAGE" }],
			}),
			node(4, 2, "RECTANGLE", { size: { x: 40, y: 20 }, visible: false }),
			node(5, 2, "RECTANGLE", { name: "Cut", size: { x: 40, y: 20 }, mask: true }),
		])
		assert.deepStrictEqual([came.pictures, came.masks], [2, ["Cut"]])
		assert.strictEqual(stylesOf(layers[0])["background-color"], "#D4D4D8")
		assert.deepStrictEqual(
			layers[0]?.inside.map((each) => [each.kind, each.name, each.hidden === true]),
			[
				["image", "Photo", false],
				["frame", "Rectangle", true],
			],
		)
		assert.strictEqual(
			whatCame(came),
			"2 pictures are placeholders: their files aren't on the clipboard. The mask Cut was left out.",
		)
		const nothing = {
			components: 0,
			tokens: 0,
			pictures: 0,
			copies: 0,
			masks: [],
			hidden: 0,
			plain: 0,
		}
		assert.isUndefined(whatCame(nothing))
		assert.strictEqual(
			whatCame({
				components: 1,
				tokens: 3,
				pictures: 0,
				copies: 2,
				masks: ["A", "B", "C"],
				hidden: 1,
				plain: 1,
			}),
			"1 component and 3 tokens came too. 2 instances are plain copies: their components weren't copied, or can't draw them. The masks A, B and 1 more were left out. A hidden layer was left out, as there are too many. A variable came as its plain value.",
		)
	})

	it("runs a gradient from where it started to where it ended", () => {
		const stops = [
			{ color: color(1, 0, 0), position: 0 },
			{ color: color(0, 0, 1), position: 1 },
		]
		const { layers } = read([
			node(2, 1, "RECTANGLE", {
				size: { x: 100, y: 50 },
				fillPaints: [
					...painted(1, 1, 1),
					// across the left half only
					{
						type: "GRADIENT_LINEAR",
						stops,
						transform: { m00: 2, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
					},
				],
			}),
		])
		const held = stylesOf(layers[0])
		assert.strictEqual(held["background-image"], "linear-gradient(90deg, #FF0000 0%, #0000FF 50%)")
		assert.strictEqual(held["background-color"], "#FFFFFF")
	})

	it("shows an instance as its component, with the words it changes", () => {
		const { layers, came } = read([
			node(2, 1, "INSTANCE", {
				name: "Save button",
				size: { x: 80, y: 32 },
				symbolData: {
					symbolID: id(4),
					symbolOverrides: [
						{ guidPath: { guids: [id(5)] }, textData: { characters: "Save" } },
						{ guidPath: { guids: [id(6)] }, visible: false },
					],
				},
			}),
			node(3, 0, "CANVAS", { internalOnly: true }),
			node(4, 3, "SYMBOL", {
				name: "Button",
				size: { x: 80, y: 32 },
				fillPaints: painted(0, 1, 0),
				stackMode: "HORIZONTAL",
			}),
			node(5, 4, "TEXT", { size: { x: 40, y: 16 }, textData: { characters: "Button" } }),
			node(6, 4, "TEXT", { size: { x: 40, y: 16 }, textData: { characters: "Badge" } }),
		])
		assert.strictEqual(layers.length, 1)
		assert.strictEqual(layers[0]?.name, "Save button")
		assert.strictEqual(stylesOf(layers[0])["background-color"], "#00FF00")
		assert.deepStrictEqual(
			layers[0]?.inside.map((each) => [each.content, each.hidden === true]),
			[
				["Save", false],
				["Badge", true],
			],
		)
		// its component was not copied with it
		assert.isUndefined(layers[0]?.instance)
		assert.deepStrictEqual([came.components, came.copies], [0, 1])
	})

	it("clips a group by a mask that is one plain shape under all it holds", () => {
		const under = (mask: Fields, group: Fields = {}) => {
			const { layers, came } = read(
				[
					node(2, 1, "FRAME", { size: { x: 100, y: 60 }, resizeToFit: true, ...group }),
					node(3, 2, "RECTANGLE", {
						name: "Cut",
						size: { x: 40, y: 20 },
						transform: at(10, 5),
						fillPaints: painted(0, 0, 0),
						mask: true,
						...mask,
					}),
					node(4, 2, "RECTANGLE", { size: { x: 100, y: 60 }, fillPaints: painted(1, 0, 0) }),
				],
				[SQUARE],
			)
			assert.lengthOf(layers[0]?.inside ?? [], 1)
			return stylesOf(layers[0])["clip-path"] ?? came.masks
		}
		assert.strictEqual(under({}), "inset(5px 50px 35px 10px)")
		assert.strictEqual(
			under({ cornerRadius: 8 }),
			"inset(5px 50px 35px 10px round 8px 8px 8px 8px)",
		)
		assert.strictEqual(under({ type: "ELLIPSE" }), "ellipse(20px 10px at 30px 15px)")
		assert.strictEqual(
			under({ type: "VECTOR", fillGeometry: [{ commandsBlob: 0, windingRule: "ODD" }] }),
			'path(evenodd, "M10 5L30 5L30 25L10 25Z")',
		)
		// one that fades, and one in a frame painted itself, cannot be a clip
		assert.deepStrictEqual(under({ opacity: 0.5 }), ["Cut"])
		assert.deepStrictEqual(under({}, { fillPaints: painted(1, 1, 1) }), ["Cut"])
	})

	it("lays layers over each other where the space between them was less than none", () => {
		const { layers } = read([
			node(2, 1, "FRAME", {
				size: { x: 60, y: 24 },
				stackMode: "HORIZONTAL",
				stackSpacing: -8,
			}),
			node(3, 2, "ELLIPSE", { size: { x: 24, y: 24 } }),
			node(4, 2, "ELLIPSE", { size: { x: 24, y: 24 } }),
		])
		assert.deepStrictEqual(
			layers[0]?.inside.map((each) => stylesOf(each)["margin-left"]),
			[undefined, "-8px"],
		)
		assert.strictEqual(stylesOf(layers[0])["column-gap"], "0px")
	})

	it("gives a drawing room for a stroke past its edge, its middle where it was", () => {
		const { layers } = read(
			[
				node(2, 1, "FRAME", { size: { x: 100, y: 100 } }),
				node(3, 2, "VECTOR", {
					size: { x: 20, y: 0 },
					transform: at(10, 40),
					strokePaints: painted(0, 0, 0),
					strokeWeight: 2,
					strokeGeometry: [{ commandsBlob: 0 }],
				}),
			],
			[outline([1, 0, -1], [2, 20, -1], [2, 20, 1], [2, 0, 1], [0])],
		)
		const [line] = layers[0]?.inside ?? []
		assert.include(line?.content ?? "", 'viewBox="-1 -1 22 2" fill="#000000"')
		const held = stylesOf(line)
		assert.deepStrictEqual(
			[held["left"], held["top"], held["width"], held["height"]],
			["9px", "39px", "22px", "2px"],
		)
	})

	it("finds the archive in what is pasted, and refuses more than a design takes at once", () => {
		const bytes = archive(CARD, [SQUARE])
		const html = onClipboard(bytes)
		assert.isTrue(mayHoldLayers(html))
		assert.deepStrictEqual(designArchive(html), bytes)
		// with a picture of them and no words, they are still what is pasted
		assert.isFalse(pastesPictures({ plain: "", rich: html }))
		assert.isFalse(mayHoldLayers("<p>Words</p>"))
		assert.isUndefined(tooMany({ html: "", count: 500 }))
		assert.match(tooMany({ html: "", count: 501 }) ?? "", /^That is 501 layers/u)
	})

	it("says so when nothing in it can be drawn", () => {
		assert.throws(() => copiedLayers(archive([]), { _tag: "Into" }), "Nothing in that paste")
	})
})

// ---- A design system, copied with what uses it ----------------------------------------------

const label = (n: number, parent: number, characters: string, fields: Fields = {}) =>
	node(n, parent, "TEXT", {
		name: "Label",
		size: { x: 40, y: 16 },
		fillPaints: painted(1, 1, 1),
		textAutoResize: "WIDTH_AND_HEIGHT",
		textData: { characters },
		...fields,
	})
const variable = (n: number, name: string, ...values: ReadonlyArray<Fields>) =>
	node(n, 40, "VARIABLE", {
		name,
		variableSetID: { guid: id(40) },
		variableDataValues: {
			entries: values.map((value, nth) => ({ modeID: id(50 + nth), variableData: { value } })),
		},
	})
const tied = (n: number) => ({ value: { alias: { guid: id(n) } } })
const SYSTEM = [
	node(2, 1, "FRAME", { name: "Buttons", size: { x: 400, y: 200 } }),
	node(3, 2, "SYMBOL", {
		name: "Button",
		size: { x: 80, y: 32 },
		transform: at(20, 20),
		fillPaints: [{ type: "SOLID", color: color(1, 0, 0), colorVar: tied(42) }],
		cornerRadius: 8,
		stackMode: "HORIZONTAL",
		stackHorizontalPadding: 12,
		variableConsumptionMap: {
			entries: [{ variableField: "CORNER_RADIUS", variableData: tied(43) }],
		},
	}),
	label(4, 3, "Button"),
	node(5, 3, "RECTANGLE", {
		name: "Dot",
		size: { x: 8, y: 8 },
		fillPaints: painted(0, 1, 0),
		visible: false,
	}),
	node(6, 2, "INSTANCE", {
		name: "Plain",
		size: { x: 80, y: 32 },
		transform: at(20, 80),
		symbolData: { symbolID: id(3) },
	}),
	node(7, 2, "INSTANCE", {
		name: "Changed",
		size: { x: 120, y: 32 },
		transform: at(120, 80),
		fillPaints: painted(0, 0, 1),
		symbolData: {
			symbolID: id(3),
			symbolOverrides: [
				{
					guidPath: { guids: [id(4)] },
					textData: { characters: "Save" },
					fillPaints: painted(0, 0, 0),
				},
				{ guidPath: { guids: [id(5)] }, visible: true },
			],
		},
	}),
	node(39, 0, "CANVAS", { internalOnly: true }),
	node(40, 39, "VARIABLE_SET", {
		variableSetModes: [
			{ id: id(50), name: "Light", sortPosition: "a" },
			{ id: id(51), name: "Dark", sortPosition: "b" },
			{ id: id(52), name: "Brand B", sortPosition: "c" },
		],
	}),
	variable(
		41,
		"Red/500",
		{ colorValue: color(1, 0, 0) },
		{ colorValue: color(0.5, 0, 0) },
		{ colorValue: color(0, 1, 0) },
	),
	variable(42, "Color/Brand", { alias: { guid: id(41) } }),
	variable(43, "Card", { floatValue: 8 }),
]

describe("a design system pasted with what uses it", () => {
	it("is its component, live instances and tokens, in one undo", async () => {
		const { board, layer } = seeded()
		const html = onClipboard(archive(SYSTEM))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Here" })).toExist()
			yield* page.mounted(Track, { _tag: "Pasted", html, near: "here" })
			yield* page.expect(Locator.text("1 component and 3 tokens came too.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const canvas = board.designs.canvas("f")
		const named = (name: string) => [...canvas.layers.values()].find((each) => each.name === name)
		const button = named("Button")
		assert.isTrue(button?.component)
		assert.strictEqual(button?.styles.get("background-color"), "var(--color-brand)")
		assert.strictEqual(button?.styles.get("border-top-left-radius"), "var(--radius-card)")
		assert.isTrue(named("Dot")?.hidden)
		assert.deepStrictEqual(
			[...canvas.tokens.values()]
				.map(({ name, value, dark, modes }) => ({ name, value, dark, modes }))
				.toSorted((one, other) => (one.name < other.name ? -1 : 1)),
			[
				{
					name: "color-brand",
					value: "var(--color-red-500)",
					dark: undefined,
					modes: undefined,
				},
				{
					name: "color-red-500",
					value: "#FF0000",
					dark: "#800000",
					modes: { "brand-b": "#00FF00" },
				},
				{ name: "radius-card", value: "8px", dark: undefined, modes: undefined },
			],
		)
		const shown = (name: string) => {
			const instance = named(name)
			assert.strictEqual(instance?.master, button?.id)
			const drawn = drawnOf(canvas, instance?.id ?? "")
			const parts = [...drawn.layers.values()].filter((each) => each.parent === instance?.id)
			return [
				drawn.layers.get(instance?.id ?? "")?.styles.get("background-color"),
				...parts.map((each) => [each.name, each.content, each.styles.get("color"), each.hidden]),
			]
		}
		assert.deepStrictEqual(shown("Plain"), [
			"var(--color-brand)",
			["Label", "Button", "#FFFFFF", false],
			["Dot", "", undefined, true],
		])
		assert.deepStrictEqual(shown("Changed"), [
			"#0000FF",
			["Label", "Save", "#000000", false],
			["Dot", "", undefined, false],
		])
		const edit = board.history("doc", "f").findLast((line) => line.field === "canvas")
		board.undo(edit?.seq ?? 0, person(BEA, 90), "u")
		assert.deepStrictEqual(
			[...board.designs.canvas("f").layers.values()]
				.filter((each) => !each.deleted)
				.map((each) => each.name),
			["Here"],
		)
	})

	it("keeps a value whose variable would draw another, and names tokens by the mode drawn in", () => {
		const { layers, html, came } = read([
			node(2, 1, "FRAME", {
				name: "Night",
				size: { x: 80, y: 32 },
				fillPaints: [{ type: "SOLID", color: color(0.5, 0, 0), colorVar: tied(42) }],
				variableModeBySetMap: {
					entries: [{ variableSetID: { guid: id(40) }, variableModeID: id(51) }],
				},
			}),
			node(3, 2, "RECTANGLE", {
				size: { x: 8, y: 8 },
				fillPaints: [{ type: "SOLID", color: color(0, 0, 1), colorVar: tied(42) }],
			}),
			...SYSTEM.slice(6),
		])
		assert.strictEqual(stylesOf(layers[0])["background-color"], "var(--color-brand)")
		assert.strictEqual(stylesOf(layers[0])["mode"], "dark")
		assert.strictEqual(stylesOf(layers[0]?.inside[0])["background-color"], "#0000FF")
		assert.deepStrictEqual([came.tokens, came.plain], [2, 1])
		assert.include(html, "--color-red-500: #FF0000;")
	})

	it("shows another component where an instance's own was swapped for it", () => {
		const { layers, came } = read([
			node(2, 1, "SYMBOL", { name: "Star", size: { x: 10, y: 10 }, fillPaints: painted(1, 0, 0) }),
			label(3, 2, "s"),
			node(4, 1, "SYMBOL", { name: "Moon", size: { x: 20, y: 20 }, fillPaints: painted(0, 1, 0) }),
			label(5, 4, "m"),
			node(6, 1, "SYMBOL", { name: "Row", size: { x: 90, y: 20 } }),
			node(7, 6, "INSTANCE", {
				name: "Icon",
				size: { x: 10, y: 10 },
				symbolData: { symbolID: id(2) },
			}),
			node(8, 1, "INSTANCE", {
				name: "Used",
				size: { x: 90, y: 20 },
				symbolData: {
					symbolID: id(6),
					symbolOverrides: [{ guidPath: { guids: [id(7)] }, overriddenSymbolID: id(4) }],
				},
			}),
		])
		assert.deepStrictEqual([came.components, came.copies], [3, 0])
		const used = layers.find((each) => each.name === "Used")
		assert.strictEqual(used?.instance?.overrides?.["1:7"]?.master, "1:4")
	})

	it("comes without its hidden layers when it is too many with them", () => {
		const { came, count } = read([
			node(2, 1, "FRAME", { size: { x: 80, y: 32 } }),
			node(3, 2, "RECTANGLE", { size: { x: 8, y: 8 } }),
			...Array.from({ length: 600 }, (_, nth) =>
				node(100 + nth, 2, "RECTANGLE", { size: { x: 8, y: 8 }, visible: false }),
			),
		])
		assert.deepStrictEqual([count, came.hidden], [2, 600])
	})
})
