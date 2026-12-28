import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DocPage } from "../src/DocPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { AttachEditor, EditorArgs } from "../src/ui/uicontext/components/EditorMount.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Cmd+F in a doc opens a bar that finds the words in its text: "n of m", Enter on to the next,
// Shift+Enter back, Escape closes it. The marks drawn over the text are the browser's own to
// show (the editor's layer), so they are not here.

const WholeDoc = Html.component({
	name: "WholeDoc",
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
						ToastProvider(h, {
							props: {},
							view: () =>
								DocPage(h, { key: "page", props: { id: "d", site: "https://kira.test" } }),
						}),
				}),
		}),
})

const seeded = () =>
	world((board) => {
		board.docs.create(
			{ id: "d", title: "Launch", text: "The plan.\n\nAnother plan here.\n\nPlan three.\n" },
			person(BEA, 2),
			"k1",
		)
	})

const opened = Effect.gen(function* () {
	const page = yield* HtmlPlay.make(WholeDoc, {})
	yield* page.mounted(AttachEditor, { _tag: "Live" })
	yield* TestHost.settle
	return page
})

const field = HtmlLocator.role("searchbox", { name: "Find in doc" })

const lastMatch = Effect.gen(function* () {
	const page = yield* opened
	yield* page.press("f", { code: "KeyF", meta: true })
	yield* page.type(field, "plan")
	yield* page.keydown(field, "Enter", { shift: true })
	yield* page.expect(Locator.text("3 of 3")).toExist()
	return page
})

const marks = Effect.gen(function* () {
	const { host } = yield* TestHost.TestHost
	const editor = host.mounts().find((each) => each.mount.name === "Editor.Attach")
	const { found } = yield* Schema.decodeUnknownEffect(EditorArgs)(editor?.mount.args)
	return found?.map((mark) => mark.current) ?? []
})

describe("the find bar of a doc", () => {
	it("opens on Cmd+F, counts what it finds, steps with Enter and Shift+Enter, and closes on Escape", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.expect(field).toBeAbsent()
			yield* page.press("f", { code: "KeyF", meta: true })
			yield* TestHost.settle
			yield* page.expect(field).toBeFocused()
			yield* page.type(field, "plan")
			yield* page.expect(Locator.text("1 of 3")).toExist()
			yield* page.keydown(field, "Enter")
			yield* page.expect(Locator.text("2 of 3")).toExist()
			yield* page.keydown(field, "Enter")
			yield* page.keydown(field, "Enter")
			// round the end
			yield* page.expect(Locator.text("1 of 3")).toExist()
			yield* page.keydown(field, "Enter", { shift: true })
			yield* page.expect(Locator.text("3 of 3")).toExist()
			// typing again starts from the first
			yield* page.type(field, "plan h")
			yield* page.expect(Locator.text("1 of 1")).toExist()
			yield* page.type(field, "zzz")
			yield* page.expect(Locator.text("No matches")).toExist()
			yield* page.keydown(field, "Escape")
			yield* page.expect(field).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("reopens with the remaining match selected after an edit", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* lastMatch
			yield* page.keydown(field, "Escape")
			const caret = { block: "one", offset: 0 }
			yield* page.mounted(AttachEditor, {
				_tag: "Edited",
				blocks: [{ id: "one", type: "paragraph", content: [{ text: "One plan." }] }],
				selection: { anchor: caret, focus: caret },
				change: undefined,
			})
			yield* page.press("f", { code: "KeyF", meta: true })
			yield* page.expect(field).toHaveValue("plan")
			yield* page.expect(Locator.text("1 of 1")).toExist()
			assert.deepStrictEqual(yield* marks, [true])
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("steps from the last remaining match when someone else edits with Find open", async () => {
		const { board, layer, nudge } = seeded()
		await Effect.gen(function* () {
			const page = yield* lastMatch
			const edit = (text: string, at: number) => {
				board.docs.save(
					"d",
					board.docs.get("d")?.body ?? "",
					text,
					person("cy@example.com", at),
					"edit" + at,
				)
				return nudge("d")
			}
			yield* edit("Plan A. Plan B.\n", 3)
			yield* TestHost.settle
			yield* page.expect(Locator.text("2 of 2")).toExist()
			assert.deepStrictEqual(yield* marks, [false, true])
			yield* page.keydown(field, "Enter")
			yield* page.expect(Locator.text("1 of 2")).toExist()
			assert.deepStrictEqual(yield* marks, [true, false])
			yield* page.keydown(field, "Enter", { shift: true })
			yield* page.expect(Locator.text("2 of 2")).toExist()
			yield* edit("Finished.\n", 4)
			yield* TestHost.settle
			yield* page.expect(Locator.text("No matches")).toExist()
			assert.deepStrictEqual(yield* marks, [])
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("opens again with the words last asked, and Ctrl+F does the same", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.press("f", { code: "KeyF", ctrl: true })
			yield* page.type(field, "three")
			yield* page.keydown(field, "Escape")
			yield* page.expect(field).toBeAbsent()
			yield* page.press("f", { code: "KeyF", meta: true })
			yield* page.expect(field).toHaveValue("three")
			yield* page.expect(Locator.text("1 of 1")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("is closed by its Close button, and Previous and Next step too", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.press("f", { code: "KeyF", meta: true })
			yield* page.type(field, "plan")
			yield* page.click(HtmlLocator.role("button", { name: "Next match" }))
			yield* page.expect(Locator.text("2 of 3")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Previous match" }))
			yield* page.expect(Locator.text("1 of 3")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Close find" }))
			yield* page.expect(field).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
