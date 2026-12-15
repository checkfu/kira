import { assert, describe, it } from "vitest"
import { carriedIn, fontChanges, weightsOf } from "../src/design/Fonts.ts"
import {
	featureName,
	isOn,
	readSettings,
	switched,
	withSetting,
} from "../src/design/FontSettings.ts"
import { BroughtFont } from "../src/kira/DesignFonts.ts"

const stored = (file: string, family: string, weight: string) =>
	BroughtFont.Stored({
		name: `${file}.ttf`,
		file,
		read:
			family === ""
				? null
				: { family, weight, style: "normal", axes: [], features: [{ tag: "tnum", name: "" }] },
	})
const face = (file: string, weight: string) =>
	({ file: `/api/files/${file}`, weight, style: "normal" }) as const
const made = (...files: ReadonlyArray<ReturnType<typeof face>>) => ({
	files,
	axes: [],
	features: [],
})

describe("the fonts a design carries", () => {
	it("go together by the family their files say, the lightest first", () => {
		const changes = fontChanges(
			[],
			[stored("b", "Brand", "700"), stored("a", "Brand", "300"), stored("My_Font", "", "")],
		)
		assert.deepStrictEqual(
			changes.map((change) =>
				change._tag === "SetFont"
					? [change.family, change.file, change.faces?.files.map((each) => each.weight)]
					: [],
			),
			[
				["Brand", "/api/files/a", ["300", "700"]],
				["My Font", "/api/files/My_Font", undefined],
			],
		)
	})

	it("join those of the family already there, one in place of the same weight", () => {
		const held = { family: "Brand", file: "/api/files/old", deleted: false }
		const [unread] = fontChanges([held], [stored("b", "Brand", "700")])
		assert.deepInclude(unread, {
			faces: {
				...made(face("old", "400"), face("b", "700")),
				features: [{ tag: "tnum", name: "" }],
			},
			before: "/api/files/old",
			beforeFaces: null,
		})
		const read = { ...held, faces: made(face("old", "400")) }
		const [again] = fontChanges([read], [stored("new", "Brand", "400")])
		assert.deepInclude(again, { file: "/api/files/new", beforeFaces: read.faces })
	})

	it("offer the weights they have", () => {
		const font = (...files: ReadonlyArray<ReturnType<typeof face>>) => ({
			family: "Brand",
			faces: made(...files),
		})
		assert.deepStrictEqual(weightsOf(font(face("a", "350"), face("b", "700"))), ["350", "700"])
		assert.deepStrictEqual(weightsOf(font(face("a", "200 500"))), ["200", "300", "400", "500"])
		assert.include(weightsOf(undefined), "600")
		assert.strictEqual(carriedIn('"brand", serif', [font()])?.family, "Brand")
		assert.isUndefined(carriedIn("Georgia, serif", [font()]))
	})
})

describe("a font's own settings", () => {
	it("are read and changed one at a time", () => {
		assert.deepStrictEqual(
			[...readSettings(`"wdth" 80.5, 'slnt' -5`)],
			[
				["wdth", 80.5],
				["slnt", -5],
			],
		)
		assert.strictEqual(withSetting('"wdth" 80', "slnt", -5), '"wdth" 80, "slnt" -5')
		assert.strictEqual(withSetting('"wdth" 80', "wdth", null), "")
	})

	it("switch a feature, and leave out what a browser does anyway", () => {
		assert.strictEqual(switched("", "tnum"), '"tnum" 1')
		assert.strictEqual(switched('"tnum" on', "tnum"), "")
		assert.strictEqual(switched("", "liga"), '"liga" 0')
		assert.strictEqual(switched('"liga" 0, "tnum" 1', "liga"), '"tnum" 1')
		assert.isTrue(isOn(readSettings('"ss01"'), "ss01"))
	})

	it("are called by the font's name for them first", () => {
		assert.strictEqual(featureName({ tag: "ss01", name: "Open digits" }), "Open digits")
		assert.strictEqual(featureName({ tag: "ss02", name: "" }), "Set 2")
		assert.strictEqual(featureName({ tag: "tnum", name: "" }), "Digits of one width")
	})
})
