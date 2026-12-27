import { applyAll, empty } from "@kira/board/Canvas"
import type { Canvas } from "@kira/board/Canvas"
import { FIRST_PAGE } from "@kira/board/Designs"
import { drawnOf } from "@kira/board/Instances"
import { strToU8, zipSync } from "fflate"
import { assert, describe, it } from "vitest"
import { reportOf, withPictures } from "../src/design/OpenedAs.ts"
import type { MadeDesign } from "../src/design/OpenedAs.ts"
import { openedFile } from "../src/design/OpenedFile.ts"
import { at, color, id, node, painted, PICTURE, PNG, savedFile } from "./designArchive.ts"
import type { Fields } from "./designArchive.ts"

// A design file saved from another app, opened as new designs: the file is made here (designArchive.ts),
// put together as a real one was seen to be.

const picture = (mode: string, more: Fields = {}) => [
	{
		type: "IMAGE",
		image: {
			hash: Uint8Array.from(PICTURE.match(/../gu) ?? [], (pair) => Number.parseInt(pair, 16)),
		},
		imageScaleMode: mode,
		...more,
	},
]

/** A page of components, one that uses them, and one with nothing on it. */
const FILE = [
	node(2, 1, "FRAME", { name: "Parts", size: { x: 400, y: 200 }, transform: at(-300, 40) }),
	node(3, 2, "SYMBOL", {
		name: "Button",
		size: { x: 80, y: 32 },
		fillPaints: [
			{
				type: "SOLID",
				color: color(1, 0, 0),
				colorVar: { value: { alias: { guid: id(41) } } },
			},
		],
	}),
	node(4, 3, "TEXT", {
		name: "Words",
		size: { x: 40, y: 20 },
		fillPaints: painted(1, 1, 1),
		fontName: { family: "Lato", style: "Regular" },
		textData: { characters: "Go" },
	}),
	node(10, 0, "CANVAS", { name: "Home", backgroundColor: color(1, 1, 1) }),
	node(11, 10, "FRAME", { name: "Screen", size: { x: 390, y: 800 }, transform: at(100, 0) }),
	node(12, 11, "INSTANCE", {
		name: "Save",
		size: { x: 80, y: 32 },
		symbolData: {
			symbolID: id(3),
			symbolOverrides: [{ guidPath: { guids: [id(4)] }, textData: { characters: "Save" } }],
		},
	}),
	node(13, 11, "RECTANGLE", {
		name: "Photo",
		size: { x: 200, y: 100 },
		fillPaints: picture("FILL"),
	}),
	node(14, 11, "FRAME", {
		name: "Cropped",
		size: { x: 100, y: 100 },
		fillPaints: picture("STRETCH", {
			transform: { m00: 0.5, m01: 0, m02: 0.25, m10: 0, m11: 0.5, m12: 0.5 },
		}),
	}),
	node(20, 0, "CANVAS", { name: "---" }),
	node(39, 0, "CANVAS", { internalOnly: true }),
	node(40, 39, "VARIABLE_SET", {
		variableSetModes: [
			{ id: id(50), name: "Light", sortPosition: "a" },
			{ id: id(51), name: "Dark", sortPosition: "b" },
		],
	}),
	node(41, 40, "VARIABLE", {
		name: "Brand",
		variableSetID: { guid: id(40) },
		variableDataValues: {
			entries: [
				{ modeID: id(50), variableData: { value: { colorValue: color(1, 0, 0) } } },
				{ modeID: id(51), variableData: { value: { colorValue: color(0, 0, 1) } } },
			],
		},
	}),
]

const NEW: Canvas = {
	...empty,
	pages: new Map([[FIRST_PAGE, { id: FIRST_PAGE, name: "Page 1", place: "i", deleted: false }]]),
}

/** The design as the board has it once every call is made; none of its changes may be refused. */
const landed = (
	design: MadeDesign | undefined,
	kept = new Map([[PICTURE, "/api/files/file_1"]]),
) => {
	let canvas = NEW
	for (const ops of design?.calls ?? []) {
		const next = applyAll(
			canvas,
			withPictures(ops, kept),
			(address) => address === "/api/files/file_1",
		)
		assert.deepStrictEqual(
			next.outcomes.filter((outcome) => outcome !== "applied"),
			[],
		)
		canvas = next.canvas
	}
	return {
		canvas,
		named: (name: string) => [...canvas.layers.values()].find((each) => each.name === name),
	}
}
const every = (file: ReturnType<typeof openedFile>) =>
	file.designs(file.summary.pages.map((page) => page.id))

