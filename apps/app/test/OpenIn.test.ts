import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { NowProvider } from "../src/Now.ts"
import { editorHref, OpenIn, OpenInEditor, ReadEditor } from "../src/OpenIn.ts"
import { StageMessage, world } from "./world.ts"

// A machine session's folder, opened in an editor of its owner's: the addresses, and that the editor
// chosen is the one a link names from then on.

const STUDIO = `machine_${"a".repeat(32)}`
const PATH = "/Users/bea/work/shop #2"

const Page = Html.component({
	name: "Page",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		NowProvider(h, {
			key: "now",
			view: () => OpenIn(h, { key: "open", props: { path: PATH, machine: STUDIO } }),
		}),
})

/** The stage, with the editor kept in the browser as `kept`; what was opened is in `opened`. */
const session = (kept: "zed" | null, opened: Array<string> = []) => {
	const stage = world()
	// in place of the browser's storage and its address bar
	return Layer.mergeAll(
		ReadEditor.toLayer(Effect.succeed(() => Effect.succeed(kept))),
		OpenInEditor.toLayer(
			Effect.succeed(({ editor, path }) =>
				Effect.sync(() => {
					opened.push(editorHref(editor, path))
				}),
			),
		),
	).pipe(Layer.provideMerge(stage.layer))
}

describe("a machine session's folder in an editor", () => {
	it("has an address of the editor's own, with every name in the path escaped", () => {
		assert.strictEqual(editorHref("vscode", PATH), "vscode://file/Users/bea/work/shop%20%232/")
		assert.strictEqual(editorHref("zed", "/srv/app/"), "zed://file/srv/app/")
		assert.strictEqual(
			editorHref("cursor", String.raw`C:\work\a?b`),
			"cursor://file/C:/work/a%3Fb/",
		)
		// a path can't leave the editor's address for another
		assert.strictEqual(
			editorHref("vscode", "javascript:alert(1)"),
			"vscode://file/javascript%3Aalert(1)/",
		)
	})

	it("is offered to its owner: the one picked is opened, and is a link from then on", async () => {
		const opened: Array<string> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("link", { name: /^Open in/u })).toHaveCount(0)
			yield* page.click(HtmlLocator.role("button", { name: "Open in" }))
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "Zed" }))
			yield* page.expect(HtmlLocator.role("link", { name: "Open in Zed" })).toHaveCount(1)
			yield* page
				.expect(Locator.attr("href", "zed://file/Users/bea/work/shop%20%232/"))
				.toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(session(null, opened)), Effect.runPromise)
		assert.deepStrictEqual(opened, ["zed://file/Users/bea/work/shop%20%232/"])
	})

	it("starts as the editor chosen before, with the others a press away", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("link", { name: "Open in Zed" })).toHaveCount(1)
			yield* page.click(HtmlLocator.role("button", { name: "Open in another editor" }))
			yield* page.expect(HtmlLocator.role("menuitemradio")).toHaveCount(4)
		}).pipe(Effect.scoped, Effect.provide(session("zed")), Effect.runPromise)
	})
})
