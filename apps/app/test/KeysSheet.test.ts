import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { KeysSheet } from "../src/KeysSheet.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import type { KeymapEntry } from "../src/ui/uicontext/components/RecordKeys.ts"
import {
	WHITEBOARD_SHAPES,
	WHITEBOARD_TOOLS,
} from "../src/ui/uicontext/components/whiteboard/keys.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({}),
	message: StageMessage,
	props: Schema.Struct({ section: Schema.String }),
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () => KeysSheet(h, { key: "keys", props: { section: h.props.section } }),
		}),
})

describe("?, from any page", () => {
	it("shows the keys: anywhere, in a list, on an issue", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { section: "home" })
			yield* page.expect(HtmlLocator.role("dialog", { name: "Keyboard shortcuts" })).toBeAbsent()
			yield* page.press("?")
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("dialog", { name: "Keyboard shortcuts" })).toExist()
			yield* page.expect(Locator.text("New issue; inside a project, in that project")).toExist()
			yield* page.expect(Locator.text("Open the issue")).toExist()
			yield* page.expect(Locator.text("Back to where you opened it from")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("on a whiteboard, shows the whiteboard's keys, read from what the canvas acts on", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { section: "whiteboards" })
			yield* page.press("?")
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("dialog", { name: "Keyboard shortcuts" })).toExist()
			// every tool, with its digit and letter
			for (const words of [
				"Rectangle",
				"Diamond",
				"Arrow",
				"Sticky note",
				"Laser",
				"Type its words",
				"Duplicate",
				"Align left edges",
				"Zoom to fit everything",
				"Redo",
			]) {
				yield* page.expect(Locator.text(words)).toExist()
			}
			// a whiteboard keeps its single keys: no new issue from C, no issue lists
			yield* page.expect(Locator.text("New issue; inside a project, in that project")).toBeAbsent()
			yield* page.expect(Locator.text("Open the issue")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

// the keys an entry lists for what it does
const of = (does: string, entries: ReadonlyArray<KeymapEntry>) =>
	entries.find((entry) => entry.does === does)?.keys

describe("the whiteboard's keys", () => {
	it("give each tool its digit and its letter, and gather keys that do one thing", () => {
		assert.deepStrictEqual(of("Rectangle", WHITEBOARD_TOOLS), ["2", "r"])
		assert.deepStrictEqual(of("Arrow", WHITEBOARD_TOOLS), ["5", "a", "shift+l"])
		assert.deepStrictEqual(of("Sticky note", WHITEBOARD_TOOLS), ["s", "n"])
		assert.deepStrictEqual(of("Image", WHITEBOARD_TOOLS), ["9"])
		assert.deepStrictEqual(of("Delete", WHITEBOARD_SHAPES), ["backspace", "delete"])
		assert.deepStrictEqual(of("Bring to front", WHITEBOARD_SHAPES), ["mod+alt+]", "]"])
		assert.deepStrictEqual(of("Align left edges", WHITEBOARD_SHAPES), ["alt+a"])
	})
})
