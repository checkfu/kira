import { modeRenamed } from "@kira/board/Canvas"
import { FIRST_PAGE } from "@kira/board/Designs"
import { person } from "@kira/board/Values"
import { Effect, Layer } from "effect"
import { TestClock } from "effect/testing"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { givenUp, LeaveOnEscape, leftBy } from "../src/design/LeaveField.ts"
import { assert, describe, it, vi } from "vitest"
import { ComputerFontsTold, ListComputerFonts } from "../src/kira/ComputerFonts.ts"
import { BringFonts, BroughtFont, GoogleFonts } from "../src/kira/DesignFonts.ts"
import { colorsIn, grouped, ungrouped } from "../src/design/Layers.ts"
import { linkAt, presented } from "../src/design/Present.ts"
import { colorValues } from "../src/ui/uicontext/components/tokenValues.ts"
import { homeFor, TOOL_KEYS } from "../src/design/DesignPageRead.ts"
import { Track } from "../src/design/StageTrack.ts"
import { TypeWords } from "../src/design/TypeWords.ts"
import { DESIGN_KEYS, pressOf } from "../src/design/Keys.ts"
import { BEA, beaIsMember, world } from "./world.ts"
import {
	File,
	inTrail,
	press,
	linking,
	seeded,
	read,
	holding,
	others,
	canvasLines,
	canvasText,
	plain,
	styled,
	held,
	KEY_CODES,
	layerRow,
	tokensOfKind,
	tokenField,
} from "./designFile.ts"

