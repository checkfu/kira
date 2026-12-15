import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DESIGN_KEYS, DESIGN_PARTS } from "../src/design/Keys.ts"
import { KeysAsks } from "../src/KeysAsked.ts"
import { ANYWHERE, keysFor, keysFound } from "../src/KeysList.ts"
import { KeysSheet } from "../src/KeysSheet.ts"
import { appShellLabels } from "../src/ui/uicontext/components/locale/en/appShell.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { INBOX_KEYS, MOVE_KEYS, toolsOf } from "../src/ui/uicontext/components/Inbox.core.ts"
import { gridKeymap } from "../src/ui/uicontext/components/RecordKeys.ts"
import type { KeymapEntry } from "../src/ui/uicontext/components/RecordKeys.ts"
import {
	WHITEBOARD_SHAPES,
	WHITEBOARD_TOOLS,
} from "../src/ui/uicontext/components/whiteboard/keys.ts"
import { LOOK_KEYS } from "../src/whiteboard/Look.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({}),
	message: StageMessage,
	props: Schema.Struct({ page: Schema.String }),
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () => KeysSheet(h, { key: "keys", props: { page: h.props.page } }),
		}),
})

describe("?, from any page", () => {
	it("shows the keys: anywhere, in a list, on an issue", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { page: "issues" })
			yield* page.expect(HtmlLocator.role("dialog", { name: "Keyboard shortcuts" })).toBeAbsent()
			yield* page.press("?")
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("dialog", { name: "Keyboard shortcuts" })).toExist()
			yield* page.expect(Locator.text("New issue; inside a project, in that project")).toExist()
			yield* page.expect(Locator.text("Open the issue")).toExist()
			yield* page.expect(Locator.text("Back to where you opened it from")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("opens when a page asks for it, from a button of its own", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { page: "whiteboard" })
			yield* TestHost.settle
			const asks = yield* Effect.service(KeysAsks)
			asks.ask()
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("dialog", { name: "Keyboard shortcuts" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("on a whiteboard, shows the whiteboard's keys, read from what the canvas acts on", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { page: "whiteboard" })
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

const does = (sought: string, page = "design") =>
	keysFound(keysFor(page), sought).flatMap(({ entries }) => entries.map((each) => each.does))

describe("a shortcut looked for", () => {
	it("is found by what it does, by its key's name, or by both", () => {
		assert.sameMembers(does("fit selected"), [
			"Fit the selected layer",
			"Size the selected layers to fit what is in them",
		])
		assert.isTrue(does("option").every((each) => each !== "Show these keys"))
		assert.include(does("cmd duplicate"), "Duplicate the selected layer")
		assert.deepStrictEqual(does("no such thing"), [])
		assert.deepStrictEqual(keysFound(keysFor("design"), "  "), keysFor("design"))
	})

	it("is typed in the sheet, which starts whole each time it opens", async () => {
		const { layer } = world()
		const field = HtmlLocator.label("Find a shortcut")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { page: "design" })
			yield* page.press("?")
			yield* TestHost.settle
			yield* page.type(field, "duplicate")
			yield* page.expect(Locator.text("Duplicate the selected layer")).toExist()
			yield* page.expect(Locator.text("Undo the last change")).toBeAbsent()
			yield* page.type(field, "duplicate nothing")
			yield* page.expect(Locator.text("No shortcut like that here.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("lists a key once on a design, where ⌘. is for its own panels", () => {
		const keys = keysFor("design")
			.filter(({ heading }) => heading !== "In Search")
			.flatMap(({ entries }) => entries.flatMap((each) => each.keys))
		assert.strictEqual(keys.filter((each) => each === "mod+.").length, 1)
	})
})

// each part of the sheet is a list named by its heading
const part = (name: string) => Locator.attr("aria-label", name)

describe("?, in the inbox and in a table", () => {
	it("lists the inbox's keys this app answers, and not the ones it has no tool for", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { page: "inbox" })
			yield* page.press("?")
			yield* TestHost.settle
			yield* page.expect(part("In the inbox")).toExist()
			for (const words of [
				"Next notice; with one open, open it",
				"Open the notice",
				"Mark it done",
				"Mark it read, or unread",
			]) {
				yield* page.expect(Locator.text(words)).toExist()
			}
			// a notice marked done can be taken back, so Z is offered
			yield* page.expect(Locator.text("Undo what you last did here")).toExist()
			// nothing is snoozed in this inbox, so S is not
			yield* page.expect(Locator.text("Snooze it; on a snoozed one, wake it")).toBeAbsent()
			yield* page.expect(part("In an issue list")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("lists the grid's keys in a table", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { page: "table" })
			yield* page.press("?")
			yield* TestHost.settle
			yield* page.expect(part("In a table")).toExist()
			for (const entry of gridKeymap) {
				yield* page.expect(Locator.text(entry.does)).toExist()
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("offers a tool's key once the list's setup turns the tool on", () => {
		assert.deepStrictEqual([...toolsOf({})].toSorted(), ["done", "read"])
		assert.deepStrictEqual(
			[
				...toolsOf({
					tools: { done: false },
					snoozeChoices: [{ label: "Tomorrow", until: "2026-12-14T09:00:00.000Z" }],
					undoes: true,
				}),
			].toSorted(),
			["read", "snooze", "undo"],
		)
	})

	it("reads the inbox's rows from the keys the list listens for", () => {
		// the set the list had before its rows were written down: no key gained or lost
		assert.deepStrictEqual(
			[...INBOX_KEYS].toSorted(),
			["ArrowDown", "ArrowUp", "End", "Home", "e", "j", "k", "s", "u", "z"].toSorted(),
		)
		for (const key of MOVE_KEYS) {
			assert.isTrue(INBOX_KEYS.has(key))
		}
	})
})

describe("?, on a page with no keys of its own", () => {
	it("shows what works anywhere, and no issue keys", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { page: "Doc" })
			yield* page.press("?")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Search, and go to what you find")).toExist()
			yield* page.expect(part("In an issue list")).toBeAbsent()
			yield* page.expect(part("On an issue")).toBeAbsent()
			yield* page.expect(Locator.text("Open the issue")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("?, the frame's own keys", () => {
	it("lists ⌘B among them, in the frame's own words", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { page: "Doc" })
			yield* page.press("?")
			yield* TestHost.settle
			// ⌘B is the sidebar's outside an editor; in one, the editor makes the words bold
			yield* page.expect(Locator.text("Show or hide the sidebar; in a text editor, bold")).toExist()
			yield* page.expect(Locator.text("Show or hide the side panel")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		// one source: the sheet's line is the frame's own, in the frame's words
		assert.deepStrictEqual(of(appShellLabels["appShell.showOrHideTheSidebar"], ANYWHERE), ["mod+b"])
	})
})

describe("?, on an open design", () => {
	it("shows the design's keys in parts, read from the table the canvas acts on", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { page: "design" })
			yield* page.press("?")
			yield* TestHost.settle
			for (const [name, words] of [
				["Add", "Draw a path with the pen"],
				["Add", "Move: put the tool in hand away"],
				["Layers", "Duplicate the selected layer"],
				["Layers", "Select every layer beside the selected one, or every frame"],
				["Layers", "On a layer's row in Layers: rename it"],
				["The canvas", "Fit the selected layer"],
				["Anywhere", "Search, and go to what you find"],
			] as const) {
				yield* page.expect(Locator.inside(part(name), Locator.text(words))).toExist()
			}
			// the design keeps its single keys and its own undo; no issue lists
			yield* page.expect(Locator.text("New issue; inside a project, in that project")).toBeAbsent()
			yield* page.expect(Locator.text("Undo your last change")).toBeAbsent()
			// the design's page answers mod+shift+z (DesignPage.test pins it), so the sheet says it
			yield* page.expect(Locator.text("Redo what Undo took back")).toExist()
			yield* page.expect(Locator.text("Open the issue")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("lists each of the design's keys once", () => {
		const keys = DESIGN_PARTS.flatMap((part) => part.entries.flatMap((entry) => entry.keys))
		assert.strictEqual(new Set(keys).size, keys.length)
		assert.strictEqual(keys.length, DESIGN_KEYS.length)
		// and what they do once in a part: the sheet cannot draw two rows that say the same
		for (const { entries } of DESIGN_PARTS) {
			assert.strictEqual(new Set(entries.map((entry) => entry.does)).size, entries.length)
		}
	})
})

// the keys an entry lists for what it does
const of = (does: string, entries: ReadonlyArray<KeymapEntry>) =>
	entries.find((entry) => entry.does === does)?.keys

describe("?, on a whiteboard", () => {
	// the board hears these itself, from the same table (WhiteboardBoard.test presses them)
	it("says the keys that copy a look and paste it, with the picked shapes' keys", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { page: "whiteboard" })
			yield* page.press("?")
			yield* TestHost.settle
			for (const words of ["Copy the look", "Paste the copied look"]) {
				yield* page.expect(Locator.inside(part("Picked shapes"), Locator.text(words))).toExist()
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(of("Copy the look", LOOK_KEYS), ["mod+alt+c"])
		assert.deepStrictEqual(of("Paste the copied look", LOOK_KEYS), ["mod+alt+v"])
	})
})

describe("the whiteboard's keys", () => {
	it("give each tool its digit and its letter, and gather keys that do one thing", () => {
		assert.deepStrictEqual(of("Rectangle", WHITEBOARD_TOOLS), ["2", "r"])
		assert.deepStrictEqual(of("Arrow", WHITEBOARD_TOOLS), ["5", "a", "shift+l"])
		assert.deepStrictEqual(of("Sticky note", WHITEBOARD_TOOLS), ["n"])
		assert.deepStrictEqual(of("Image", WHITEBOARD_TOOLS), ["9"])
		assert.deepStrictEqual(of("Delete", WHITEBOARD_SHAPES), ["backspace", "delete"])
		assert.deepStrictEqual(of("Bring to front", WHITEBOARD_SHAPES), [
			"mod+alt+]",
			"]",
			"mod+shift+]",
		])
		assert.deepStrictEqual(of("Align left edges", WHITEBOARD_SHAPES), [
			"alt+a",
			"mod+shift+arrowleft",
		])
		// the other tool's key for a pen is X, beside P
		assert.deepStrictEqual(of("Draw", WHITEBOARD_TOOLS)?.includes("x"), true)
	})
})