describe("a design file saved from another app", () => {
	it("says what is in it before anything is made", () => {
		const { summary } = openedFile(savedFile(FILE))
		assert.deepStrictEqual(
			summary.pages.map(({ name, layers }) => ({ name, layers })),
			[
				{ name: "Page", layers: 3 },
				{ name: "Home", layers: 5 },
				{ name: "---", layers: 0 },
			],
		)
		assert.deepStrictEqual(summary.fonts, ["Lato"])
		assert.isTrue(summary.pages.every((page) => page.fills < 0.01))
	})

	it("is one design, its pages, tokens, pictures and live instances across pages", () => {
		const designs = every(openedFile(savedFile(FILE)))
		assert.strictEqual(designs.length, 1)
		const { canvas, named } = landed(designs[0])
		assert.deepStrictEqual(
			[...canvas.pages.values()].map(({ name, background }) => ({ name, background })),
			[
				{ name: "Page", background: undefined },
				{ name: "Home", background: "#FFFFFF" },
				{ name: "---", background: undefined },
			],
		)
		const button = named("Button")
		const save = named("Save")
		assert.isTrue(button?.component)
		assert.strictEqual(save?.master, button?.id)
		assert.deepStrictEqual(
			[...drawnOf(canvas, save?.id ?? "").layers.values()].flatMap((each) =>
				each.kind === "text" ? [each.content] : [],
			),
			["Save"],
		)
		assert.strictEqual(button?.styles.get("background-color"), "var(--color-brand)")
		assert.strictEqual(canvas.tokens.get("color-brand")?.dark, "#0000FF")
		assert.strictEqual(named("Photo")?.content, "/api/files/file_1")
		assert.strictEqual(named("Photo")?.styles.get("object-fit"), "cover")
		assert.strictEqual(named("Cropped")?.styles.get("background-image"), 'url("/api/files/file_1")')
		assert.strictEqual(named("Cropped")?.styles.get("background-size"), "200% 200%")
		assert.strictEqual(named("Cropped")?.styles.get("background-position"), "50% 100%")
		assert.strictEqual(named("Screen")?.styles.get("left"), "100px")
	})

	it("keeps a page's mode on its top frames unless they choose their own", () => {
		const inMode = (mode: number) => ({
			entries: [{ variableSetID: { guid: id(40) }, variableModeID: id(mode) }],
		})
		const blue = {
			type: "SOLID",
			color: color(0, 0, 1),
			colorVar: { value: { alias: { guid: id(41) } } },
		}
		const file = savedFile([
			...FILE,
			node(60, 0, "CANVAS", { name: "Night", variableModeBySetMap: inMode(51) }),
			node(61, 60, "FRAME", { name: "Dark", fillPaints: [blue] }),
			node(62, 60, "RECTANGLE", { name: "Swatch", fillPaints: [blue] }),
			node(63, 60, "FRAME", { name: "Day", variableModeBySetMap: inMode(50) }),
			node(64, 60, "TEXT", {
				name: "Label",
				textData: { characters: "Caption" },
				fillPaints: [blue],
			}),
		])
		const { named, canvas } = landed(every(openedFile(file))[0])
		for (const name of ["Dark", "Swatch"]) {
			assert.strictEqual(named(name)?.styles.get("mode"), "dark")
			assert.strictEqual(named(name)?.styles.get("background-color"), "var(--color-brand)")
		}
		assert.isUndefined(named("Day")?.styles.get("mode"))
		assert.strictEqual(named("Label")?.styles.get("mode"), "dark")
		assert.strictEqual(
			[...canvas.layers.values()].find((layer) => layer.content === "Caption")?.styles.get("color"),
			"var(--color-brand)",
		)
	})

	it("is drawn with a picture gray that the board did not take", () => {
		const [design] = every(openedFile(savedFile(FILE)))
		const { named } = landed(design, new Map())
		assert.strictEqual(named("Photo")?.content, "")
		assert.include(named("Cropped")?.styles.get("background-image"), "#D4D4D8")
	})

	it("opens only the pages picked, an instance as plain layers without its component", () => {
		const file = openedFile(savedFile(FILE))
		const home = file.summary.pages.find((page) => page.name === "Home")
		const [design] = file.designs([home?.id ?? ""])
		assert.strictEqual(design?.report.copies, 1)
		assert.strictEqual(landed(design).canvas.pages.size, 1)
	})

	it("is as many designs as it takes, cut between pages, in calls that each take", () => {
		const words = "wide ".repeat(400)
		const page = (n: number) => [
			node(n, 0, "CANVAS", { name: `Page ${n}` }),
			...Array.from({ length: 300 }, (_, nth) =>
				node(n * 1000 + nth, n, "TEXT", {
					name: "Text",
					size: { x: 40, y: 20 },
					fillPaints: painted(0, 0, 0),
					textData: { characters: words },
				}),
			),
		]
		const designs = every(openedFile(savedFile([...page(10), ...page(11)])))
		assert.deepStrictEqual(
			designs.map((design) => design.report.layers),
			[600, 600],
		)
		for (const design of designs) {
			assert.isTrue(design.calls.every((ops) => ops.length <= 500))
			landed(design)
		}
	})

	it("is refused in words when it is damaged, or no design file", () => {
		assert.throws(() => openedFile(savedFile(FILE).slice(0, 900)), "damaged or cut short")
		assert.throws(() => openedFile(strToU8("hello, this is a letter")), "isn't a design file")
		assert.throws(() => openedFile(zipSync({ "word.xml": PNG })), "isn't a design file")
	})

	it("says what did not come as it was", () => {
		const [design] = every(openedFile(savedFile(FILE)))
		const said = reportOf("System.abc", design?.report ?? assert.fail("no design"), {
			lost: 1,
			fonts: ["Lato"],
			refused: 0,
		})
		assert.include(said, "Opened from System.abc: 3 pages")
		assert.include(said, "- 1 picture came as gray")
		assert.include(said, "- Fonts to bring to this design yourself: Lato.")
	})
})