// A design file's page on a real board, in parts of its own so the parts run side by side
// (designFile.ts has what they share).
describe("a design file's page", () => {
	it("copies a layer's look and puts it on another, by the keys", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.keydown(canvas, "ç", { meta: true, alt: true, code: "KeyC" })
			yield* page.click(HtmlLocator.role("button", { name: /^Hello there/ }))
			yield* page.keydown(canvas, "√", { meta: true, alt: true, code: "KeyV" })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		// the title now looks as the card did: its own color and size gone, the card's taken
		assert.deepStrictEqual(read(board).find((each) => each.id === "title")?.styles, {
			display: "flex",
			"background-color": "#ffffff",
		})
	})

	it("offers the design's own colors in a picker, the most used first", async () => {
		assert.deepStrictEqual(
			colorsIn([
				styled("a", { color: "#FF0000", "background-color": "#ffffff" }),
				styled("b", { "border-top-color": "#ff0000", "font-size": "12px" }),
				styled("c", { color: "red", "background-color": "#00ff0080" }),
				styled("d", { color: "#123456" }, true),
			]),
			["#ff0000", "#00ff0080", "#ffffff"],
		)
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Pick background" }))
			// the title's red and the card's white are there to pick again
			yield* page.expect(HtmlLocator.role("button", { name: "red" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "#ffffff" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("puts the picked layers beside each other in a frame where the first stood", () => {
		const layers = [
			plain("a", "frame", null, "i"),
			plain("x", "text", "a", "a"),
			plain("b", "text", "a", "b"),
			plain("c", "text", "a", "c"),
			{ ...plain("d", "text", "a", "d"), locked: false },
			{ ...plain("e", "text", "a", "e"), locked: true },
			plain("f", "text", "x", "a"),
		]
		const grouping = grouped(layers, ["d", "b", "e", "f"])
		assert.deepStrictEqual(grouping?.home, { parent: "a" })
		assert.deepStrictEqual(grouping?.direction, "column")
		// in their order, and not the locked one nor one held elsewhere
		assert.deepStrictEqual(
			grouping?.members.map((member) => member.layer),
			["b", "d"],
		)
		assert.ok(grouping !== undefined && grouping.place > "a" && grouping.place < "b")
		assert.deepStrictEqual(grouped(layers, ["e"]), undefined)
		// frames straight on a page are grouped as a row
		assert.deepStrictEqual(grouped(layers, ["a"])?.direction, "row")
	})

	it("takes a frame apart: what it held goes where it stood", () => {
		const layers = [
			plain("a", "frame", null, "i"),
			plain("g", "frame", "a", "b"),
			plain("n", "text", "a", "c"),
			plain("b", "text", "g", "a"),
			plain("d", "text", "g", "b"),
		]
		const changes = ungrouped(layers, "g")
		assert.deepStrictEqual(
			changes.map((change) => [change._tag, "layer" in change ? change.layer : ""]),
			[
				["MoveLayer", "b"],
				["MoveLayer", "d"],
				["Ungroup", "g"],
			],
		)
		const places = changes.flatMap((change) => (change._tag === "MoveLayer" ? [change.place] : []))
		assert.ok(places[0]! > "b" && places[0]! < places[1]! && places[1]! < "c")
		assert.deepStrictEqual(ungrouped(layers, "n"), [])
		assert.deepStrictEqual(ungrouped(layers.slice(0, 3), "g"), [])
	})

	it("only releases frames onto a page, or leaves the whole group alone", () => {
		const frames = [plain("g", "frame", null, "i"), plain("a", "frame", "g", "a")]
		const text = plain("t", "text", "g", "b")
		assert.deepStrictEqual(ungrouped([...frames, text], "g"), [])
		const changes = ungrouped([...frames, { ...text, deleted: true }], "g")
		assert.strictEqual(changes.length, 2)
		assert.strictEqual(changes[0]?._tag, "MoveLayer")
	})

	it("keeps every layer when another arrives while Ungroup is on its way", async () => {
		const { state, wait, letGo } = holding()
		const { board, layer } = seeded(wait)
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Hello there"))
			yield* page.keydown(canvas, "A", { shift: true, code: "KeyA" })
			const frame = read(board).find((each) => each.id === "title")?.parent ?? ""
			assert.notStrictEqual(frame, "card")
			state.on = true
			yield* page.keydown(canvas, "G", { meta: true, shift: true, code: "KeyG" })
			board.designs.edit(
				"f",
				0,
				[
					{
						id: "arrival",
						_tag: "AddLayer",
						layer: "note",
						kind: "text",
						home: { parent: frame },
						place: "v",
						content: "New note",
					},
				],
				person(BEA, 45),
			)
			const before = read(board)
			yield* letGo
			yield* page.expect(layerRow("New note")).toExist()
			assert.deepStrictEqual(read(board), before)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("wraps in a frame by the keys, and takes the frame apart again", async () => {
		const { board, layer } = seeded()
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		const title = () => read(board).find((each) => each.id === "title")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: /^Hello there/ }))
			yield* page.keydown(canvas, "A", { shift: true, code: "KeyA" })
			const around = read(board).find((each) => each.id === title()?.parent)
			assert.deepStrictEqual([around?.name, around?.parent], ["Frame", "card"])
			assert.strictEqual(around?.styles["display"], "flex")
			// the new frame is what is picked
			yield* page.keydown(canvas, "G", { meta: true, shift: true, code: "KeyG" })
			assert.strictEqual(title()?.parent, "card")
			assert.ok(!read(board).some((each) => each.id === around?.id && each.deleted !== true))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("lines a flex frame's layers up by one square, and sets its direction, wrap and clip", async () => {
		const { board, layer } = seeded()
		const card = () => read(board).find((each) => each.id === "card")?.styles ?? {}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Card"))
			yield* page.click(HtmlLocator.role("radio", { name: "↓" }))
			yield* page.click(HtmlLocator.role("button", { name: "Bottom center" }))
			assert.deepInclude(card(), {
				"flex-direction": "column",
				"justify-content": "flex-end",
				"align-items": "center",
			})
			yield* page
				.expect(HtmlLocator.role("button", { name: "Bottom center" }))
				.toHaveAttribute("aria-pressed", "true")
			yield* page.click(HtmlLocator.role("switch", { name: "Space between" }))
			yield* page.click(HtmlLocator.role("switch", { name: "Wrap" }))
			yield* page.click(HtmlLocator.role("switch", { name: "Clip content" }))
			assert.deepInclude(card(), {
				"justify-content": "space-between",
				"flex-wrap": "wrap",
				"overflow-x": "hidden",
				"overflow-y": "hidden",
			})
			yield* page.keydown(HtmlLocator.role("application", { name: "Canvas" }), "ç", {
				code: "KeyC",
				alt: true,
			})
			yield* TestHost.settle
			assert.isUndefined(card()["overflow-x"])
			// and it can stop laying them out
			yield* page.click(HtmlLocator.role("radio", { name: "Freeform" }))
			assert.strictEqual(card()["display"], "block")
			yield* page.expect(HtmlLocator.role("button", { name: "Bottom center" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("stops a frame laying its layers out and starts it again, each time by one key", async () => {
		const { board, layer } = seeded()
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		const styles = (id: string) => read(board).find((each) => each.id === id)?.styles ?? {}
		const spot = { layer: "title", left: 16, top: 24, width: 90, height: 20 }
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Card"))
			yield* page.mounted(Track, {
				_tag: "MeasuredSpots",
				spots: [],
				held: {
					frame: "card",
					width: 390,
					height: 844,
					inner: { width: 390, height: 844 },
					spots: [{ ...spot, wide: false, tall: false, slot: null }],
				},
			})
			yield* page.keydown(canvas, "Å", { shift: true, alt: true, code: "KeyA" })
			assert.strictEqual(styles("card")["display"], "block")
			assert.deepInclude(styles("title"), { position: "absolute", left: "16px", top: "24px" })
			yield* page.keydown(canvas, "A", { shift: true, code: "KeyA" })
			assert.deepInclude(styles("card"), {
				display: "flex",
				"padding-left": "16px",
				"padding-top": "24px",
			})
			assert.isUndefined(styles("title")["position"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("makes a color token, and a picker puts it on a layer by its name", async () => {
		const { board, layer } = seeded()
		const tokens = () =>
			board.designs
				.edit("f", 0, [], person(BEA, 9))
				.tokens.map((token) => `${token.name}=${token.value}`)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			// each add is a + at the end of its section's heading, named for those who cannot see it,
			// not a row of its own words under an empty section
			for (const [section, name] of [
				["Color tokens", "New color token"],
				["Spacing tokens", "New spacing token"],
				["Text styles", "New text style"],
			] as const) {
				yield* page
					.expect(
						Locator.inside(
							HtmlLocator.role("region", { name: section }),
							HtmlLocator.role("button", { name }),
						),
					)
					.toExist()
				yield* page.expect(Locator.text(name)).toBeAbsent()
			}
			yield* page.expect(HtmlLocator.label("Add a font")).toExist()
			yield* page.expect(Locator.text("Add a font")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "New color token" }))
			yield* page.change(HtmlLocator.label("Token color-1"), "#ff8800")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(tokens(), ["color-1=#ff8800"])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Pick background" }))
			yield* page.click(HtmlLocator.role("button", { name: "color-1" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(
			read(board).find((each) => each.id === "card")?.styles["background-color"],
			"var(--color-1)",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			yield* page.click(HtmlLocator.role("button", { name: "Actions for color-1" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Delete" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(tokens(), [])
	})

	it("keeps tokens by kind in the Theme tab, and one renamed is followed by what names it", async () => {
		const { board, layer } = seeded()
		const tokens = () =>
			board.designs
				.edit("f", 0, [], person(BEA, 9))
				.tokens.filter((token) => !token.deleted)
				.map((token) => `${token.name}=${token.value}`)
				.toSorted()
		board.designs.edit(
			"f",
			0,
			[
				{ id: "t1", _tag: "SetToken", token: "brand", value: "#ff8800" },
				{ id: "t2", _tag: "SetToken", token: "radius-card", value: "12px" },
				{ id: "t3", _tag: "SetToken", token: "accent", value: "var(--brand)" },
				{
					id: "t4",
					_tag: "SetStyle",
					layer: "card",
					prop: "background-color",
					value: "var(--brand)",
				},
				{
					id: "t5",
					_tag: "SetLayer",
					layer: "title",
					slot: "content",
					value: "Hello there",
					runs: [{ from: 0, to: 5, styles: { color: "var(--brand)" } }],
				},
				{ id: "t6", _tag: "SetToken", token: "big", value: "28px" },
				{
					id: "t7",
					_tag: "SetTextStyle",
					style: "title",
					value: {
						fontFamily: "Inter",
						fontSize: "var(--big)",
						fontWeight: "600",
						lineHeight: "1.2",
						letterSpacing: "0px",
					},
				},
				{ id: "t8", _tag: "SetLayer", layer: "title", slot: "textStyle", value: "title" },
			],
			person(BEA, 32),
		)
		const canvas = HtmlLocator.role("application")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.keydown(canvas, "™", { code: "Digit2", alt: true })
			yield* page.expect(HtmlLocator.role("complementary", { name: "Theme" })).toExist()
			// a kind is told by the name, and for one that tells none, by the value
			yield* page.expect(tokenField("Color", "Token brand")).toExist()
			yield* page.expect(tokenField("Color", "Token accent")).toExist()
			yield* page.expect(tokenField("Radius", "Token radius-card")).toHaveValue("12px")
			yield* page.click(HtmlLocator.role("button", { name: "New spacing token" }))
			yield* page.expect(tokenField("Spacing", "Token spacing-1")).toHaveValue("16px")
			yield* page.click(HtmlLocator.role("button", { name: "Actions for radius-card" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Duplicate" }))
			yield* page.expect(tokenField("Radius", "Token radius-card-1")).toHaveValue("12px")
			yield* page.change(HtmlLocator.label("Name of brand"), "--color-brand")
			yield* page.expect(tokenField("Color", "Token color-brand")).toHaveValue("#ff8800")
			yield* page.expect(HtmlLocator.label("Token brand", { exact: true })).toBeAbsent()
			// one no name and no value says the kind of is listed last, and named into a kind
			yield* page.change(
				Locator.inside(tokensOfKind("Other"), HtmlLocator.label("Name of big")),
				"text-big",
			)
			yield* page.expect(tokenField("Font size", "Token text-big")).toHaveValue("28px")
			// a name another has, or none could have, is said and not taken
			yield* page.change(HtmlLocator.label("Name of color-brand"), "accent")
			yield* page.expect(Locator.text("There is a token named accent already.")).toExist()
			yield* page.type(HtmlLocator.label("Find in the theme"), "radius")
			yield* page.expect(tokensOfKind("Radius")).toExist()
			yield* page.expect(tokensOfKind("Color")).toBeAbsent()
			yield* page.keydown(canvas, "¡", { code: "Digit1", alt: true })
			yield* page.expect(HtmlLocator.role("complementary", { name: "Pages and layers" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(tokens(), [
			"accent=var(--color-brand)",
			"color-brand=#ff8800",
			"radius-card-1=12px",
			"radius-card=12px",
			"spacing-1=16px",
			"text-big=28px",
		])
		const title = read(board).find((each) => each.id === "title")
		assert.deepStrictEqual(title?.runs, [
			{ from: 0, to: 5, styles: { color: "var(--color-brand)" } },
		])
		// its type is the style's still
		assert.deepStrictEqual(
			[title?.textStyle, title?.styles["font-size"]],
			["title", "var(--text-big)"],
		)
		assert.strictEqual(
			read(board).find((each) => each.id === "card")?.styles["background-color"],
			"var(--color-brand)",
		)
	})

	it("says what a token is for, and copies and pastes the theme as CSS", async () => {
		const { board, layer } = seeded()
		const tokens = () =>
			board.designs
				.edit("f", 0, [], person(BEA, 9))
				.tokens.map(({ name, value, description }) => [name, value, description])
		board.designs.edit(
			"f",
			0,
			[
				{ id: "t1", _tag: "SetToken", token: "color-brand", value: "#ff8800" },
				{ id: "t2", _tag: "SetToken", token: "spacing-4", value: "20px" },
			],
			person(BEA, 32),
		)
		const clipboard = {
			held: "",
			readText: () => Promise.resolve(clipboard.held),
		}
		vi.stubGlobal("navigator", { clipboard })
		const theme = HtmlLocator.role("button", { name: "Copy or paste the theme" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			yield* page.click(HtmlLocator.role("button", { name: "Actions for color-brand" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Add a description" }))
			yield* page.change(HtmlLocator.label("Description of color-brand"), "Buttons and links")
			yield* page
				.expect(HtmlLocator.label("Description of color-brand"))
				.toHaveValue("Buttons and links")
			yield* page.click(theme)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Paste theme" }))
			yield* page.expect(Locator.text("The clipboard holds no theme")).toExist()
			clipboard.held =
				"@theme { --color-brand: #0a7; --radius-card: 12px; /* Cards */ --logo: url(x) } @utility type-title { font-family: Inter; font-size: 28px; font-weight: 600; line-height: 1.2; letter-spacing: 0 }"
			yield* page.click(theme)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Paste theme" }))
			yield* page
				.expect(
					Locator.text("Pasted 2 tokens and 1 text style. 1 left out: the theme can't hold it."),
				)
				.toExist()
			yield* page.expect(HtmlLocator.label("Token radius-card")).toHaveValue("12px")
			yield* page.expect(HtmlLocator.role("button", { name: "Delete text style title" })).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(layer),
			Effect.ensuring(Effect.sync(() => vi.unstubAllGlobals())),
			Effect.runPromise,
		)
		// one the theme doesn't have stays, and so does what is said of one it says nothing of
		assert.sameDeepMembers(tokens(), [
			["color-brand", "#0a7", "Buttons and links"],
			["spacing-4", "20px", undefined],
			["radius-card", "12px", "Cards"],
		])
	})

	it("leaves what a token was on everything that named it, once it is deleted", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{ id: "t1", _tag: "SetToken", token: "brand", value: "#ff8800", dark: "#334455" },
				{ id: "scheme", _tag: "SetStyle", layer: "card", prop: "color-scheme", value: "dark" },
				{ id: "t2", _tag: "SetToken", token: "accent", value: "var(--brand)" },
				{
					id: "t3",
					_tag: "SetStyle",
					layer: "card",
					prop: "background-color",
					value: "var(--brand)",
				},
			],
			person(BEA, 32),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			yield* page.click(HtmlLocator.role("button", { name: "Actions for brand" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Delete" }))
			yield* page.expect(HtmlLocator.label("Token accent")).toHaveValue("#ff8800")
			yield* page.expect(HtmlLocator.label("Token brand")).toBeAbsent()
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* page.expect(HtmlLocator.label("Token brand")).toHaveValue("#ff8800")
			assert.strictEqual(
				read(board).find((each) => each.id === "card")?.styles["background-color"],
				"var(--brand)",
			)
			yield* page.press("z", { code: "KeyZ", meta: true, shift: true })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(
			read(board).find((each) => each.id === "card")?.styles["background-color"],
			"#334455",
		)
	})

	it("makes two tokens when + is pressed again before the first is back", async () => {
		const { state, wait, letGo } = holding()
		const { board, layer } = seeded(wait)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			state.on = true
			const add = HtmlLocator.role("button", { name: "New radius token" })
			yield* page.click(add)
			yield* page.click(add)
			yield* letGo
			yield* page.expect(HtmlLocator.label("Token radius-2")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.sameMembers(
			board.designs.edit("f", 0, [], person(BEA, 9)).tokens.map((token) => token.name),
			["radius-1", "radius-2"],
		)
	})

	it("puts a token on a field of its kind, shows it as a chip, and takes it off again", async () => {
		const { board, layer } = seeded()
		const styles = () => read(board).find((each) => each.id === "card")?.styles ?? {}
		board.designs.edit(
			"f",
			0,
			[
				{ id: "t1", _tag: "SetToken", token: "spacing-4", value: "20px" },
				{ id: "t2", _tag: "SetToken", token: "radius-card", value: "12px" },
				{ id: "t3", _tag: "SetStyle", layer: "card", prop: "display", value: "flex" },
				{ id: "t4", _tag: "SetStyle", layer: "card", prop: "row-gap", value: "8px" },
				{ id: "t5", _tag: "SetStyle", layer: "card", prop: "column-gap", value: "8px" },
			],
			person(BEA, 32),
		)
		const gap = HtmlLocator.role("button", { name: "Gap: spacing-4" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Tokens for gap" }))
			// only those of the field's kind
			yield* page.expect(HtmlLocator.role("menuitem", { name: /radius-card/ })).toBeAbsent()
			yield* page.click(HtmlLocator.role("menuitem", { name: /spacing-4/ }))
			yield* page.expect(gap).toExist()
			yield* page.expect(HtmlLocator.label("Gap", { exact: true })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepInclude(styles(), {
			"row-gap": "var(--spacing-4)",
			"column-gap": "var(--spacing-4)",
		})
		assert.include(board.designs.html("f")[0]?.html ?? "", "var(--spacing-4)")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.keydown(gap, "Backspace")
			yield* page.expect(gap).toBeAbsent()
			yield* page.expect(HtmlLocator.label("Gap", { exact: true })).toHaveValue("20")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepInclude(styles(), { "row-gap": "20px", "column-gap": "20px" })
	})

	it("turns a color of what is picked into a token, everything picked that uses it naming it", async () => {
		const { board, layer } = seeded()
		const tokens = () =>
			board.designs
				.edit("f", 0, [], person(BEA, 9))
				.tokens.map((token) => `${token.name}=${token.value}`)
		board.designs.edit(
			"f",
			0,
			[{ id: "c1", _tag: "SetStyle", layer: "title", prop: "color", value: "#ffffff" }],
			person(BEA, 32),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Turn selection color 1 into a token" }))
			yield* page
				.expect(HtmlLocator.role("button", { name: "Selection color 1: color-1" }))
				.toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Background: color-1" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(tokens(), ["color-1=#ffffff"])
		assert.strictEqual(
			read(board).find((each) => each.id === "card")?.styles["background-color"],
			"var(--color-1)",
		)
		assert.strictEqual(
			read(board).find((each) => each.id === "title")?.styles["color"],
			"var(--color-1)",
		)
	})

	it("makes a text style of a text's type, changes it in place, and every text using it follows", async () => {
		const { board, layer } = seeded()
		const title = () => read(board).find((each) => each.id === "title")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.click(HtmlLocator.role("button", { name: "Make a text style" }))
			// once it uses one, it is not offered again
			yield* page.expect(HtmlLocator.role("button", { name: "Make a text style" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual([title()?.textStyle, title()?.styles["font-size"]], ["text-1", "20px"])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			// one changed in place restyles its texts
			yield* page.change(HtmlLocator.label("text-1 size"), "28px")
			yield* page.expect(HtmlLocator.label("text-1 size")).toHaveValue("28px")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(title()?.styles["font-size"], "28px")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.change(HtmlLocator.label("Text style"), "")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual([title()?.textStyle, title()?.styles["font-size"]], [null, "28px"])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			yield* page.click(HtmlLocator.role("button", { name: "New text style" }))
			yield* page.expect(HtmlLocator.label("text-2 size")).toHaveValue("16px")
			yield* page.click(HtmlLocator.role("button", { name: "Delete text style text-1" }))
			yield* page.expect(HtmlLocator.label("text-1 size")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("carries the files of a family together, and shows what a text in it can do", async () => {
		const { board, layer } = seeded()
		for (const id of ["fnt-0", "fnt-1"]) {
			board.files.begin(
				{ id, name: `${id}.ttf`, kind: "font/ttf", size: 100, digest: "b".repeat(64) },
				`blob-${id}`,
				person(BEA, 30),
			)
			board.files.attach(id, "doc", "f", person(BEA, 31), `a-${id}`)
		}
		const brings = BringFonts.toLayer(
			Effect.succeed(({ from }) =>
				Effect.succeed(
					(from._tag === "Files" ? from.files : []).map(({ name }, nth) =>
						name.startsWith("Gone")
							? BroughtFont.Missed({ name, reason: "It couldn't be read." })
							: BroughtFont.Stored({
									name,
									file: `fnt-${nth}`,
									read: {
										family: "Brand",
										weight: nth === 0 ? "200 600" : "900",
										style: "normal",
										axes: [{ tag: "wdth", name: "Width", min: 75, start: 100, max: 125 }],
										features: [{ tag: "tnum", name: "" }],
									},
								}),
					),
				),
			),
		)
		const title = () => read(board).find((each) => each.id === "title")?.styles
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			yield* page.change(HtmlLocator.label("Add a font"), {
				files: ["Brand.ttf", "Brand-Black.ttf", "Gone.ttf"].map(
					(name) => new globalThis.File(["ttf"], name, { type: "font/ttf" }),
				),
			})
			yield* page.expect(HtmlLocator.role("button", { name: "Stop carrying Brand" })).toExist()
			yield* page.expect(Locator.text("Gone.ttf: It couldn't be read.")).toExist()
			yield* page.click(HtmlLocator.role("radio", { name: "Design" }))
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.expect(HtmlLocator.role("slider", { name: "Width" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: /^Font: / }))
			yield* page.click(HtmlLocator.role("menuitem", { name: /^Brand/ }))
			yield* page.expect(HtmlLocator.role("slider", { name: "Width" })).toExist()
			yield* page.change(HtmlLocator.label("Weight", { exact: true }), "900")
			yield* page.click(HtmlLocator.role("button", { name: "Letter features" }))
			yield* page.click(HtmlLocator.role("switch", { name: "Digits of one width" }))
		}).pipe(Effect.scoped, Effect.provide([layer, brings]), Effect.runPromise)
		assert.deepInclude(title(), { "font-weight": "900", "font-feature-settings": '"tnum" 1' })
		assert.deepStrictEqual(
			board.designs
				.edit("f", 0, [], person(BEA, 40))
				.fonts[0]?.faces?.files.map((each) => [each.file, each.weight]),
			[
				["/api/files/fnt-0", "200 600"],
				["/api/files/fnt-1", "900"],
			],
		)
	})

	it("brings a font of Google's to the design and puts the text in it, as one edit", async () => {
		const { board, layer } = seeded()
		board.files.begin(
			{ id: "fnt", name: "lob.ttf", kind: "font/ttf", size: 100, digest: "b".repeat(64) },
			"blob-fnt",
			person(BEA, 30),
		)
		board.files.attach("fnt", "doc", "f", person(BEA, 31), "a-fnt")
		const google = GoogleFonts.toLayer(
			Effect.succeed(() => Effect.succeed(["Roboto", "Lobster Two"])),
		)
		const brings = BringFonts.toLayer(
			Effect.succeed(({ from }) =>
				Effect.succeed([
					from._tag === "Google"
						? BroughtFont.Stored({
								name: "lob.ttf",
								file: "fnt",
								read: {
									family: from.family,
									weight: "400",
									style: "normal",
									axes: [],
									features: [],
								},
							})
						: BroughtFont.Missed({ name: "It", reason: "Not from there." }),
				]),
			),
		)
		const title = () => read(board).find((each) => each.id === "title")?.styles["font-family"]
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.click(HtmlLocator.role("button", { name: /^Font: / }))
			yield* page.type(HtmlLocator.label("Find a font…"), "lob")
			yield* page.expect(HtmlLocator.role("menuitem", { name: /^Roboto/ })).toBeAbsent()
			yield* page.click(HtmlLocator.role("menuitem", { name: /^Lobster Two/ }))
			yield* page.expect(HtmlLocator.role("button", { name: "Font: Lobster Two" })).toExist()
			yield* page.press("z", { code: "KeyZ", meta: true })
		}).pipe(Effect.scoped, Effect.provide([layer, google, brings]), Effect.runPromise)
		assert.isUndefined(title())
		assert.deepStrictEqual(
			board.designs.edit("f", 0, [], person(BEA, 40)).fonts.filter((font) => !font.deleted),
			[],
		)
	})

	it("shows a font nobody brought, picks what is set in it, and replaces it everywhere at once", async () => {
		const { board, layer } = seeded()
		const now = () => board.designs.edit("f", 0, [], person(BEA, 40))
		board.designs.edit(
			"f",
			0,
			[
				{ id: "m1", _tag: "SetToken", token: "font-body", value: "Sohne, sans-serif" },
				{
					id: "m2",
					_tag: "SetLayer",
					layer: "title",
					slot: "content",
					value: "Hello there",
					runs: [{ from: 0, to: 5, styles: { "font-family": '"Sohne"' } }],
				},
			],
			person(BEA, 5),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			yield* page.expect(Locator.text("1 font is missing on this computer")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Select the 1 layer in Sohne" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Copy HTML" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Replace Sohne everywhere" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: /^Georgia/ }))
			yield* page.expect(Locator.text("1 font is missing on this computer")).toBeAbsent()
			assert.strictEqual(
				now().tokens.find((token) => token.name === "font-body")?.value,
				"Georgia, serif",
			)
			assert.deepStrictEqual(now().layers.find((each) => each.id === "title")?.runs, [
				{ from: 0, to: 5, styles: { "font-family": "Georgia, serif" } },
			])
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* page.expect(Locator.text("1 font is missing on this computer")).toExist()
		}).pipe(Effect.scoped, Effect.provide([layer]), Effect.runPromise)
		assert.strictEqual(
			now().tokens.find((token) => token.name === "font-body")?.value,
			"Sohne, sans-serif",
		)
	})

	it("says what sharing a font of this computer means before it is brought in", async () => {
		const { layer } = seeded()
		const lists = ListComputerFonts.toLayer(
			Effect.succeed(() => Effect.succeed(ComputerFontsTold.Listed({ families: ["Avenir"] }))),
		)
		const asked: Array<string> = []
		const brings = BringFonts.toLayer(
			Effect.succeed(({ from }) =>
				Effect.sync(() => {
					asked.push(from._tag === "Computer" ? from.family : from._tag)
					return [BroughtFont.Missed({ name: "Avenir", reason: "It is in a collection." })]
				}),
			),
		)
		globalThis.queryLocalFonts = async () => []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.click(HtmlLocator.role("button", { name: /^Font: / }))
			yield* page.click(HtmlLocator.role("menuitem", { name: /^Show fonts on this computer/ }))
			yield* page.click(HtmlLocator.role("menuitem", { name: /^Avenir/ }))
			yield* page
				.expect(HtmlLocator.role("dialog", { name: "Share Avenir with this design?" }))
				.toExist()
			assert.deepStrictEqual(asked, [])
			yield* page.click(HtmlLocator.role("button", { name: "Add the font" }))
			yield* page.expect(Locator.text("Avenir: It is in a collection.")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, lists, brings]),
			Effect.ensuring(
				Effect.sync(() => {
					globalThis.queryLocalFonts = undefined
				}),
			),
			Effect.runPromise,
		)
		assert.deepStrictEqual(asked, ["Avenir"])
	})

	it("presents a frame in the fonts the design carries", async () => {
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
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Present" }))
			// the frame's own document has its own fonts: the design's are loaded into it
			yield* page
				.expect(Locator.tag("iframe").pipe(Locator.and(Locator.attr("title", "Card"))))
				.toHaveAttribute(
					"srcdoc",
					/@font-face \{ font-family: "Brand"; src: url\("\/api\/files\/fnt"\); \}/u,
				)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("links a layer to another frame, marks its row, and presents it to be clicked", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o-next",
					_tag: "AddLayer",
					layer: "next",
					kind: "frame",
					home: { page: FIRST_PAGE },
					place: "j",
					name: "Next",
				},
			],
			person(BEA, 30),
		)
		const title = () => read(board).find((each) => each.id === "title")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.change(HtmlLocator.label("Link to"), "next")
			yield* page.expect(HtmlLocator.role("img", { name: "Links to Next" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(title()?.link, "next")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Present" }))
			// the presented frame says where its linked layer goes, to be followed on a click
			yield* page
				.expect(Locator.tag("iframe").pipe(Locator.and(Locator.attr("title", "Card"))))
				.toHaveAttribute("srcdoc", /data-link="next"/u)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			// its row says where it goes, after its name
			yield* page.click(HtmlLocator.role("button", { name: /^Hello there/u }))
			yield* page.change(HtmlLocator.label("Link to"), "")
			yield* page.expect(HtmlLocator.role("img", { name: "Links to Next" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(title()?.link, null)
	})

	it("follows the innermost linked layer under a click, and shows a pointer over links and choices", () => {
		assert.strictEqual(linkAt([linking(null), linking("inner"), linking("outer")]), "inner")
		assert.strictEqual(linkAt([linking(null), linking("")]), undefined)
		assert.include(presented("<div></div>"), "[data-link],[data-try]{cursor:pointer}")
	})

	// SEEN in the walk at 390: a frame wider than the phone was squeezed, and its layers with it
	it("keeps a frame's width, scrolled across where it is wider than the screen, never squeezed", () => {
		const page = presented("<div></div>")
		assert.include(page, "body>*{flex-shrink:0}")
		// centered while it fits, from the start when it does not, so its left edge can be reached
		assert.include(page, "justify-content:safe center")
	})

	it("presents on the page's own color, with the file's tokens where the color names one", () => {
		const colored = presented("<div></div>", "", { background: "#112233", tokens: [] })
		assert.include(colored, "body{background:#112233;")
		assert.notInclude(colored, "#0b0b0c")
		const named = presented("<div></div>", "", {
			background: "var(--paper)",
			tokens: [
				{ name: "paper", value: "#fafafa" },
				{ name: "ink", value: "#111111" },
			],
		})
		assert.include(named, ":root{--paper:#fafafa;--ink:#111111}body{background:var(--paper);")
	})

	// SEEN: a frame with no fill, on a page with no color, was presented on near-black, its dark words unread
	it("presents a frame on a page with no color on the canvas's own ground, light or dark as the app is", () => {
		const page = presented("<div></div>")
		assert.include(page, `body{background:${colorValues.app.light};`)
		assert.include(
			page,
			`@media (prefers-color-scheme:dark){body{background:${colorValues.app.dark}}}`,
		)
		assert.notInclude(page, "#0b0b0c")
		assert.notInclude(
			presented("<div></div>", "", { background: "#112233" }),
			"prefers-color-scheme",
		)
	})

	it("presents a frame on the color its page is painted", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.change(HtmlLocator.label("Page background"), "#112233")
			yield* page
				.expect(HtmlLocator.role("application", { name: "Canvas" }))
				.toHaveAttribute("data-background", "#112233")
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Present" }))
			yield* page
				.expect(Locator.tag("iframe").pipe(Locator.and(Locator.attr("title", "Card"))))
				.toHaveAttribute("srcdoc", /body\{background:#112233;/u)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("presents the page's frames one at a time, and Escape ends it", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Present" }))
			const shown = HtmlLocator.role("dialog", { name: "Presenting Home screen" })
			yield* page.expect(shown).toExist()
			yield* page.expect(Locator.text("1 / 1")).toExist()
			// the frame is drawn from its HTML, defining the tokens, and runs no script
			yield* page
				.expect(Locator.tag("iframe").pipe(Locator.and(Locator.attr("title", "Card"))))
				.toHaveAttribute("sandbox", "allow-same-origin")
			yield* page.keydown(shown, "Escape")
			yield* page.expect(shown).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN in a browser: Escape in an inspector field did nothing. The half-typed value stayed, the
	// caret stayed in the field, and the tools' letters went on being letters there.
	it("gives a field's typing up on Escape: the inspector carries that, and the value is the layer's", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			// the page's own inspector, and a layer's
			yield* page.expectMount(LeaveOnEscape())
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.expectMount(LeaveOnEscape())
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		// what the field goes back to: the value it was drawn with, not what was typed over it
		assert.strictEqual(givenUp({ drawn: "8px", now: "24" }), "8px")
		assert.strictEqual(givenUp({ drawn: "", now: "24" }), "")
		// drawn with none said: left as it is
		assert.strictEqual(givenUp({ drawn: null, now: "24" }), "24")
	})

	// SEEN in a browser: X typed and Enter kept it, and the arrows then moved nothing. The field was
	// drawn anew with the value kept, and the caret was left on the page. Enter leaves the field for
	// the canvas, as Escape does, keeping what was typed; the panel's LeaveOnEscape carries both, and
	// a scene's host runs no mount, so what each key does is read here.
	it("leaves an inspector field for the canvas on Enter as on Escape, keeping what was typed", () => {
		const typed = { tagName: "INPUT", type: "text" }
		assert.strictEqual(leftBy(press("Enter"), typed), "kept")
		assert.strictEqual(leftBy(press("Enter"), { tagName: "INPUT", type: "number" }), "kept")
		assert.strictEqual(leftBy(press("Escape"), typed), "gaveUp")
		assert.strictEqual(leftBy(press("Escape"), { tagName: "SELECT" }), "gaveUp")
		// Tab is the browser's: it goes on to the next field
		assert.isNull(leftBy(press("Tab"), typed))
		// a new line in a textarea, a choice in a list, a file to choose: theirs
		assert.isNull(leftBy(press("Enter"), { tagName: "TEXTAREA" }))
		assert.isNull(leftBy(press("Enter"), { tagName: "SELECT" }))
		assert.isNull(leftBy(press("Enter"), { tagName: "INPUT", type: "file" }))
		// an Enter a field's own handler took (a color's hex, kept in place) stays the field's
		assert.isNull(leftBy(press("Enter", true), typed))
	})

	// A bookmark or a notice to a design that was erased: an empty canvas reads as an empty design.
	it("says there is no such design, in place of a canvas and its panels", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("There's no such design")).toExist()
			for (const name of ["Present", "Comments", "Copy HTML"]) {
				yield* page.expect(HtmlLocator.role("button", { name })).toBeAbsent()
			}
			yield* page.expect(HtmlLocator.role("complementary", { name: "Inspector" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is named and archived from its own page", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Rename" }))
			yield* page.change(HtmlLocator.label("Name"), "Launch page")
			yield* page.expect(HtmlLocator.role("button", { name: "File" })).toExist()
			assert.strictEqual(board.docs.get("f")?.title, "Launch page")
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Archive" }))
			// an archived design is only looked at: its tools are gone, the page says why and
			// offers the way back
			yield* page.expect(HtmlLocator.role("toolbar", { name: "Tools" })).toBeAbsent()
			assert.strictEqual(board.docs.get("f")?.archived, true)
			yield* page.expect(Locator.text("This design is archived.")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Restore" }))
			yield* page.expect(HtmlLocator.role("button", { name: "File" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.docs.get("f")?.archived, false)
	})

	// SEEN on the live app: a click on the name did nothing, and Rename opened a field at the
	// header's far end, away from the name it renamed
	it("is renamed where its name stands, by a click on it or from File", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(inTrail(HtmlLocator.role("button", { name: "Home screen" })))
			yield* page.expect(inTrail(HtmlLocator.label("Name"))).toHaveValue("Home screen")
			yield* page.expect(inTrail(HtmlLocator.label("Name"))).toBeFocused()
			// Escape puts the name back
			yield* page.keydown(inTrail(HtmlLocator.label("Name")), "Escape")
			yield* page.expect(inTrail(HtmlLocator.label("Name"))).toBeAbsent()
			// File > Rename opens the same field, in the same place
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Rename" }))
			yield* page.expect(inTrail(HtmlLocator.label("Name"))).toBeFocused()
			yield* page.change(inTrail(HtmlLocator.label("Name")), "Launch page")
			yield* page.expect(inTrail(HtmlLocator.role("button", { name: "Launch page" }))).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.docs.get("f")?.title, "Launch page")
	})

	it("adds a shape outside a locked frame selected in Layers", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Lock Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add ellipse" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add ellipse" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Ellipse" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const layers = read(board)
		const ellipse = layers.find((each) => each.name === "Ellipse")
		assert.isDefined(ellipse)
		assert.notStrictEqual(ellipse.parent, "card")
	})

	// A shape is a frame, but a bare one: with it selected a new shape goes beside it, not in it.
	it("adds a shape beside the shape selected, into the frame they are both in", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add ellipse" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add ellipse" }))
			// the ellipse is selected now, as what was just added is
			yield* page.expect(HtmlLocator.role("button", { name: "Ellipse" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Add rectangle" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add rectangle" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Rectangle" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const layers = read(board)
		const ellipse = layers.find((each) => each.name === "Ellipse")
		const rectangle = layers.find((each) => each.name === "Rectangle")
		assert.strictEqual(ellipse?.parent, "card")
		assert.strictEqual(rectangle?.parent, "card")
	})

	it("puts a layer added by its tool where the person means, by what is picked and what is under the pointer", () => {
		const screen = held("screen", "frame", null)
		const other = held("other", "frame", null)
		const shape = held("shape", "frame", "screen", { width: "120px" })
		const words = held("words", "text", "screen")
		const locked = { ...held("locked", "frame", null), locked: true }
		const inside = held("inside", "text", "locked")
		const all = [screen, other, shape, words, locked, inside]
		const byId = new Map(all.map((each) => [each.id, each]))
		// what is picked, what the pointer is over (the stage says the frame), where it goes;
		// undefined: on empty canvas, in a frame of its own
		const rows: ReadonlyArray<readonly [string | null, string | null, string | undefined]> = [
			[null, null, undefined],
			[null, "screen", "screen"],
			[null, "locked", undefined],
			["inside", null, undefined],
			["locked", "other", "other"],
			[null, "other", "other"],
			// over a bare shape: beside it, in the frame it is in
			[null, "shape", "screen"],
			// what is picked decides first: it was chosen
			["screen", null, "screen"],
			["screen", "other", "screen"],
			["words", null, "screen"],
			["shape", "other", "screen"],
		]
		for (const [picked, over, home] of rows) {
			assert.strictEqual(
				homeFor(all, picked === null ? undefined : byId.get(picked), over),
				home,
				`${picked} ${over}`,
			)
		}
	})

	// SEEN in the bug bash: a text double-clicked to mend a word opened with all its words picked,
	// and the first key typed took the place of every one
	it("opens a text double-clicked with its caret where it was clicked", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "OpenedText", layer: "title", at: { x: 120, y: 80 } })
			yield* page.expectMount(TypeWords({ layer: "title", at: { x: 120, y: 80 } }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("lets no key on the canvas act while a text is open for writing, every binding without ⌘ checked", async () => {
		const { board, layer } = seeded()
		const before = JSON.stringify(read(board))
		// every binding pressed without ⌘ or ctrl, a key added later too: as the keyboard sends it
		const pressable = DESIGN_KEYS.flatMap(({ keys }) => {
			const parts = keys.split("+")
			const key = parts.at(-1) ?? ""
			if (parts.includes("mod")) {
				return []
			}
			const code =
				KEY_CODES.get(key) ??
				(/^[a-z]$/u.test(key)
					? `Key${key.toUpperCase()}`
					: /^\d$/u.test(key)
						? `Digit${key}`
						: undefined)
			return code === undefined
				? []
				: [
						{
							keys,
							// a named key is sent as its code says it: Backspace, ArrowLeft
							key: key.length === 1 ? key : code,
							code,
							shift: parts.includes("shift"),
							alt: parts.includes("alt"),
						},
					]
		})
		assert.isAbove(pressable.length, 20)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
			yield* page.expectMount(TypeWords({ layer: "title", at: null }))
			for (const each of pressable) {
				const { key, code, shift, alt } = each
				// the stage tells of its own Enter and Tab: a button over the canvas has them too
				yield* key === "Enter" || key === "Tab"
					? page.mounted(Track, { _tag: "PressedStageKey", key, code, shift, alt, mod: false })
					: page.keydown(canvas, key, { code, shift, alt })
			}
			// the tools' letters are the page's too, heard wherever focus is but a field
			for (const { key } of TOOL_KEYS) {
				yield* page.press(key)
			}
			// still open for writing: no key closed it or picked another layer
			yield* page.expectMount(TypeWords({ layer: "title", at: null }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(JSON.stringify(read(board)), before)
	})

	// SEEN in a browser: a text emptied of its words stayed on the page as a layer nobody could see,
	// holding the lone line break an empty field reports.
	it("takes a text away when its words are all taken out, and one undo brings it back", async () => {
		const { board, layer } = seeded()
		const title = () => read(board).find((each) => each.id === "title")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
			// what an emptied field says it holds
			yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: "title", content: "\n" })
			// gone from the page, as a deleted layer is
			assert.isUndefined(title())
			yield* page.expect(HtmlLocator.role("button", { name: "Hello there" })).toBeAbsent()
			// back with its words: the layer was taken away, not blanked
			yield* page.press("z", { meta: true })
			assert.strictEqual(title()?.content, "Hello there")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps a locked text's last saved words when its editor closes empty", async () => {
		const { board, layer } = seeded()
		const title = () => read(board).find((each) => each.id === "title")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "PressedLayer", layer: "title", shift: false })
			yield* page.mounted(Track, { _tag: "PressedStageKey", ...pressOf("toggleLocked") })
			yield* page.mounted(Track, { _tag: "PressedStageKey", ...pressOf("goIn") })
			yield* page.mounted(TypeWords, { _tag: "TypedText", layer: "title", content: "Welcome" })
			yield* TestClock.adjust("1 second")
			yield* TestHost.settle
			assert.strictEqual(title()?.content, "Welcome")
			yield* page.mounted(TypeWords, { _tag: "TypedText", layer: "title", content: "\n" })
			yield* TestClock.adjust("1 second")
			yield* TestHost.settle
			yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: "title", content: "\n" })
			assert.strictEqual(title()?.content, "Welcome")
			assert.isTrue(title()?.locked)
			yield* page.expect(canvasText("Welcome")).toExist()
			yield* page.expect(Locator.text("Unlock this layer to delete it.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("adds a frame in a frame that hugs what it holds, with no height of its own", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.press("f")
			yield* page.press("f")
			yield* page.expect(layerRow("Frame")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const made = read(board).find((each) => each.kind === "frame" && each.parent === "card")
		assert.strictEqual(made?.styles["display"], "flex")
		assert.isUndefined(made?.styles["min-height"])
		assert.isUndefined(made?.styles["height"])
	})

	it("opens a text just added to be written in, so the first words typed are its own", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			// the text tool is taken in hand, then pressed again to add it at once
			yield* page.press("t")
			yield* page.press("t")
			const fresh =
				read(board).find((each) => each.kind === "text" && each.id !== "title")?.id ?? ""
			// the new text is the one being typed in: its words come back when it is left
			yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: fresh, content: "Welcome" })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const made = read(board).filter(
			(each) => !each.deleted && each.kind === "text" && each.id !== "title",
		)
		assert.strictEqual(made.length, 1)
		assert.strictEqual(made[0]?.content, "Welcome")
	})

	// SEEN in a browser: words typed in a text and closed went back to the old ones until the board
	// answered, then the typed ones came: for a moment the edit looked lost
	describe("a text's words closed while the board's answer is held back", () => {
		it("draws the words typed from the moment the text is closed", async () => {
			const { state, wait, letGo } = holding()
			const { board, layer } = seeded(wait)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
				state.on = true
				yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: "title", content: "Goodbye" })
				// the board has not taken them yet; the canvas draws them all the same
				assert.strictEqual(read(board).find((each) => each.id === "title")?.content, "Hello there")
				yield* page.expect(canvasText("Goodbye")).toExist()
				yield* page.expect(canvasText("Hello there")).toBeAbsent()
				yield* letGo
				yield* TestHost.settle
				yield* page.expect(canvasText("Goodbye")).toExist()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			assert.strictEqual(read(board).find((each) => each.id === "title")?.content, "Goodbye")
		})

		it("goes back to the board's words when the board refuses them, and says so", async () => {
			const { state, wait, letGo } = holding()
			const { board, layer } = seeded(wait)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
				state.on = true
				yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: "title", content: "Goodbye" })
				yield* page.expect(canvasText("Goodbye")).toExist()
				// someone archives the design meanwhile: the board takes no change to it
				board.docs.edit("f", "archived", false, true, person(BEA, 20), "gone")
				yield* letGo
				yield* TestHost.settle
				yield* page.expect(canvasText("Hello there")).toExist()
				yield* page.expect(canvasText("Goodbye")).toBeAbsent()
				yield* page.expect(HtmlLocator.role("alert")).toExist()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			assert.strictEqual(read(board).find((each) => each.id === "title")?.content, "Hello there")
		})
	})

	// SEEN in a browser: words typed in a text, and the page left with the caret still in it (a
	// link in the sidebar, Back, a reload): the text read as before, and nothing had been sent
	describe("a text's words typed and paused on, the text never closed", () => {
		it("keeps the words once the typing pauses, and the text stays open on what it drew", async () => {
			const { board, layer } = seeded()
			const title = () => read(board).find((each) => each.id === "title")?.content
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
				yield* page.mounted(TypeWords, { _tag: "TypedText", layer: "title", content: "Leaving" })
				yield* page.mounted(TypeWords, {
					_tag: "TypedText",
					layer: "title",
					content: "Leaving words",
				})
				yield* TestHost.settle
				// still typing: nothing kept yet
				assert.strictEqual(title(), "Hello there")
				yield* TestClock.adjust("1 second")
				yield* TestHost.settle
				assert.strictEqual(title(), "Leaving words")
				// still open, and drawn as it was opened: the board's answer puts back no words or caret
				yield* page.expectMount(TypeWords({ layer: "title", at: null }))
				yield* page.expect(canvasText("Hello there")).toExist()
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(layer, TestClock.layer())),
				Effect.runPromise,
			)
			assert.strictEqual(title(), "Leaving words")
		})

		it("draws the words picked in their own color, keeps it, and says the text's are mixed", async () => {
			const { board, layer } = seeded()
			const title = () => read(board).find((each) => each.id === "title")
			const blue = [{ from: 6, to: 11, styles: { color: "#0000ff" } }]
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
				yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
				yield* page.mounted(TypeWords, { _tag: "PickedPart", layer: "title", from: 6, to: 11 })
				yield* page.change(HtmlLocator.label("Color"), { value: "#0000ff" })
				yield* page.mounted(TypeWords, { _tag: "MarkedPart", layer: "title", mark: "italic" })
				yield* page.mounted(TypeWords, { _tag: "MarkedPart", layer: "title", mark: "italic" })
				// nothing is set on the whole text, and nothing is sent until the typing pauses
				assert.isUndefined(title()?.runs)
				yield* TestClock.adjust("1 second")
				yield* TestHost.settle
				assert.strictEqual(title()?.styles["color"], "red")
				assert.strictEqual(title()?.runs?.at(0)?.styles["color"], "#0000ff")
				yield* page.mounted(TypeWords, {
					_tag: "ClosedText",
					layer: "title",
					content: "Hello there",
					runs: blue,
				})
				yield* TestHost.settle
				assert.deepStrictEqual(title()?.runs, blue)
				yield* page.expect(canvasText("there")).toExist()
				yield* page
					.expect(
						HtmlLocator.label("Color").pipe(Locator.and(Locator.attr("placeholder", "Mixed"))),
					)
					.toExist()
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(layer, TestClock.layer())),
				Effect.runPromise,
			)
		})

		it("turns the color of the words picked into a token on those words alone", async () => {
			const { board, layer } = seeded()
			const title = () => read(board).find((each) => each.id === "title")
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
				yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
				yield* page.mounted(TypeWords, { _tag: "PickedPart", layer: "title", from: 6, to: 11 })
				yield* page.click(HtmlLocator.role("button", { name: "Pick color" }))
				yield* page.click(HtmlLocator.role("button", { name: "Turn into a token" }))
				yield* TestClock.adjust("1 second")
				yield* TestHost.settle
				yield* page.expect(HtmlLocator.role("button", { name: "Color: color-1" })).toExist()
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(layer, TestClock.layer())),
				Effect.runPromise,
			)
			assert.strictEqual(title()?.styles["color"], "red")
			assert.deepStrictEqual(title()?.runs, [
				{ from: 6, to: 11, styles: { color: "var(--color-1)" } },
			])
		})

		it("undoes how a word was drawn, closed with nothing else changed", async () => {
			const { board, layer } = seeded()
			const runs = () => read(board).find((each) => each.id === "title")?.runs
			const bold = [{ from: 6, to: 11, styles: { "font-weight": "700" } }]
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
				yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
				yield* page.mounted(TypeWords, {
					_tag: "ClosedText",
					layer: "title",
					content: "Hello there",
					runs: bold,
				})
				yield* TestHost.settle
				assert.deepStrictEqual(runs(), bold)
				yield* page.press("z", { code: "KeyZ", meta: true })
				assert.isUndefined(runs())
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		})

		// SEEN in review: a phone that hides the tab may discard it before the pause ends
		it("keeps the words at once when the page hides, before the pause", async () => {
			const { board, layer } = seeded()
			const title = () => read(board).find((each) => each.id === "title")?.content
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
				yield* page.mounted(TypeWords, { _tag: "TypedText", layer: "title", content: "Hidden" })
				assert.strictEqual(title(), "Hello there")
				yield* TestHost.setVisible(false)
				yield* TestHost.settle
				assert.strictEqual(title(), "Hidden")
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(layer, TestClock.layer())),
				Effect.runPromise,
			)
		})

		it("sends nothing more when the text is closed on the words a pause kept", async () => {
			// each call to edit the design, reads among them
			const calls = { count: 0 }
			const { board, layer } = seeded(Effect.sync(() => void calls.count++))
			const lines = () => canvasLines(board)
			const before = lines()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
				yield* page.mounted(TypeWords, {
					_tag: "TypedText",
					layer: "title",
					content: "Leaving words",
				})
				yield* TestClock.adjust("1 second")
				yield* TestHost.settle
				assert.strictEqual(lines(), before + 1)
				const sent = calls.count
				yield* page.mounted(TypeWords, {
					_tag: "ClosedText",
					layer: "title",
					content: "Leaving words",
				})
				yield* TestHost.settle
				assert.strictEqual(calls.count, sent)
				assert.strictEqual(lines(), before + 1)
				yield* page.expect(canvasText("Leaving words")).toExist()
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(layer, TestClock.layer())),
				Effect.runPromise,
			)
			assert.strictEqual(read(board).find((each) => each.id === "title")?.content, "Leaving words")
		})

		it("sends nothing more when closed while the pause's words are on their way", async () => {
			const { state, wait, letGo } = holding()
			// each call to edit the design, reads among them
			const calls = { count: 0 }
			const { board, layer } = seeded(
				Effect.andThen(
					Effect.sync(() => void calls.count++),
					wait,
				),
			)
			const lines = () => canvasLines(board)
			const before = lines()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
				state.on = true
				yield* page.mounted(TypeWords, {
					_tag: "TypedText",
					layer: "title",
					content: "Leaving words",
				})
				yield* TestClock.adjust("1 second")
				yield* TestHost.settle
				// the pause's words are on their way: the board has not taken them yet
				assert.strictEqual(lines(), before)
				const sent = calls.count
				yield* page.mounted(TypeWords, {
					_tag: "ClosedText",
					layer: "title",
					content: "Leaving words",
				})
				yield* TestHost.settle
				// drawn ahead of the board's answer, and not sent twice
				assert.strictEqual(calls.count, sent)
				yield* page.expect(canvasText("Leaving words")).toExist()
				yield* letGo
				yield* TestHost.settle
				assert.strictEqual(lines(), before + 1)
				yield* page.expect(canvasText("Leaving words")).toExist()
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(layer, TestClock.layer())),
				Effect.runPromise,
			)
			assert.strictEqual(read(board).find((each) => each.id === "title")?.content, "Leaving words")
		})
	})

	// while the board has not made a text just added, what is typed is held for it: none of the
	// letters picks a tool, and the text opens with them in it
	describe("a text added while the board's answer is held back", () => {
		it("keeps the letters typed meanwhile and opens the text with them", async () => {
			const { state, wait, letGo } = holding()
			const { board, layer } = seeded(wait)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
				state.on = true
				// the text tool is taken in hand, then pressed again to add it at once
				yield* page.press("t")
				yield* page.press("t")
				// the canvas keeps them and says each (WordsAhead.test.ts)
				for (const key of "front") {
					yield* page.mounted(Track, { _tag: "HeldKey", key })
				}
				yield* TestHost.settle
				assert.deepStrictEqual(others(board), [])
				yield* letGo
				yield* TestHost.settle
				const fresh = others(board).find((each) => each.kind === "text")?.id ?? ""
				yield* page.expectMount(TypeWords({ layer: fresh, at: null }))
				yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: fresh, content: "front" })
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			// one text, with the words typed, and nothing a tool's letter would have made
			assert.deepStrictEqual(
				others(board).map((each) => [each.kind, each.content]),
				[["text", "front"]],
			)
		})

		it("ends the words by Escape while it waits, and keeps them: the text is made with them, not opened", async () => {
			const { state, wait, letGo } = holding()
			const { board, layer } = seeded(wait)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
				state.on = true
				// the text tool is taken in hand, then pressed again to add it at once
				yield* page.press("t")
				yield* page.press("t")
				yield* page.mounted(Track, { _tag: "HeldKey", key: "q" })
				yield* page.mounted(Track, { _tag: "HeldKey", key: "Escape" })
				yield* letGo
				yield* TestHost.settle
				const fresh = others(board).find((each) => each.kind === "text")?.id ?? ""
				// it takes the words and closes at once: it says what it holds
				yield* page.expectMount(TypeWords({ layer: fresh, at: null }))
				yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: fresh, content: "q" })
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			assert.deepStrictEqual(
				others(board).map((each) => [each.kind, each.content]),
				[["text", "q"]],
			)
		})

		// SEEN on a slowed page: the text is drawn, typed in and left before the board has answered
		for (const [name, paused] of [
			["closed", false],
			["paused on, the text never closed", true],
		] as const) {
			it(`keeps the words typed in it and ${name} before the board has made it`, async () => {
				const { state, wait, letGo } = holding()
				const { board, layer } = seeded(wait)
				await Effect.gen(function* () {
					const page = yield* HtmlPlay.make(File, {})
					yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
					state.on = true
					yield* page.press("t")
					yield* page.press("t")
					yield* TestHost.settle
					const open = page.root.query(Locator.attr("contenteditable"))
					const fresh = open?._tag === "Element" ? (open.attrs["data-layer"] ?? "") : ""
					assert.notStrictEqual(fresh, "")
					yield* page.mounted(TypeWords, { _tag: "TypedText", layer: fresh, content: "early" })
					if (paused) {
						yield* TestClock.adjust("1 second")
					} else {
						yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: fresh, content: "early" })
					}
					yield* letGo
					yield* TestHost.settle
				}).pipe(
					Effect.scoped,
					Effect.provide(Layer.merge(layer, TestClock.layer())),
					Effect.runPromise,
				)
				assert.deepStrictEqual(
					others(board).map((each) => [each.kind, each.content]),
					[["text", "early"]],
				)
			})
		}

		it("says so when the board refuses the text, and drops what was typed for it", async () => {
			const { state, wait, letGo } = holding()
			const { board, layer } = seeded(wait)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
				state.on = true
				// the text tool is taken in hand, then pressed again to add it at once
				yield* page.press("t")
				yield* page.press("t")
				yield* page.mounted(Track, { _tag: "HeldKey", key: "h" })
				yield* page.mounted(Track, { _tag: "HeldKey", key: "i" })
				// someone archives the design meanwhile: the board takes no change to it
				board.docs.edit("f", "archived", false, true, person(BEA, 20), "gone")
				yield* letGo
				yield* TestHost.settle
				yield* page
					.expect(Locator.text("What was typed for it was not kept.", { exact: false }))
					.toExist()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			assert.deepStrictEqual(others(board), [])
		})
	})
})

it("edits a token's value in a mode separately from the default in Theme", async () => {
	const { board, layer } = seeded()
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(File, {})
		yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
		yield* page.click(HtmlLocator.role("button", { name: "New color token" }))
		const shown = HtmlLocator.label("Mode shown")
		yield* page.change(shown, "dark")
		const field = HtmlLocator.label("Token color-1 in Dark")
		yield* page.change(field, "#112233")
		const token = () => board.designs.canvas("f").tokens.get("color-1")
		assert.strictEqual(token()?.dark, "#112233")
		yield* page.change(shown, "")
		yield* page.change(HtmlLocator.label("Token color-1", { exact: true }), "#ffffff")
		assert.strictEqual(token()?.dark, "#112233")
		yield* page.change(shown, "dark")
		yield* page.change(field, "")
		assert.isUndefined(token()?.dark)
		assert.strictEqual(token()?.value, "#ffffff")
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
})

it("makes a mode, draws a frame in it, renames it with its frame, and takes it away", async () => {
	const { board, layer } = seeded()
	const card = () => read(board).find((each) => each.id === "card")?.styles["mode"]
	const token = () => board.designs.canvas("f").tokens.get("spacing-1")
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(File, {})
		yield* page.click(HtmlLocator.role("button", { name: "Card" }))
		yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
		yield* page.click(HtmlLocator.role("button", { name: "New spacing token" }))
		yield* page.click(HtmlLocator.role("button", { name: "New mode" }))
		yield* page.change(HtmlLocator.label("Name of the mode"), "compact")
		yield* page.change(HtmlLocator.label("Token spacing-1 in compact"), "8px")
		assert.deepStrictEqual(token()?.modes, { compact: "8px" })
		yield* page.change(HtmlLocator.label("Mode", { exact: true }), "compact")
		assert.strictEqual(card(), "compact")
		yield* page.change(HtmlLocator.label("Name of the mode"), "Dense")
		assert.strictEqual(card(), "compact")
		yield* page.change(HtmlLocator.label("Name of the mode"), "dense")
		assert.deepStrictEqual([card(), token()?.modes], ["dense", { dense: "8px" }])
		yield* page.click(HtmlLocator.role("button", { name: "Delete the mode dense" }))
		yield* page.expect(HtmlLocator.label("Token spacing-1", { exact: true })).toHaveValue("16px")
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	assert.isUndefined(card())
	assert.isUndefined(token()?.modes)
})

describe("editing a theme while another person works", () => {
	const other = person("ada@example.com", 12)
	const compact = HtmlLocator.label("Token spacing-gap in compact")
	const setup = (extra: Record<string, string> = {}, wait: Effect.Effect<void> | null = null) => {
		const { board, layer, nudge } = seeded(wait)
		beaIsMember(board)
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "gap",
					_tag: "SetToken",
					token: "spacing-gap",
					value: "16px",
					modes: { compact: "8px", ...extra },
				},
				{
					id: "edge",
					_tag: "SetToken",
					token: "spacing-edge",
					value: "24px",
					modes: { compact: "12px" },
				},
				{ id: "compact", _tag: "SetStyle", layer: "card", prop: "mode", value: "compact" },
			],
			person(BEA, 10),
		)
		const gap = () => board.designs.canvas("f").tokens.get("spacing-gap")
		const shown = () => board.designs.canvas("f").layers.get("card")?.styles.get("mode")
		let edits = 0
		const editGap = (
			value: string,
			options: { modes?: Record<string, string>; dark?: string; description?: string } = {},
		) =>
			board.designs.edit(
				"f",
				0,
				[
					{
						id: `change-${edits++}`,
						_tag: "SetToken",
						token: "spacing-gap",
						value,
						...options,
					},
				],
				other,
			)
		return { board, layer, gap, shown, editGap, nudge }
	}

	it("keeps a newer default and other modes when editing one mode", async () => {
		const { layer, gap, editGap } = setup()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			yield* page.change(HtmlLocator.label("Mode shown"), "compact")
			editGap("18px", { dark: "20px", modes: { wide: "28px" } })
			yield* page.change(compact, "6px")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(
			[gap()?.value, gap()?.dark, gap()?.modes],
			["18px", "20px", { compact: "6px", wide: "28px" }],
		)
	})

	it("orders two changes in a mode while the first waits for the board", async () => {
		const { state, wait, letGo } = holding()
		const { gap, layer } = setup({}, wait)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			yield* page.change(HtmlLocator.label("Mode shown"), "compact")
			state.on = true
			yield* page.change(compact, "6px")
			yield* page.change(compact, "4px")
			yield* letGo
			yield* page.expect(compact).toHaveValue("4px")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(gap()?.modes, {
			compact: "4px",
		})
	})

	it("guards the default and description from competing edits", async () => {
		const { layer, gap, editGap } = setup()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			editGap("20px")
			yield* page.change(HtmlLocator.label("Token spacing-gap", { exact: true }), "18px")
			yield* page.click(HtmlLocator.role("button", { name: "Actions for spacing-gap" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Add a description" }))
			editGap("20px", { description: "Between cards" })
			yield* page.change(HtmlLocator.label("Description of spacing-gap"), "Between buttons")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual([gap()?.value, gap()?.description], ["20px", "Between cards"])
	})

	for (const action of ["edit", "rename", "delete"]) {
		it(`refuses a stale ${action} of a mode without touching its frames or other tokens`, async () => {
			const { board, layer, gap, shown, editGap } = setup()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
				yield* page.change(HtmlLocator.label("Mode shown"), "compact")
				editGap("16px", { modes: { compact: "4px" } })
				if (action === "edit") {
					yield* page.change(compact, "6px")
				} else if (action === "rename") {
					yield* page.change(HtmlLocator.label("Name of the mode"), "dense")
				} else {
					yield* page.click(HtmlLocator.role("button", { name: "Delete the mode compact" }))
				}
				yield* page.expect(Locator.text("Someone changed that first. Try again.")).toExist()
				yield* page.expect(compact).toHaveValue("4px")
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			assert.deepStrictEqual(
				[shown(), gap()?.modes, board.designs.canvas("f").tokens.get("spacing-edge")?.modes],
				["compact", { compact: "4px" }, { compact: "12px" }],
			)
		})
	}

	it("leaves a frame picked by someone else alone when renaming a mode", async () => {
		const { board, layer, gap, shown } = setup()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			yield* page.change(HtmlLocator.label("Mode shown"), "compact")
			board.designs.edit(
				"f",
				0,
				[{ id: "new", _tag: "SetStyle", layer: "card", prop: "mode", value: "dark" }],
				other,
			)
			yield* page.change(HtmlLocator.label("Name of the mode"), "dense")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual([shown(), gap()?.modes], ["dark", { compact: "8px" }])
	})

	const atLimit = Object.fromEntries(
		Array.from({ length: 10 }, (_, index) => [`m-${index}`, "9px"]),
	)
	const shownMode = HtmlLocator.label("Mode shown")
	const option = (name: string) => Locator.inside(shownMode, HtmlLocator.role("option", { name }))
	const nameOfMode = HtmlLocator.label("Name of the mode")

	for (const action of ["rename", "delete"]) {
		it(`drops a missing selection after undo and redo of a mode ${action}`, async () => {
			const { layer } = setup(atLimit)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
				yield* page.change(shownMode, "compact")
				if (action === "rename") {
					yield* page.change(nameOfMode, "dense")
					yield* page.expect(option("dense")).toHaveAttribute("selected", "")
				} else {
					yield* page.click(HtmlLocator.role("button", { name: "Delete the mode compact" }))
				}
				yield* page.press("z", { code: "KeyZ", meta: true })
				yield* page.expect(option("compact")).toExist()
				yield* page.expect(option("dense")).toBeAbsent()
				yield* page.expect(option("Default")).toHaveAttribute("selected", "")
				yield* page.change(shownMode, "compact")
				yield* page.press("z", { code: "KeyZ", meta: true, shift: true })
				yield* page.expect(option("compact")).toBeAbsent()
				yield* page.expect(option("Default")).toHaveAttribute("selected", "")
				if (action === "rename") {
					yield* page.expect(option("dense")).toExist()
				}
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		})
	}

	for (const to of ["dense", null]) {
		it(`edits the displayed default after a teammate ${to === null ? "removes" : "renames"} the selected mode`, async () => {
			const { layer, nudge, board, gap } = setup()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
				yield* page.change(shownMode, "compact")
				const change = modeRenamed(board.designs.canvas("f"), "compact", to)
				if (typeof change === "string") {
					throw new Error(change)
				}
				board.designs.edit("f", 0, [{ id: "move", ...change }], other)
				yield* nudge("f")
				yield* TestHost.settle
				yield* page.expect(option("compact")).toBeAbsent()
				yield* page.expect(option("Default")).toHaveAttribute("selected", "")
				yield* page.change(HtmlLocator.label("Token spacing-gap", { exact: true }), "20px")
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			assert.strictEqual(gap()?.value, "20px")
			assert.deepStrictEqual(gap()?.modes, to === null ? undefined : { dense: "8px" })
		})
	}

	it("keeps an empty mode draft through a refresh and drops it after undoing its first saved value", async () => {
		const { layer, nudge, editGap } = setup()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			yield* page.click(HtmlLocator.role("button", { name: "New mode" }))
			yield* page.change(nameOfMode, "spacious")
			editGap("20px")
			yield* nudge("f")
			yield* TestHost.settle
			yield* page.expect(option("spacious")).toHaveAttribute("selected", "")
			const field = HtmlLocator.label("Token spacing-gap in spacious")
			yield* page.change(field, "#ffffff")
			yield* page.expect(option("spacious")).toHaveAttribute("selected", "")
			yield* page.change(field, "26px")
			yield* page.expect(field).toHaveValue("26px")
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* page.expect(option("spacious")).toBeAbsent()
			yield* page.expect(option("Default")).toHaveAttribute("selected", "")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("renames a mode shared by two tokens at the limit and keeps a newer default", async () => {
		const { board, layer, gap, shown, editGap } = setup(atLimit)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			yield* page.change(HtmlLocator.label("Mode shown"), "compact")
			editGap("18px")
			yield* page.change(HtmlLocator.label("Name of the mode"), "dense")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(
			[
				shown(),
				gap()?.value,
				gap()?.modes,
				board.designs.canvas("f").tokens.get("spacing-edge")?.modes,
			],
			["dense", "18px", { ...atLimit, dense: "8px" }, { dense: "12px" }],
		)
	})
})
